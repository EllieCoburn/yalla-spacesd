/**
 * Circle administration: the overview, the member list, plan versions and the financial view.
 *
 * Reporting keeps cash and prepaid value apart. Membership payments are cash received; wallet
 * allocations and redemptions are prepaid value moving between "owed to families" and "earned",
 * not new cash, so they're never added to receipts.
 */
import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { hasPriority } from "./priority";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { auditLog, families, guardians, invoices, payments, playPassCharges, playPassPlans, playPassSubscriptions, programs, sessions, walletAllocations, walletEntries } from "@/lib/db/schema";
import { addDaysISO, todayLA, zonedDateTime } from "@/lib/time";
import { firstOfNextMonth } from "./membership";

const monthRange = (month: string) => {
  const start = `${month}-01`;
  const end = firstOfNextMonth(start);
  return { start, end, from: zonedDateTime(start, "00:00"), to: zonedDateTime(end, "00:00") };
};

export async function overview(db: Executor, month = todayLA().slice(0, 7)) {
  const { from, to } = monthRange(month);
  const subs = await db
    .select({ s: playPassSubscriptions, plan: playPassPlans })
    .from(playPassSubscriptions)
    .innerJoin(playPassPlans, eq(playPassPlans.id, playPassSubscriptions.planId))
    .where(inArray(playPassSubscriptions.status, ["active", "past_due"]));
  const nextPlans = await db.select().from(playPassPlans);
  const byId = new Map(nextPlans.map((p) => [p.id, p]));
  const tiers = new Map<string, number>();
  for (const r of subs) tiers.set(r.plan.name, (tiers.get(r.plan.name) ?? 0) + 1);
  const renewing = subs.filter((r) => !r.s.cancelAtPeriodEnd);
  const [charges] = await db
    .select({
      paidN: sql<number>`count(*) filter (where status in ('paid','refunded','disputed'))::int`,
      paidCents: sql<number>`coalesce(sum(amount_cents) filter (where status in ('paid','refunded','disputed')), 0)::int`,
      failedN: sql<number>`count(*) filter (where status = 'failed')::int`,
    })
    .from(playPassCharges)
    .where(and(gte(playPassCharges.createdAt, from), lt(playPassCharges.createdAt, to)));
  const [liability] = await db.select({ n: sql<number>`coalesce(sum(${walletEntries.amountCents}), 0)::int` }).from(walletEntries);
  const [redeemed] = await db
    .select({ n: sql<number>`coalesce(-sum(${walletEntries.amountCents}) filter (where kind in ('booking_debit','booking_refund')), 0)::int` })
    .from(walletEntries)
    .where(and(eq(walletEntries.account, "play_pass"), gte(walletEntries.createdAt, from), lt(walletEntries.createdAt, to)));
  const [cancelled] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(playPassSubscriptions)
    .where(and(gte(playPassSubscriptions.canceledAt, from), lt(playPassSubscriptions.canceledAt, to)));
  const changes = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(playPassSubscriptions)
    .where(and(inArray(playPassSubscriptions.status, ["active", "past_due"]), sql`${playPassSubscriptions.nextPlanId} is not null`));
  const [changeLog] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(and(eq(auditLog.action, "playpass.plan_change"), gte(auditLog.at, from), lt(auditLog.at, to)));
  return {
    active: subs.filter((r) => r.s.status === "active").length,
    pastDue: subs.filter((r) => r.s.status === "past_due").length,
    tiers: [...tiers.entries()],
    mrrCents: renewing.reduce((s, r) => s + r.plan.priceCents, 0),
    upcomingRenewalCents: renewing.reduce((s, r) => s + (r.s.nextPlanId ? (byId.get(r.s.nextPlanId)?.priceCents ?? r.plan.priceCents) : r.plan.priceCents), 0),
    endingN: subs.filter((r) => r.s.cancelAtPeriodEnd).length,
    paymentsN: charges.paidN,
    paymentsCents: charges.paidCents,
    failedN: charges.failedN,
    liabilityCents: liability.n,
    redeemedCents: redeemed.n,
    cancelledN: cancelled.n,
    pendingChangesN: changes[0].n,
    changesThisMonthN: changeLog?.n ?? 0,
  };
}

