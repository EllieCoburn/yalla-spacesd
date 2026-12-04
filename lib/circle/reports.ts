/**
 * Yalla Circle reporting for Admin → Yalla Circle → Reports. Prepaid funding (membership payments that add balance)
 * and redemption (balance spent on bookings) are reported separately so a sale is never counted twice: membership
 * cash is revenue collected; redemption is the same money being used, not new revenue.
 */
import { and, eq, gte, inArray, like, lt, sql } from "drizzle-orm";
import type { Executor } from "@/lib/db";
import { auditLog, bookingItems, bookings, invoiceLines, playPassPlans, playPassSubscriptions, programs, sessions, walletAllocations, walletEntries } from "@/lib/db/schema";
import { addDaysISO, todayLA, zonedDateTime } from "@/lib/time";
import { firstOfNextMonth } from "./membership";
import { SAVINGS_PREFIX } from "./savings";

export async function circleInsights(db: Executor, month = todayLA().slice(0, 7)) {
  const start = `${month}-01`;
  const end = firstOfNextMonth(start);
  const from = zonedDateTime(start, "00:00");
  const to = zonedDateTime(end, "00:00");

  // Outstanding balance by origin: what members contributed, and Yalla's complimentary credit not yet used.
  const left = sql<number>`coalesce((select sum(e.amount_cents) from wallet_entries e where e.allocation_id = ${walletAllocations.id}), 0)`;
  const [owed] = await db
    .select({
      purchased: sql<number>`coalesce(sum(${left}) filter (where ${walletAllocations.paidOrigin}), 0)::int`,
      complimentary: sql<number>`coalesce(sum(${left}) filter (where not ${walletAllocations.paidOrigin}), 0)::int`,
    })
    .from(walletAllocations)
    .where(eq(walletAllocations.account, "play_pass"));

  // Funding added this month, by origin.
  const [funded] = await db
    .select({
      purchased: sql<number>`coalesce(sum(amount_cents) filter (where paid_origin), 0)::int`,
      complimentary: sql<number>`coalesce(sum(amount_cents) filter (where not paid_origin), 0)::int`,
    })
    .from(walletAllocations)
    .where(and(eq(walletAllocations.account, "play_pass"), gte(walletAllocations.createdAt, from), lt(walletAllocations.createdAt, to)));

  // Redemption this month by program (net of returns).
  const byProgram = await db
    .select({ name: programs.name, cents: sql<number>`coalesce(-sum(${walletEntries.amountCents}), 0)::int`, items: sql<number>`count(distinct ${walletEntries.bookingItemId})::int` })
    .from(walletEntries)
    .innerJoin(bookingItems, eq(bookingItems.id, walletEntries.bookingItemId))
    .innerJoin(sessions, eq(sessions.id, bookingItems.sessionId))
    .innerJoin(programs, eq(programs.id, sessions.programId))
    .where(and(eq(walletEntries.account, "play_pass"), inArray(walletEntries.kind, ["booking_debit", "booking_refund"]), gte(walletEntries.createdAt, from), lt(walletEntries.createdAt, to)))
    .groupBy(programs.name)
    .orderBy(sql`3 desc`);

  // Member savings given this month (discount lines; paid by the business, not cash in).
  const [saving] = await db
    .select({ cents: sql<number>`coalesce(-sum(${invoiceLines.amountCents}), 0)::int`, n: sql<number>`count(*)::int` })
    .from(invoiceLines)
    .where(and(like(invoiceLines.description, `${SAVINGS_PREFIX}%`), gte(invoiceLines.createdAt, from), lt(invoiceLines.createdAt, to)));

  // Membership changes this month.
  const [changes] = await db
    .select({
      upgrades: sql<number>`count(*) filter (where ${auditLog.action} = 'playpass.upgrade')::int`,
      changes: sql<number>`count(*) filter (where ${auditLog.action} = 'playpass.plan_change')::int`,
      joined: sql<number>`count(*) filter (where ${auditLog.action} = 'playpass.activated')::int`,
    })
    .from(auditLog)
    .where(and(gte(auditLog.at, from), lt(auditLog.at, to)));
  const [ended] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(playPassSubscriptions)
    .where(and(gte(playPassSubscriptions.canceledAt, from), lt(playPassSubscriptions.canceledAt, to)));

  // Active memberships by tier (Circle and any legacy versions still served).
  const tiers = await db
    .select({ name: playPassPlans.name, n: sql<number>`count(*)::int`, mrr: sql<number>`sum(${playPassPlans.priceCents})::int` })
    .from(playPassSubscriptions)
    .innerJoin(playPassPlans, eq(playPassPlans.id, playPassSubscriptions.planId))
    .where(inArray(playPassSubscriptions.status, ["active", "past_due"]))
    .groupBy(playPassPlans.name, playPassPlans.sortOrder)
    .orderBy(playPassPlans.sortOrder);

  // Circle spots set aside vs used by Circle families, for sessions in the month, by program.
  const spots = await db
    .select({
      name: programs.name,
      set: sql<number>`sum(${sessions.circleSpots})::int`,
      used: sql<number>`coalesce(sum((select coalesce(sum(bi.spots), 0) from booking_items bi join bookings b on b.id = bi.booking_id where bi.session_id = ${sessions.id} and b.circle_member and bi.status = 'confirmed')), 0)::int`,
      sessions: sql<number>`count(*)::int`,
    })
    .from(sessions)
    .innerJoin(programs, eq(programs.id, sessions.programId))
    .where(and(gte(sessions.localDate, start), lt(sessions.localDate, end), sql`${sessions.circleSpots} > 0`))
    .groupBy(programs.name);

  // Circle families' bookings by program (all payment methods): how members use Yalla.
  const usage = await db
    .select({ name: programs.name, children: sql<number>`coalesce(sum(${bookingItems.spots}), 0)::int` })
    .from(bookingItems)
    .innerJoin(bookings, eq(bookings.id, bookingItems.bookingId))
    .innerJoin(sessions, eq(sessions.id, bookingItems.sessionId))
    .innerJoin(programs, eq(programs.id, sessions.programId))
    .where(and(eq(bookings.circleMember, true), eq(bookingItems.status, "confirmed"), gte(sessions.localDate, start), lt(sessions.localDate, end)))
    .groupBy(programs.name)
    .orderBy(sql`2 desc`);

  return {
    month,
    periodEnd: addDaysISO(end, -1),
    owedPurchasedCents: owed.purchased,
    owedComplimentaryCents: owed.complimentary,
    fundedPurchasedCents: funded.purchased,
    fundedComplimentaryCents: funded.complimentary,
    redemptionByProgram: byProgram,
    memberSavingsCents: saving.cents,
    memberSavingsN: saving.n,
    joined: changes.joined,
    upgrades: changes.upgrades,
    planChanges: changes.changes,
    ended: ended.n,
    tiers,
    spots,
    usage,
  };
}
