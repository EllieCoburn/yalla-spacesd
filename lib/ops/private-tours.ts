/**
 * Private tours, offered one family at a time. After a call, staff choose a few times that suit the family; the
 * family gets a personal link (no sign-in) showing only those times, picks one, and both sides get a confirmation.
 * They can change or cancel from the same link, and get a reminder the evening before.
 */
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { tourInvites } from "@/lib/db/schema";
import { linkKey } from "@/lib/links";
import { notifyStaff } from "@/lib/notify";
import { addDaysISO, fmtDate, fmtTime, localDateOf, todayLA, zonedDateTime } from "@/lib/time";
import { site } from "@/content/site";
import { teamRecipients } from "./team-notices";

export type TourInvite = typeof tourInvites.$inferSelect;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_OPTIONS = 8;

/** "Tuesday, December 8 at 10:00am" (Pacific). */
export const tourTimeLabel = (at: Date | string) => {
  const d = typeof at === "string" ? new Date(at) : at;
  return `${fmtDate(localDateOf(d), "EEEE, MMMM d")} at ${fmtTime(d)}`;
};

export const tourInvitePath = (id: string) => `/book-a-tour/private?i=${encodeURIComponent(id)}&k=${linkKey("tourinvite", id)}`;
export const tourInviteCalendarPath = (id: string) => `/book-a-tour/calendar?i=${encodeURIComponent(id)}&k=${linkKey("tourinvite", id)}`;

/** Times staff typed (a Pacific date and a time), as instants, earliest first, without duplicates. */
export function parseTourOptions(options: { date: string; time: string }[], now = new Date()): Date[] {
  const out = new Map<number, Date>();
  for (const o of options) {
    if (!o.date && !o.time) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date) || !/^\d{1,2}:\d{2}$/.test(o.time)) throw new OpsError("invalid", "Each time needs a date and a time.");
    const at = zonedDateTime(o.date, o.time.padStart(5, "0"));
    if (Number.isNaN(at.getTime())) throw new OpsError("invalid", "Please check the dates and times.");
    if (at <= now) throw new OpsError("invalid", `${tourTimeLabel(at)} has already passed.`);
    out.set(at.getTime(), at);
  }
  const list = [...out.values()].sort((a, b) => a.getTime() - b.getTime());
  if (!list.length) throw new OpsError("invalid", "Add at least one time to offer.");
  if (list.length > MAX_OPTIONS) throw new OpsError("invalid", `Offer up to ${MAX_OPTIONS} times.`);
  return list;
}

function details(at: Date, minutes: number, baseUrl: string) {
  return [
    `Date: ${fmtDate(localDateOf(at), "EEEE, MMMM d")}`,
    `Time: ${fmtTime(at)} (about ${minutes} minutes)`,
    `Where: ${site.address.value ?? "Yalla, Bankers Hill"}`,
    `Parking: [See our parking guide](${baseUrl}/parking)`,
  ].join("\n");
}

/** Staff offer a family a private tour at a few times; the family is emailed their personal link. */
export async function createTourInvite(
  db: Executor,
  actor: Actor,
  input: { name: string; email: string; phone?: string | null; note?: string | null; options: { date: string; time: string }[]; minutes?: number; baseUrl: string; send?: boolean },
  now = new Date(),
) {
  const name = input.name.trim().slice(0, 200);
  const email = input.email.trim().toLowerCase().slice(0, 200);
  if (!name) throw new OpsError("invalid", "Add the family’s name.");
  if (!EMAIL.test(email)) throw new OpsError("invalid", "Check the email address.");
  const times = parseTourOptions(input.options, now);
  const minutes = Math.min(180, Math.max(15, Math.round(input.minutes ?? 45)));
  const [inv] = await db
    .insert(tourInvites)
    .values({ name, email, phone: input.phone?.trim().slice(0, 40) || null, note: input.note?.trim().slice(0, 1000) || null, options: times.map((t) => t.toISOString()), minutes, createdBy: actor.name })
    .returning();
  await audit(db, actor, { action: "tour.invite", entityType: "tour_invite", entityId: inv.id, summary: `Offered ${name} a private tour (${times.length} time${times.length === 1 ? "" : "s"})` });
  if (input.send !== false) await sendTourInvite(db, inv, input.baseUrl);
  return inv;
}

