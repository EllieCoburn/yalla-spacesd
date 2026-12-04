/**
 * The weekly priority Flex release: once next week of Yalla Flex opens to Circle families (Fridays at 6pm by default,
 * Settings → Yalla Circle), each active member household gets one "Your priority Flex booking is open" email. Recorded once per week in `circle_releases`, so
 * running the job again (both daily runs call it) never sends twice. Only when a program releases weekly.
 */
import { and, eq, gte, inArray } from "drizzle-orm";
import type { DB } from "@/lib/db";
import { circleReleases, messages, playPassSubscriptions, programs } from "@/lib/db/schema";
import { getPolicy } from "@/lib/ops/settings";
import { openSubscription } from "./membership";
import { notifyFamily } from "@/lib/notify";
import { addDaysISO, fmtDate, todayLA } from "@/lib/time";
import { activeCircleMember } from "./savings";
import { hasPriority, releaseConfig, releaseFor, weekStartOf, whenLabel } from "./priority";
import { usd, walletSummary } from "./wallet";

/** The upcoming weeks' release times (for Admin and the portal's priority calendar). */
export async function upcomingReleases(db: DB, weeks = 4, now = new Date()) {
  const cfg = await releaseConfig(db);
  const first = addDaysISO(weekStartOf(todayLA(now)), 7);
  return Array.from({ length: weeks }, (_, i) => {
    const r = releaseFor(addDaysISO(first, i * 7), cfg);
    return { ...r, weekEnd: addDaysISO(r.weekStart, 6), open: now >= r.memberOpensAt, public: now >= r.publicOpensAt };
  });
}

export async function sendWeeklyRelease(db: DB, opts: { baseUrl: string; now?: Date }) {
  const now = opts.now ?? new Date();
  const weekly = (await db.select({ id: programs.id, slug: programs.slug }).from(programs).where(and(eq(programs.weeklyRelease, true), eq(programs.status, "published")))).filter((p) => hasPriority(p.slug));
  if (!weekly.length) return { sent: 0, week: null as string | null };
  const cfg = await releaseConfig(db);
  const next = releaseFor(addDaysISO(weekStartOf(todayLA(now)), 7), cfg);
  if (now < next.memberOpensAt) return { sent: 0, week: next.weekStart };
  // Claim the week first: a second run (or a concurrent one) finds the row and stops.
  const [row] = await db
    .insert(circleReleases)
    .values({ weekStart: next.weekStart, memberOpensAt: next.memberOpensAt, publicOpensAt: next.publicOpensAt })
    .onConflictDoNothing({ target: circleReleases.weekStart })
    .returning();
  if (!row) return { sent: 0, week: next.weekStart };
  const subs = await db.select({ familyId: playPassSubscriptions.familyId }).from(playPassSubscriptions).where(inArray(playPassSubscriptions.status, ["active"]));
  let sent = 0;
  for (const { familyId } of subs) {
    if (!(await activeCircleMember(db, familyId, todayLA(now)))) continue;
    const w = await walletSummary(db, familyId);
    await notifyFamily(db, {
      key: "circle_week_release",
      familyId,
      vars: {
        week: `${fmtDate(next.weekStart, "EEEE, MMMM d")} – ${fmtDate(addDaysISO(next.weekStart, 6), "EEEE, MMMM d")}`,
        week_short: `${fmtDate(next.weekStart, "MMM d")} – ${fmtDate(addDaysISO(next.weekStart, 6), next.weekStart.slice(5, 7) === addDaysISO(next.weekStart, 6).slice(5, 7) ? "d" : "MMM d")}`,
        public_opens: whenLabel(next.publicOpensAt),
        balance: usd(w.passCents),
        // Through sign-in (straight through when already signed in), so the calendar shows the Circle window as open.
        book_link: `${opts.baseUrl}/portal?next=${encodeURIComponent(`/book?offering=drop_in&date=${next.weekStart}`)}`,
      },
      related: { type: "family", id: familyId },
      createdBy: "Yalla Circle",
    });
    sent++;
  }
  await db.update(circleReleases).set({ emailedAt: new Date(), recipients: sent }).where(eq(circleReleases.id, row.id));
  return { sent, week: next.weekStart };
}

/**
 * A gentle note when a booking leaves a Circle member's balance below the threshold (Settings → Yalla Circle),
 * at most once a calendar month. Never urgent: they can keep booking, paying the rest by card with the member saving.
 */
export async function lowBalanceNotice(db: DB, familyId: string, opts: { baseUrl: string; now?: Date }) {
  const now = opts.now ?? new Date();
  const threshold = Number(await getPolicy(db, "circle.lowBalanceCents"));
  if (!threshold || threshold <= 0) return false;
  if (!(await activeCircleMember(db, familyId, todayLA(now)))) return false;
  const w = await walletSummary(db, familyId);
  if (w.passCents >= threshold) return false;
  const monthStart = new Date(`${todayLA(now).slice(0, 8)}01T08:00:00Z`);
  const [already] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.familyId, familyId), eq(messages.templateKey, "circle_low_balance"), gte(messages.createdAt, monthStart)))
    .limit(1);
  if (already) return false;
  const sub = await openSubscription(db, familyId);
  await notifyFamily(db, {
    key: "circle_low_balance",
    familyId,
    vars: { balance: usd(w.passCents), next_renewal: fmtDate(sub?.nextRenewalOn ?? addDaysISO(todayLA(now), 1), "EEEE, MMMM d"), portal_link: `${opts.baseUrl}/portal/circle` },
    related: { type: "family", id: familyId },
    createdBy: "Yalla Circle",
  });
  return true;
}