/** Cash and prepaid value for a month, kept separate (see file note). */
export async function financialReport(db: Executor, month = todayLA().slice(0, 7)) {
  const { start, end, from, to } = monthRange(month);
  const [cash] = await db
    .select({
      collected: sql<number>`coalesce(sum(amount_cents) filter (where status in ('paid','refunded','disputed')), 0)::int`,
      refunded: sql<number>`coalesce(sum(refunded_cents), 0)::int`,
    })
    .from(playPassCharges)
    .where(and(gte(playPassCharges.createdAt, from), lt(playPassCharges.createdAt, to)));
  const [alloc] = await db
    .select({ n: sql<number>`coalesce(sum(${walletAllocations.amountCents}), 0)::int` })
    .from(walletAllocations)
    .where(and(eq(walletAllocations.account, "play_pass"), gte(walletAllocations.createdAt, from), lt(walletAllocations.createdAt, to)));
  const [moves] = await db
    .select({
      redeemed: sql<number>`coalesce(-sum(amount_cents) filter (where kind = 'booking_debit'), 0)::int`,
      restored: sql<number>`coalesce(sum(amount_cents) filter (where kind = 'booking_refund'), 0)::int`,
      reversed: sql<number>`coalesce(-sum(amount_cents) filter (where kind = 'payment_reversal'), 0)::int`,
      adjusted: sql<number>`coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0)::int`,
    })
    .from(walletEntries)
    .where(and(gte(walletEntries.createdAt, from), lt(walletEntries.createdAt, to)));
  const [closing] = await db
    .select({ n: sql<number>`coalesce(sum(${walletEntries.amountCents}), 0)::int` })
    .from(walletEntries)
    .where(and(eq(walletEntries.account, "play_pass"), lt(walletEntries.createdAt, to)));
  // Card payments on booking invoices: with Circle balance on the same invoice (members' top-ups) or without.
  const cardRows = await db
    .select({
      amount: payments.amountCents,
      withWallet: sql<boolean>`exists (select 1 from payments w where w.invoice_id = ${payments.invoiceId} and w.method = 'play_pass' and w.status = 'succeeded')`,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .where(and(eq(payments.status, "succeeded"), eq(payments.method, "card"), sql`${invoices.bookingId} is not null`, gte(payments.succeededAt, from), lt(payments.succeededAt, to)));
  return {
    month,
    periodStart: start,
    periodEnd: addDaysISO(end, -1),
    membershipCashCents: cash.collected - cash.refunded,
    membershipRefundsCents: cash.refunded,
    allocatedCents: alloc.n,
    redeemedCents: moves.redeemed - moves.restored,
    reversedCents: moves.reversed,
    adjustedCents: moves.adjusted,
    unredeemedCents: closing.n,
    directBookingCents: cardRows.filter((r) => !r.withWallet).reduce((s, r) => s + r.amount, 0),
    memberCardCents: cardRows.filter((r) => r.withWallet).reduce((s, r) => s + r.amount, 0),
  };
}

/** Families with a Circle membership, or with a wallet balance, newest first. */
export async function memberList(db: Executor, q?: string) {
  const subs = await db
    .select({ s: playPassSubscriptions, plan: playPassPlans, f: families })
    .from(playPassSubscriptions)
    .innerJoin(playPassPlans, eq(playPassPlans.id, playPassSubscriptions.planId))
    .innerJoin(families, eq(families.id, playPassSubscriptions.familyId))
    .where(
      and(
        sql`${playPassSubscriptions.status} <> 'abandoned'`,
        q
          ? or(
              ilike(families.name, `%${q}%`),
              sql`exists (select 1 from guardians g where g.family_id = ${families.id} and (g.email ilike ${`%${q}%`} or (g.first_name || ' ' || g.last_name) ilike ${`%${q}%`}))`,
            )
          : undefined,
      ),
    )
    .orderBy(desc(playPassSubscriptions.createdAt));
  // Keep each family's latest subscription.
  const seen = new Set<string>();
  const latest = subs.filter((r) => (seen.has(r.f.id) ? false : (seen.add(r.f.id), true)));
  const balances = latest.length
    ? await db
        .select({ familyId: walletEntries.familyId, n: sql<number>`sum(${walletEntries.amountCents})::int` })
        .from(walletEntries)
        .where(
          inArray(
            walletEntries.familyId,
            latest.map((r) => r.f.id),
          ),
        )
        .groupBy(walletEntries.familyId)
    : [];
  const bal = new Map(balances.map((b) => [b.familyId, b.n]));
  return latest.map((r) => ({ ...r, balanceCents: bal.get(r.f.id) ?? 0 }));
}

export async function familyEmail(db: Executor, familyId: string) {
  const [g] = await db.select().from(guardians).where(and(eq(guardians.familyId, familyId), eq(guardians.isPrimary, true)));
  return g ?? null;
}

/**
 * A new price or allocation for a tier. Creates a new plan version for new members and retires the
 * old one from sale; existing members stay on the version they joined (their Stripe price is
 * unchanged), so nobody's price changes silently.
 */
export async function newPlanVersion(db: DB, actor: Actor, input: { tier: string; name: string; priceCents: number; allocationCents: number; minExperiences?: number; badge?: string | null }) {
  if (input.priceCents <= 0 || input.allocationCents <= 0) throw new OpsError("invalid", "Enter a monthly contribution and a monthly credit above zero.");
  if (input.allocationCents < input.priceCents) throw new OpsError("invalid", "The monthly credit can’t be less than the contribution.");
  if (!input.name.trim()) throw new OpsError("invalid", "Give the membership a name.");
  return db.transaction(async (tx) => {
    const [old] = await tx
      .select()
      .from(playPassPlans)
      .where(and(eq(playPassPlans.tier, input.tier), eq(playPassPlans.active, true)));
    if (old) await tx.update(playPassPlans).set({ active: false, retiredAt: new Date() }).where(eq(playPassPlans.id, old.id));
    const [p] = await tx
      .insert(playPassPlans)
      .values({ tier: input.tier, name: input.name.trim(), priceCents: input.priceCents, allocationCents: input.allocationCents, minExperiences: input.minExperiences ?? 0, badge: input.badge?.trim() || null, sortOrder: old?.sortOrder ?? 9, createdBy: actor.name })
      .returning();
    await audit(tx, actor, {
      action: "playpass.plan_version",
      entityType: "setting",
      entityId: p.id,
      summary: `${p.name} for new members: $${p.priceCents / 100}/month with $${p.allocationCents / 100} to spend${old ? ` (was $${old.priceCents / 100} with $${old.allocationCents / 100})` : ""}`,
    });
    return p;
  });
}

/** Which programs accept Circle balance. */
export async function setProgramEligibility(db: Executor, actor: Actor, programId: string, flags: { eligible: boolean; redemption: boolean }) {
  const [p] = await db
    .update(programs)
    .set({ playPassEligible: flags.eligible, walletRedemptionAllowed: flags.redemption, updatedAt: new Date() })
    .where(eq(programs.id, programId))
    .returning();
  if (!p) throw new OpsError("not_found", "Program not found.");
  await audit(db, actor, {
    action: "playpass.eligibility",
    entityType: "program",
    entityId: p.id,
    summary: `${p.name}: Circle eligible ${flags.eligible ? "yes" : "no"}, wallet redemption ${flags.redemption ? "allowed" : "not allowed"}`,
  });
}

/** Each family's balance, oldest unused funds first (for reviewing rollover before any policy applies). */
export async function outstandingBalances(db: Executor) {
  return db
    .select({ familyId: walletEntries.familyId, name: families.name, n: sql<number>`sum(${walletEntries.amountCents})::int`, oldest: sql<string>`min(${walletEntries.createdAt})` })
    .from(walletEntries)
    .innerJoin(families, eq(families.id, walletEntries.familyId))
    .where(eq(walletEntries.account, "play_pass"))
    .groupBy(walletEntries.familyId, families.name)
    .having(sql`sum(${walletEntries.amountCents}) <> 0`)
    .orderBy(sql`min(${walletEntries.createdAt})`);
}

/* ── Priority booking ── */

/** Turn the weekly Circle release on or off for a program (Settings → Yalla Circle sets the day, time and window). */
export async function setWeeklyRelease(db: Executor, actor: Actor, programId: string, on: boolean) {
  const [prog] = await db.select({ slug: programs.slug }).from(programs).where(eq(programs.id, programId));
  if (on && prog && !hasPriority(prog.slug)) throw new OpsError("invalid", "Circle priority booking is for Yalla Flex only.");
  const [p] = await db.update(programs).set({ weeklyRelease: on, updatedAt: new Date() }).where(eq(programs.id, programId)).returning();
  if (!p) throw new OpsError("not_found", "Program not found.");
  await audit(db, actor, { action: "circle.weekly_release", entityType: "program", entityId: p.id, summary: `${p.name}: weekly Circle release ${on ? "on" : "off"}` });
}

/**
 * Set aside Circle spots on a program's sessions between two dates, on chosen weekdays (and optionally one cohort or
 * Flex age group). Never more than a session's own capacity: they come out of it, they're not extra.
 */
export async function setCircleSpots(
  db: Executor,
  actor: Actor,
  input: { programId: string; from: string; to: string; weekdays: number[]; spots: number; cohortId?: string | null; minAgeMonths?: number | null },
) {
  const [prog] = await db.select({ slug: programs.slug }).from(programs).where(eq(programs.id, input.programId));
  if (input.spots > 0 && !hasPriority(prog?.slug)) throw new OpsError("invalid", "Circle spots are for Yalla Flex only.");
  if (!Number.isInteger(input.spots) || input.spots < 0 || input.spots > 50) throw new OpsError("invalid", "Enter a number of spots from 0 to 50.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to) || input.to < input.from) throw new OpsError("invalid", "Choose a date range.");
  if (!input.weekdays.length) throw new OpsError("invalid", "Choose at least one day of the week.");
  if (input.to > addDaysISO(input.from, 370)) throw new OpsError("invalid", "Choose a range of a year or less.");
  const rows = await db
    .update(sessions)
    .set({ circleSpots: sql`least(${input.spots}, ${sessions.capacity})`, updatedAt: new Date() })
    .where(
      and(
        eq(sessions.programId, input.programId),
        gte(sessions.localDate, input.from),
        sql`${sessions.localDate} <= ${input.to}`,
        sql`extract(dow from ${sessions.localDate})::int = any(${sql.raw(`ARRAY[${input.weekdays.map((d) => Number(d)).join(",")}]::int[]`)})`,
        input.cohortId ? eq(sessions.cohortId, input.cohortId) : undefined,
        input.minAgeMonths != null ? eq(sessions.minAgeMonths, input.minAgeMonths) : undefined,
        sql`${sessions.status} <> 'cancelled'`,
      ),
    )
    .returning({ id: sessions.id, capacity: sessions.capacity, circleSpots: sessions.circleSpots });
  const [p] = await db.select({ name: programs.name }).from(programs).where(eq(programs.id, input.programId));
  const capped = rows.filter((r) => r.circleSpots < input.spots).length;
  await audit(db, actor, {
    action: "circle.spots",
    entityType: "program",
    entityId: input.programId,
    summary: `${p?.name ?? "Program"}: ${input.spots} Circle spot${input.spots === 1 ? "" : "s"} on ${rows.length} session${rows.length === 1 ? "" : "s"} (${input.from} to ${input.to})${capped ? `, ${capped} capped at capacity` : ""}`,
  });
  return { updated: rows.length, capped };
}

/** Upcoming sessions with Circle spots, and how many Circle families have taken. */
export async function circleSpotSessions(db: Executor, days = 28) {
  const today = todayLA();
  return db
    .select({
      id: sessions.id,
      program: programs.name,
      localDate: sessions.localDate,
      startsAt: sessions.startsAt,
      minAgeMonths: sessions.minAgeMonths,
      capacity: sessions.capacity,
      circleSpots: sessions.circleSpots,
      circleUsed: sql<number>`(select coalesce(sum(bi.spots), 0) from booking_items bi join bookings b on b.id = bi.booking_id where bi.session_id = ${sessions.id} and b.circle_member and (bi.status = 'confirmed' or (bi.status = 'held' and b.status in ('held','pending_payment','requested'))))::int`,
    })
    .from(sessions)
    .innerJoin(programs, eq(programs.id, sessions.programId))
    .where(and(gte(sessions.localDate, today), sql`${sessions.localDate} <= ${addDaysISO(today, days)}`, sql`${sessions.circleSpots} > 0`))
    .orderBy(sessions.startsAt)
    .limit(200);
}