/** Emails (or re-emails) the family their personal link. */
export async function sendTourInvite(db: Executor, inv: TourInvite, baseUrl: string) {
  const future = inv.options.filter((o) => new Date(o) > new Date());
  return notifyStaff(db, {
    key: "private_tour_invite",
    to: inv.email,
    vars: {
      name: inv.name.split(" ")[0],
      note: inv.note ? `${inv.note}\n\n` : "",
      options: (future.length ? future : inv.options).map((o) => `• ${tourTimeLabel(o)}`).join("\n"),
      link: `${baseUrl}${tourInvitePath(inv.id)}`,
    },
    relatedType: "tour_invite",
    relatedId: inv.id,
  });
}

/** The family picks one of their times (or changes to another). */
export async function bookTourInvite(db: DB, input: { id: string; at: string; phone?: string | null; childBirth?: string | null; message?: string | null; baseUrl: string }, now = new Date()) {
  const birth = input.childBirth?.trim() || null;
  if (birth && (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || Number.isNaN(Date.parse(birth)))) throw new OpsError("invalid", "Please check your child’s date of birth or due date.");
  const { inv, changed } = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tourinvite:${input.id}`}))`);
    const [inv] = await tx.select().from(tourInvites).where(eq(tourInvites.id, input.id));
    if (!inv) throw new OpsError("not_found", "We couldn’t find this invitation.");
    if (inv.status === "cancelled") throw new OpsError("closed", `This invitation is no longer open. Please contact us at ${site.email.value}.`);
    const pick = inv.options.find((o) => new Date(o).getTime() === new Date(input.at).getTime());
    if (!pick) throw new OpsError("invalid", "Please choose one of the times shown.");
    if (new Date(pick) <= now) throw new OpsError("closed", "That time has passed. Please choose another.");
    const changed = inv.status === "booked" && inv.chosenAt?.getTime() !== new Date(pick).getTime();
    const [u] = await tx
      .update(tourInvites)
      .set({
        status: "booked",
        chosenAt: new Date(pick),
        bookedAt: new Date(),
        reminderSentAt: changed ? null : inv.reminderSentAt,
        phone: input.phone?.trim().slice(0, 40) || inv.phone,
        childBirth: birth ?? inv.childBirth,
        message: input.message?.trim().slice(0, 2000) || inv.message,
      })
      .where(eq(tourInvites.id, inv.id))
      .returning();
    return { inv: u, changed };
  });
  const at = inv.chosenAt!;
  await notifyStaff(db, {
    key: "private_tour_confirmed",
    to: inv.email,
    vars: { name: inv.name.split(" ")[0], date: tourTimeLabel(at), details: details(at, inv.minutes, input.baseUrl), manage_link: `${input.baseUrl}${tourInvitePath(inv.id)}`, calendar_link: `${input.baseUrl}${tourInviteCalendarPath(inv.id)}` },
    relatedType: "tour_invite",
    relatedId: inv.id,
  }).catch((e) => console.error("[private tour confirmation failed]", (e as Error).message?.slice(0, 120)));
  const lines = [`Name: ${inv.name}`, `Email: ${inv.email}`, inv.phone ? `Phone: ${inv.phone}` : null, inv.childBirth ? `Child’s date of birth or due date: ${fmtDate(inv.childBirth, "MMMM d, yyyy")}` : null, inv.message ? `Message: ${inv.message}` : null].filter(Boolean);
  for (const to of await teamRecipients(db, "enquiries"))
    await notifyStaff(db, {
      key: "staff_private_tour_booked",
      to,
      vars: { name: inv.name, date: tourTimeLabel(at), changed: changed ? " (changed their time)" : "", details: lines.join("\n"), link: `${input.baseUrl}/admin/tours#private` },
      relatedType: "tour_invite",
      relatedId: inv.id,
      replyTo: inv.email,
    }).catch(() => undefined);
  return inv;
}

