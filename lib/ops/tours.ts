/**
 * Group tours: 4:30pm on the first and third Tuesday of each month. Families sign up online for a date; each tour
 * takes up to a set number of families (Settings → Booking), and sign-ups close at noon on the day. Staff can call
 * off a date (a holiday, a closure); everyone signed up is told and offered another date.
 *
 * Private tours (Club Yalla, when there's a current or expected opening) stay a request to the Inbox.
 */
import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { tourClosures, tourRegistrations } from "@/lib/db/schema";
import { linkKey } from "@/lib/links";
import { notifyStaff } from "@/lib/notify";
import { addDaysISO, fmtDate, todayLA, weekdayOf, zonedDateTime } from "@/lib/time";
import { site } from "@/content/site";
import { getPolicy } from "./settings";
import { teamRecipients } from "./team-notices";

export const TOUR_TIME = "16:30";
export const TOUR_TIME_LABEL = "4:30pm";
/** How long a group tour usually takes (for calendar invites). */
export const TOUR_MINUTES = 45;
/** Sign-ups close at noon on the day of the tour. */
const CLOSES_AT = "12:00";
/** How far ahead families can sign up. */
const DAYS_AHEAD = 92;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The 1st and 3rd Tuesday of each month, from `from` to `to` inclusive (YYYY-MM-DD). */
export function groupTourDates(from: string, to: string): string[] {
  const out: string[] = [];
  let month = from.slice(0, 7);
  while (`${month}-01` <= to) {
    let first = `${month}-01`;
    while (weekdayOf(first) !== 2) first = addDaysISO(first, 1);
    for (const d of [first, addDaysISO(first, 14)]) if (d >= from && d <= to) out.push(d);
    const [y, m] = month.split("-").map(Number);
    month = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  }
  return out;
}

export const isGroupTourDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && groupTourDates(d, d).length === 1;
export const tourStartsAt = (d: string) => zonedDateTime(d, TOUR_TIME);
export const tourSignupClosesAt = (d: string) => zonedDateTime(d, CLOSES_AT);
export const tourDateLabel = (d: string) => fmtDate(d, "EEEE, MMMM d");

export type TourDate = {
  date: string;
  label: string;
  capacity: number;
  taken: number;
  spotsLeft: number;
  /** Families waiting for a place, in the order they joined. */
  waitlisted: number;
  closedReason: string | null;
  closed: boolean;
  /** A place can be booked now. */
  open: boolean;
  /** Full, but families can still join the waitlist (until noon on the day). */
  waitlistOpen: boolean;
};

/** Upcoming group tours with their places left, and whether each can still be booked. */
export async function upcomingTours(db: Executor, opts: { now?: Date; days?: number } = {}): Promise<TourDate[]> {
  const now = opts.now ?? new Date();
  const today = todayLA(now);
  return toursFor(db, groupTourDates(today, addDaysISO(today, opts.days ?? DAYS_AHEAD)), now);
}

/** Places taken and left, and whether sign-ups are open, for these tour dates. */
export async function toursFor(db: Executor, dates: string[], now = new Date()): Promise<TourDate[]> {
  if (!dates.length) return [];
  const capacity = Number(await getPolicy(db, "tours.groupCapacity")) || 5;
  const closures = new Map((await db.select().from(tourClosures).where(inArray(tourClosures.tourDate, dates))).map((c) => [c.tourDate, c.reason ?? ""]));
  const rows = await db
    .select({ d: tourRegistrations.tourDate, status: tourRegistrations.status, n: sql<number>`count(*)::int` })
    .from(tourRegistrations)
    .where(and(inArray(tourRegistrations.tourDate, dates), inArray(tourRegistrations.status, ["confirmed", "waitlist"])))
    .groupBy(tourRegistrations.tourDate, tourRegistrations.status);
  const count = (d: string, status: string) => rows.find((r) => r.d === d && r.status === status)?.n ?? 0;
  return dates.map((date) => {
    const taken = count(date, "confirmed");
    const closed = closures.has(date);
    const spotsLeft = Math.max(0, capacity - taken);
    const beforeCutoff = !closed && now < tourSignupClosesAt(date);
    return {
      date,
      label: tourDateLabel(date),
      capacity,
      taken,
      spotsLeft,
      waitlisted: count(date, "waitlist"),
      closedReason: closed ? closures.get(date) || null : null,
      closed,
      open: beforeCutoff && spotsLeft > 0,
      waitlistOpen: beforeCutoff && spotsLeft === 0,
    };
  });
}