/** The family can't make their time: the invitation opens again so they can pick another. */
export async function releaseTourInvite(db: Executor, id: string) {
  const [u] = await db
    .update(tourInvites)
    .set({ status: "open", chosenAt: null, bookedAt: null, reminderSentAt: null })
    .where(and(eq(tourInvites.id, id), eq(tourInvites.status, "booked")))
    .returning();
  return u;
}

/** Staff withdraw an invitation (the link stops working). */
export async function cancelTourInvite(db: Executor, actor: Actor, id: string) {
  const [u] = await db.update(tourInvites).set({ status: "cancelled", cancelledAt: new Date(), cancelledBy: actor.name }).where(eq(tourInvites.id, id)).returning();
  if (!u) throw new OpsError("not_found", "We couldn’t find that invitation.");
  await audit(db, actor, { action: "tour.invite_cancel", entityType: "tour_invite", entityId: id, summary: `Withdrew ${u.name}’s private tour invitation` });
  return u;
}

export async function setInviteAttendance(db: Executor, actor: Actor, id: string, attendance: "attended" | "no_show" | null) {
  const [u] = await db.update(tourInvites).set({ attendance }).where(eq(tourInvites.id, id)).returning();
  if (!u) throw new OpsError("not_found", "We couldn’t find that invitation.");
  await audit(db, actor, { action: "tour.attendance", entityType: "tour_invite", entityId: id, summary: `${u.name}: ${attendance === "attended" ? "came to" : attendance === "no_show" ? "didn’t come to" : "cleared attendance for"} their private tour` });
  return u;
}

/** Evening before: a reminder for private tours tomorrow. Safe to run more than once. */
export async function sendPrivateTourReminders(db: Executor, opts: { baseUrl: string; now?: Date }) {
  const tomorrow = addDaysISO(todayLA(opts.now ?? new Date()), 1);
  const from = zonedDateTime(tomorrow, "00:00");
  const to = zonedDateTime(addDaysISO(tomorrow, 1), "00:00");
  const due = (await db.select().from(tourInvites).where(and(eq(tourInvites.status, "booked"), isNull(tourInvites.reminderSentAt), gte(tourInvites.chosenAt, from)))).filter((i) => i.chosenAt! < to);
  for (const inv of due) {
    const [claimed] = await db.update(tourInvites).set({ reminderSentAt: new Date() }).where(and(eq(tourInvites.id, inv.id), isNull(tourInvites.reminderSentAt))).returning({ id: tourInvites.id });
    if (!claimed) continue;
    await notifyStaff(db, {
      key: "tour_reminder",
      to: inv.email,
      vars: { name: inv.name.split(" ")[0], time: fmtTime(inv.chosenAt!), date: tourTimeLabel(inv.chosenAt!), details: details(inv.chosenAt!, inv.minutes, opts.baseUrl), manage_link: `${opts.baseUrl}${tourInvitePath(inv.id)}` },
      relatedType: "tour_invite",
      relatedId: inv.id,
    }).catch((e) => console.error("[private tour reminder failed]", (e as Error).message?.slice(0, 120)));
  }
  return due.length;
}

/** Invitations for Admin → Tours: open ones, and anything booked from two months ago on. */
export async function recentTourInvites(db: Executor) {
  const since = new Date(Date.now() - 62 * 864e5);
  return (await db.select().from(tourInvites).orderBy(desc(tourInvites.createdAt)).limit(200)).filter((i) => i.status === "open" || (i.chosenAt ?? i.createdAt) >= since);
}

/** A calendar invite (.ics) for a booked private tour. */
export function privateTourIcs(inv: { id: string; chosenAt: Date; minutes: number }, baseUrl: string) {
  const end = new Date(inv.chosenAt.getTime() + inv.minutes * 60_000);
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Yalla//Private tour//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:private-tour-${inv.id}@yallaspacesd.com`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(inv.chosenAt)}`,
    `DTEND:${stamp(end)}`,
    "SUMMARY:Private tour of Yalla",
    `LOCATION:${esc(site.address.value ?? "Yalla, Bankers Hill, San Diego")}`,
    `DESCRIPTION:${esc(`Private tour of Yalla. Parking guide: ${baseUrl}/parking`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