export const tourManagePath = (id: string) => `/book-a-tour/manage?r=${encodeURIComponent(id)}&k=${linkKey("tour", id)}`;
export const tourCalendarPath = (id: string) => `/book-a-tour/calendar?r=${encodeURIComponent(id)}&k=${linkKey("tour", id)}`;

function tourDetails(date: string, baseUrl: string) {
  return [
    `Date: ${tourDateLabel(date)}`,
    `Time: ${TOUR_TIME_LABEL} (about ${TOUR_MINUTES} minutes)`,
    `Where: ${site.address.value ?? "Yalla, Bankers Hill"}`,
    `Parking: [See our parking guide](${baseUrl}/parking)`,
  ].join("\n");
}

export type TourSignup = { tourDate: string; name: string; email: string; phone: string; childBirth?: string | null; interests?: string | null; message?: string | null; ip?: string | null; baseUrl: string; notify?: boolean };

/** Signs a family up for a group tour (one place per family), then emails them and the team. */
export async function registerForTour(db: DB, input: TourSignup, now = new Date()) {
  const name = input.name.trim().slice(0, 200);
  const email = input.email.trim().toLowerCase().slice(0, 200);
  const phone = input.phone.trim().slice(0, 40);
  if (!name) throw new OpsError("invalid", "Please add your name.");
  if (!EMAIL.test(email)) throw new OpsError("invalid", "Please check your email address.");
  if (phone.replace(/\D/g, "").length < 7) throw new OpsError("invalid", "Please add a phone number we can reach you on.");
  const birth = input.childBirth?.trim() || null;
  if (!birth) throw new OpsError("invalid", "Please add your child’s date of birth or due date.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || Number.isNaN(Date.parse(birth))) throw new OpsError("invalid", "Please check your child’s date of birth or due date.");
  if (!isGroupTourDate(input.tourDate)) throw new OpsError("invalid", "Please choose one of the tour dates shown.");

  const reg = await db.transaction(async (tx) => {
    // One sign-up at a time per date, so the last place can't be taken twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tour:${input.tourDate}`}))`);
    if (input.tourDate < todayLA(now)) throw new OpsError("closed", "That tour date has passed. Please choose another.");
    if (input.tourDate > addDaysISO(todayLA(now), DAYS_AHEAD)) throw new OpsError("invalid", "Please choose one of the tour dates shown.");
    const [tour] = await toursFor(tx, [input.tourDate], now);
    if (tour.closed) throw new OpsError("closed", `We’re not holding a tour on ${tour.label}. Please choose another date.`);
    if (now >= tourSignupClosesAt(tour.date)) throw new OpsError("closed", `Sign-ups for ${tour.label} have closed. Please choose another date.`);
    const [already] = await tx
      .select({ id: tourRegistrations.id })
      .from(tourRegistrations)
      .where(and(eq(tourRegistrations.tourDate, tour.date), eq(tourRegistrations.email, email), inArray(tourRegistrations.status, ["confirmed", "waitlist"])));
    if (already) throw new OpsError("duplicate", `You’re already signed up for ${tour.label}. Check your email for the details.`);
    // Full: they join the waitlist (in order) and get the first place that opens.
    const status = tour.spotsLeft > 0 ? "confirmed" : "waitlist";
    // A gentle limit on repeat sign-ups from one connection.
    if (input.ip) {
      const [recent] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(tourRegistrations)
        .where(and(eq(tourRegistrations.ip, input.ip), gte(tourRegistrations.createdAt, new Date(now.getTime() - 3600_000))));
      if (recent.n >= 6) throw new OpsError("throttled", `We’ve received several sign-ups from you in the last hour. Please call us at ${site.phone.value ?? "619.775.4008"}.`);
    }
    const [r] = await tx
      .insert(tourRegistrations)
      .values({ tourDate: tour.date, name, email, phone, childBirth: birth, interests: input.interests?.trim().slice(0, 500) || null, message: input.message?.trim().slice(0, 2000) || null, ip: input.ip ?? null, status })
      .returning();
    return { r, tour };
  });

  if (input.notify !== false) {
    const first = name.split(" ")[0];
    const waiting = reg.r.status === "waitlist";
    await notifyStaff(db, {
      key: waiting ? "tour_waitlisted" : "tour_confirmed",
      to: email,
      vars: { name: first, date: reg.tour.label, details: tourDetails(reg.r.tourDate, input.baseUrl), manage_link: `${input.baseUrl}${tourManagePath(reg.r.id)}`, calendar_link: `${input.baseUrl}${tourCalendarPath(reg.r.id)}` },
      relatedType: "tour",
      relatedId: reg.r.id,
    }).catch((e) => console.error("[tour confirmation failed]", (e as Error).message?.slice(0, 120)));
    const lines = [
      `Name: ${name}`,
      `Email: ${email}`,
      `Phone: ${phone}`,
      birth ? `Child’s date of birth or due date: ${fmtDate(birth, "MMMM d, yyyy")}` : null,
      reg.r.interests ? `Interested in: ${reg.r.interests}` : null,
      reg.r.message ? `Message: ${reg.r.message}` : null,
    ].filter(Boolean);
    for (const to of await teamRecipients(db, "enquiries")) {
      await notifyStaff(db, {
        key: "staff_tour_signup",
        to,
        vars: {
          name,
          date: reg.tour.label,
          what: waiting ? "joined the waitlist for" : "signed up for",
          count: waiting ? `the tour is full; ${reg.tour.waitlisted + 1} on the waitlist` : `${reg.tour.taken + 1} of ${reg.tour.capacity} families so far`,
          details: lines.join("\n"),
          link: `${input.baseUrl}/admin/tours?date=${reg.r.tourDate}`,
        },
        relatedType: "tour",
        relatedId: reg.r.id,
        replyTo: email,
      }).catch((e) => console.error("[tour staff notice failed]", (e as Error).message?.slice(0, 120)));
    }
  }
  return reg.r;
}

/**
 * Staff add a family to a group tour themselves (after a call, or someone who just turned up). No emails are sent,
 * and the usual limits don't apply: past tours, full tours and after the noon cut-off are all allowed.
 */
export async function addTourGuest(db: Executor, actor: Actor, input: { tourDate: string; name: string; email?: string | null; phone?: string | null; message?: string | null }) {
  if (!isGroupTourDate(input.tourDate)) throw new OpsError("invalid", "That isn’t a group tour date.");
  const name = input.name.trim().slice(0, 200);
  if (!name) throw new OpsError("invalid", "Add the family’s name.");
  const email = input.email?.trim().toLowerCase().slice(0, 200) ?? "";
  if (email && !EMAIL.test(email)) throw new OpsError("invalid", "Check the email address.");
  if (email) {
    const [already] = await db
      .select({ id: tourRegistrations.id })
      .from(tourRegistrations)
      .where(and(eq(tourRegistrations.tourDate, input.tourDate), eq(tourRegistrations.email, email), eq(tourRegistrations.status, "confirmed")));
    if (already) throw new OpsError("duplicate", "They’re already on this tour.");
  }
  const [r] = await db
    .insert(tourRegistrations)
    .values({ tourDate: input.tourDate, name, email, phone: input.phone?.trim().slice(0, 40) || null, message: input.message?.trim().slice(0, 2000) || null, source: "staff", addedBy: actor.name })
    .returning();
  await audit(db, actor, { action: "tour.add_guest", entityType: "tour", entityId: r.id, summary: `Added ${name} to the ${tourDateLabel(input.tourDate)} group tour` });
  return r;
}

/** A family (from their email link) or staff cancels a sign-up. A confirmed place that frees up goes to the waitlist. */
export async function cancelTourRegistration(db: Executor, id: string, by: { family: true } | { actor: Actor }, opts: { baseUrl?: string; now?: Date } = {}) {
  const [r] = await db.select().from(tourRegistrations).where(eq(tourRegistrations.id, id));
  if (!r) throw new OpsError("not_found", "We couldn’t find that tour sign-up.");
  if (r.status === "cancelled") return r;
  const [u] = await db
    .update(tourRegistrations)
    .set({ status: "cancelled", cancelledAt: new Date(), cancelledBy: "family" in by ? "family" : by.actor.name })
    .where(eq(tourRegistrations.id, id))
    .returning();
  if ("actor" in by) await audit(db, by.actor, { action: "tour.cancel_signup", entityType: "tour", entityId: id, summary: `Cancelled ${r.name}’s tour on ${tourDateLabel(r.tourDate)}` });
  if (r.status === "confirmed" && opts.baseUrl) await fillFromWaitlist(db, r.tourDate, { baseUrl: opts.baseUrl, now: opts.now });
  return u;
}

/**
 * Gives free places on a tour to the waitlist, first come first served, until the tour starts. Each family moved
 * up is emailed a confirmation. Returns how many were moved up.
 */
export async function fillFromWaitlist(db: Executor, date: string, opts: { baseUrl: string; now?: Date }) {
  const now = opts.now ?? new Date();
  if (now >= tourStartsAt(date)) return 0;
  const [tour] = await toursFor(db, [date], now);
  if (!tour || tour.closed || tour.spotsLeft <= 0) return 0;
  const waiting = await db
    .select()
    .from(tourRegistrations)
    .where(and(eq(tourRegistrations.tourDate, date), eq(tourRegistrations.status, "waitlist")))
    .orderBy(asc(tourRegistrations.createdAt))
    .limit(tour.spotsLeft);
  let moved = 0;
  for (const w of waiting) {
    const [u] = await db.update(tourRegistrations).set({ status: "confirmed" }).where(and(eq(tourRegistrations.id, w.id), eq(tourRegistrations.status, "waitlist"))).returning();
    if (!u) continue;
    moved++;
    if (u.email)
      await notifyStaff(db, {
        key: "tour_spot_opened",
        to: u.email,
        vars: { name: u.name.split(" ")[0], date: tourDateLabel(date), details: tourDetails(date, opts.baseUrl), manage_link: `${opts.baseUrl}${tourManagePath(u.id)}`, calendar_link: `${opts.baseUrl}${tourCalendarPath(u.id)}` },
        relatedType: "tour",
        relatedId: u.id,
      }).catch((e) => console.error("[tour waitlist email failed]", (e as Error).message?.slice(0, 120)));
  }
  return moved;
}

/** Staff record whether someone came. */
export async function setTourAttendance(db: Executor, actor: Actor, id: string, attendance: "attended" | "no_show" | null) {
  const [u] = await db.update(tourRegistrations).set({ attendance }).where(eq(tourRegistrations.id, id)).returning();
  if (!u) throw new OpsError("not_found", "We couldn’t find that tour sign-up.");
  await audit(db, actor, { action: "tour.attendance", entityType: "tour", entityId: id, summary: `${u.name}: ${attendance === "attended" ? "came to" : attendance === "no_show" ? "didn’t come to" : "cleared attendance for"} the ${tourDateLabel(u.tourDate)} tour` });
  return u;
}

/** Calls off a tour date. Everyone signed up is cancelled and (by default) emailed with a link to choose another date. */
export async function closeTourDate(db: DB, actor: Actor, input: { date: string; reason?: string | null; notify?: boolean; baseUrl: string }) {
  if (!isGroupTourDate(input.date)) throw new OpsError("invalid", "That isn’t a group tour date.");
  const reason = input.reason?.trim().slice(0, 300) || null;
  const cancelled = await db.transaction(async (tx) => {
    await tx.insert(tourClosures).values({ tourDate: input.date, reason, createdBy: actor.name }).onConflictDoUpdate({ target: tourClosures.tourDate, set: { reason, createdBy: actor.name } });
    const rows = await tx
      .update(tourRegistrations)
      .set({ status: "cancelled", cancelledAt: new Date(), cancelledBy: actor.name })
      .where(and(eq(tourRegistrations.tourDate, input.date), inArray(tourRegistrations.status, ["confirmed", "waitlist"])))
      .returning();
    await audit(tx, actor, { action: "tour.close_date", entityType: "tour", entityId: input.date, summary: `Called off the ${tourDateLabel(input.date)} group tour${reason ? ` (${reason})` : ""}; ${rows.length} sign-up${rows.length === 1 ? "" : "s"} cancelled` });
    return rows;
  });
  if (input.notify !== false)
    for (const r of cancelled.filter((x) => x.email))
      await notifyStaff(db, {
        key: "tour_cancelled",
        to: r.email,
        vars: { name: r.name.split(" ")[0], date: tourDateLabel(r.tourDate), reason: reason ? ` ${reason.replace(/[.!]?$/, ".")}` : "", book_link: `${input.baseUrl}/book-a-tour` },
        relatedType: "tour",
        relatedId: r.id,
      }).catch((e) => console.error("[tour cancellation email failed]", (e as Error).message?.slice(0, 120)));
  return cancelled.length;
}

/** Puts a called-off date back on the schedule (sign-ups that were cancelled stay cancelled). */
export async function reopenTourDate(db: Executor, actor: Actor, date: string) {
  await db.delete(tourClosures).where(eq(tourClosures.tourDate, date));
  await audit(db, actor, { action: "tour.reopen_date", entityType: "tour", entityId: date, summary: `Reopened the ${tourDateLabel(date)} group tour` });
}

/** Evening before: a reminder to everyone signed up for tomorrow's tour. Safe to run more than once. */
export async function sendTourReminders(db: Executor, opts: { baseUrl: string; now?: Date }) {
  const tomorrow = addDaysISO(todayLA(opts.now ?? new Date()), 1);
  const [closed] = await db.select().from(tourClosures).where(eq(tourClosures.tourDate, tomorrow));
  const due = !isGroupTourDate(tomorrow) || closed ? [] : await db
    .select()
    .from(tourRegistrations)
    .where(and(eq(tourRegistrations.tourDate, tomorrow), eq(tourRegistrations.status, "confirmed"), isNull(tourRegistrations.reminderSentAt)));
  for (const r of due.filter((x) => x.email)) {
    // Claim it first, so two runs can't both send.
    const [claimed] = await db
      .update(tourRegistrations)
      .set({ reminderSentAt: new Date() })
      .where(and(eq(tourRegistrations.id, r.id), isNull(tourRegistrations.reminderSentAt)))
      .returning({ id: tourRegistrations.id });
    if (!claimed) continue;
    await notifyStaff(db, {
      key: "tour_reminder",
      to: r.email,
      vars: { name: r.name.split(" ")[0], time: TOUR_TIME_LABEL, date: tourDateLabel(r.tourDate), details: tourDetails(r.tourDate, opts.baseUrl), manage_link: `${opts.baseUrl}${tourManagePath(r.id)}` },
      relatedType: "tour",
      relatedId: r.id,
    }).catch((e) => console.error("[tour reminder failed]", (e as Error).message?.slice(0, 120)));
  }
  // Private tours tomorrow, too.
  const { sendPrivateTourReminders } = await import("./private-tours");
  return due.length + (await sendPrivateTourReminders(db, opts));
}

/** Sign-ups for the admin Tours page: these dates, everyone (cancelled too), in sign-up order. */
export async function tourRegistrationsFor(db: Executor, from: string, to: string) {
  return db
    .select()
    .from(tourRegistrations)
    .where(and(gte(tourRegistrations.tourDate, from), lte(tourRegistrations.tourDate, to)))
    .orderBy(asc(tourRegistrations.tourDate), asc(tourRegistrations.createdAt));
}

/** A calendar invite (.ics) for a sign-up. */
export function tourIcs(r: { id: string; tourDate: string }, baseUrl: string) {
  const start = tourStartsAt(r.tourDate);
  const end = new Date(start.getTime() + TOUR_MINUTES * 60_000);
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Yalla//Group tour//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:tour-${r.id}@yallaspacesd.com`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    "SUMMARY:Yalla group tour",
    `LOCATION:${esc(site.address.value ?? "Yalla, Bankers Hill, San Diego")}`,
    `DESCRIPTION:${esc(`Group tour of Yalla. Parking guide: ${baseUrl}/parking`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
