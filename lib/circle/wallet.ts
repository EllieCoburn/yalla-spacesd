/**
 * Stored value: two separate financial accounts kept in one append-only ledger.
 *
 * - **Circle** (`account = "play_pass"`): monthly Yalla credit, added only when a membership payment succeeds
 *   (lib/circle/membership.ts), once per paid provider invoice, in two grants: the purchased part (never expires,
 *   stays usable after the membership ends) and Yalla's complimentary part. Complimentary credit is spent first
 *   and, for memberships under current terms, expires at the end of the month it was added
 *   (`circle_bonus_month_end`). Complimentary grants from earlier terms never expire.
 * - **Yalla Wallet** (`account = "wallet"`): every family has one, Circle or not. Holds returned booking value,
 *   refunds taken as credit, Circle balance returned from a cancelled booking, corrections, compensation and
 *   (only when classified and disclosed) complimentary promotional credit.
 *
 * Rules that keep them apart:
 * - Each grant (allocation) belongs to one account and records its source and paid/promotional provenance.
 * - A balance payment is recorded per account: method `wallet` ("Paid from Yalla Wallet") or `play_pass`
 *   ("Paid from Circle balance"). Labels always come from these postings, never from membership status.
 * - Debits name the grant and the booking item they paid for, so returns trace back exactly.
 * - Cancelling a booking returns Circle-funded value to the **Wallet** as paid credit (it never becomes
 *   spendable Circle balance again); Wallet-funded value returns to the grant it came from (same provenance).
 *   A checkout hold that ends unpaid is only released: nothing was spent, so no credit is created.
 * - Both accounts pay only for Camp Yalla and Yalla Happenings (lib/booking/balance-eligibility.ts), per item.
 * - Only `promotional` Wallet grants issued with an approval basis and a disclosure can expire: 24 calendar months
 *   after the later of issue and the family's latest successful Wallet redemption (America/Los_Angeles; the credit
 *   is usable through the end of the displayed date). Paid, returned, compensation and unknown-origin value never
 *   expires. No fees of any kind.
 * - Money is integer cents; each family's changes run under a row lock on the family; every posting is idempotent.
 */
import { and, asc, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { bookingItems, bookings, families, invoiceLines, invoices, payments, programs, sessions, walletAllocations, walletEntries, walletReservations } from "@/lib/db/schema";
import { refreshInvoiceStatus } from "@/lib/ops/billing";
import { balanceEligible, circleEligible } from "@/lib/booking/balance-eligibility";
import { addDaysISO, todayLA } from "@/lib/time";
import { recordWalletCredit } from "./credit-notice";

export type Account = "play_pass" | "wallet";
export type WalletSource = "booking_return" | "play_pass_return" | "refund_credit" | "paid_correction" | "compensation" | "promotional" | "legacy_unknown";
export const PROMO_POLICY = "promo_inactivity_24m";
/** Complimentary Circle credit usable through the last day of the month it was added. */
export const CIRCLE_BONUS_POLICY = "circle_bonus_month_end";
const EXPIRING = [PROMO_POLICY, CIRCLE_BONUS_POLICY];
/** Balances below this (in cents) of covered paid value can be redeemed for cash (Cal. Civ. Code § 1749.5(b)(2)). */
export const CASH_REDEMPTION_LIMIT_CENTS = 1500;

export const ACCOUNT_LABEL: Record<Account, string> = { play_pass: "Circle", wallet: "Yalla Wallet" };
export const PAID_FROM: Record<Account, string> = { play_pass: "Paid from Circle balance", wallet: "Paid from Yalla Wallet" };
export const SOURCE_LABEL: Record<string, string> = {
  membership_payment: "Circle membership payment",
  booking_return: "Returned booking payment",
  play_pass_return: "Circle balance returned from a cancelled booking",
  refund_credit: "Refund taken as credit",
  paid_correction: "Correction",
  compensation: "Compensation",
  promotional: "Promotional credit",
  legacy_unknown: "Credit",
};

/** 24 calendar months after a local date (Feb 29 becomes Feb 28 when the later year has none). */
export const creditExpiry = (from = todayLA()) => {
  const [y, m, d] = from.split("-").map(Number);
  const target = `${y + 2}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return new Date(`${target}T12:00:00Z`).toISOString().slice(0, 10) === target ? target : addDaysISO(`${y + 2}-03-01`, -1);
};

/** Whole days from `today` to `date` (both local dates). */
export const daysUntil = (date: string, today = todayLA()) => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);

export const usd = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export type WalletSummary = {
  /** Ledger balance of both accounts (before checkout holds). */
  balanceCents: number;
  reservedCents: number;
  /** Circle + Yalla Wallet available now. */
  availableCents: number;
  /** Circle balance available (purchased value). */
  passCents: number;
  /** Yalla Wallet balance available. */
  creditCents: number;
  /** Of the Wallet: paid (or unresolved) value, and promotional value. */
  walletPaidCents: number;
  walletPromoCents: number;
  /** Complimentary Circle credit that expires at month end, grouped by last day, soonest first. */
  circleBonusExpiries: { expiresOn: string; cents: number }[];
  /** Promotional credit that can expire, grouped by deadline, soonest first. */
  promoExpiries: { expiresOn: string; cents: number }[];
  /** The soonest promotional deadline, if any. */
  nextCreditExpiry: string | null;
};

const LEFT = sql<number>`coalesce((select sum(e.amount_cents) from wallet_entries e where e.allocation_id = "wallet_allocations"."id"), 0)::int`;

/** Serialize stored-value changes for one family. */
export async function lockFamily(tx: Executor, familyId: string) {
  await tx.select({ id: families.id }).from(families).where(eq(families.id, familyId)).for("update");
}

type Grant = typeof walletAllocations.$inferSelect & { left: number };

/** A promotional grant or complimentary Circle credit past its last day is no longer usable (paid value never is). */
const usable = (a: typeof walletAllocations.$inferSelect, today: string) => !(EXPIRING.includes(a.expiryPolicy) && a.expiresOn && a.expiresOn < today);

/**
 * Open grants in spending order.
 * - Circle: complimentary Circle credit first, then purchased value; oldest first within each (FIFO).
 * - Yalla Wallet: promotional credit with the earliest deadline first, then the oldest non-expiring value.
 */
export async function openGrants(db: Executor, familyId: string, account: Account, today = todayLA()): Promise<Grant[]> {
  const rows = await db
    .select({ a: walletAllocations, left: LEFT })
    .from(walletAllocations)
    .where(and(eq(walletAllocations.familyId, familyId), eq(walletAllocations.account, account)))
    .orderBy(asc(walletAllocations.periodStart), asc(walletAllocations.createdAt));
  const open = rows.filter((r) => r.left > 0 && usable(r.a, today)).map((r) => ({ ...r.a, left: r.left }));
  if (account === "wallet") {
    // Value with a deadline first (promotional credit, and complimentary Circle credit returned from a cancellation).
    const dated = (g: Grant) => EXPIRING.includes(g.expiryPolicy) && !!g.expiresOn;
    const promo = open.filter(dated).sort((a, b) => a.expiresOn!.localeCompare(b.expiresOn!));
    return [...promo, ...open.filter((g) => !dated(g))];
  }
  // Circle: Yalla's complimentary credit is used before what the family paid for, soonest expiry first.
  const comp = open.filter((g) => !g.paidOrigin).sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999"));
  return [...comp, ...open.filter((g) => g.paidOrigin)];
}

async function heldByAccount(db: Executor, familyId: string, exceptBookingId?: string) {
  const rows = await db
    .select({ bookingId: walletReservations.bookingId, amount: walletReservations.amountCents, wallet: walletReservations.creditCents })
    .from(walletReservations)
    .where(and(eq(walletReservations.familyId, familyId), eq(walletReservations.status, "held")));
  let pass = 0;
  let wallet = 0;
  for (const r of rows) {
    if (r.bookingId === exceptBookingId) continue;
    wallet += r.wallet;
    pass += r.amount - r.wallet;
  }
  return { pass, wallet, total: pass + wallet };
}

export async function walletSummary(db: Executor, familyId: string, today = todayLA()): Promise<WalletSummary> {
  const [pass, wallet] = await Promise.all([openGrants(db, familyId, "play_pass", today), openGrants(db, familyId, "wallet", today)]);
  const held = await heldByAccount(db, familyId);
  const passLeft = pass.reduce((s, g) => s + g.left, 0);
  const walletLeft = wallet.reduce((s, g) => s + g.left, 0);
  const promo = wallet.filter((g) => g.expiryPolicy === PROMO_POLICY && g.expiresOn);
  const byDate = new Map<string, number>();
  for (const g of promo) byDate.set(g.expiresOn!, (byDate.get(g.expiresOn!) ?? 0) + g.left);
  const promoExpiries = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([expiresOn, cents]) => ({ expiresOn, cents }));
  const passCents = Math.max(0, passLeft - held.pass);
  const creditCents = Math.max(0, walletLeft - held.wallet);
  const walletPromoCents = promo.reduce((s, g) => s + g.left, 0);
  const bonusByDate = new Map<string, number>();
  for (const g of pass) if (g.expiryPolicy === CIRCLE_BONUS_POLICY && g.expiresOn) bonusByDate.set(g.expiresOn, (bonusByDate.get(g.expiresOn) ?? 0) + g.left);
  const circleBonusExpiries = [...bonusByDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([expiresOn, cents]) => ({ expiresOn, cents }));
  return {
    circleBonusExpiries,
    balanceCents: passLeft + walletLeft,
    reservedCents: held.total,
    availableCents: passCents + creditCents,
    passCents,
    creditCents,
    walletPaidCents: Math.max(0, walletLeft - walletPromoCents - wallet.filter((g) => g.expiryPolicy === CIRCLE_BONUS_POLICY).reduce((s, g) => s + g.left, 0)),
    walletPromoCents,
    promoExpiries,
    nextCreditExpiry: promoExpiries[0]?.expiresOn ?? null,
  };
}

/**
 * Where a family's spendable balance comes from, for My Circle: Yalla's complimentary Circle credit, what the family
 * contributed, value returned to the Yalla Wallet from cancelled reservations, and other (promotional or courtesy)
 * Wallet credit. Before checkout holds, so it adds up to the ledger.
 */
export async function circleBreakdown(db: Executor, familyId: string, today = todayLA()) {
  const [pass, wallet] = await Promise.all([openGrants(db, familyId, "play_pass", today), openGrants(db, familyId, "wallet", today)]);
  const sum = (list: Grant[]) => list.reduce((s, g) => s + g.left, 0);
  return {
    complimentaryCents: sum(pass.filter((g) => !g.paidOrigin)),
    purchasedCents: sum(pass.filter((g) => g.paidOrigin)),
    returnedCents: sum(wallet.filter((g) => ["play_pass_return", "booking_return", "refund_credit"].includes(g.source))),
    otherCents: sum(wallet.filter((g) => !["play_pass_return", "booking_return", "refund_credit"].includes(g.source))),
  };
}

/* ── Adding value ── */

type AllocateInput = {
  familyId: string;
  account: Account;
  source: string;
  amountCents: number;
  sourceRef?: string | null;
  createdBy: string;
  note: string;
  subscriptionId?: string | null;
  planId?: string | null;
  kind?: "initial" | "renewal" | "adjustment" | "credit";
  periodStart?: string;
  paidOrigin?: boolean;
  promo?: { basis: string; approvedBy: string; disclosedAt: Date; expiresOn: string } | null;
  /** Complimentary Circle credit only: its last usable day (the end of the month it's added). */
  bonusExpiresOn?: string | null;
  origin?: { paymentId?: string | null; allocationId?: string | null; bookingId?: string | null; bookingItemId?: string | null; invoiceId?: string | null; refundId?: string | null };
  restrictedProgramIds?: string[] | null;
};

/**
 * Add value to one account. Idempotent on `sourceRef`: a second call with the same source returns null.
 * Circle balance can only be `membership_payment` (or a documented paid correction). Promotional value
 * must belong to the Wallet and carry an approval basis, an approver and a disclosure time.
 */
export async function allocate(tx: Executor, input: AllocateInput) {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new OpsError("invalid", "An amount must be a positive whole number of cents.");
  if (input.account === "play_pass" && !["membership_payment", "membership_bonus", "paid_correction"].includes(input.source)) throw new OpsError("invalid", "Circle balance comes only from a membership payment.");
  if (input.account === "play_pass" && input.source === "membership_bonus" && input.paidOrigin !== false) throw new OpsError("invalid", "Complimentary Circle credit is recorded as complimentary.");
  const promo = input.source === "promotional" ? input.promo : null;
  // Complimentary Circle credit (and that same credit returned from a cancelled booking) is the only value that expires at month end.
  if (input.bonusExpiresOn && !((input.account === "play_pass" && input.source === "membership_bonus") || (input.account === "wallet" && input.source === "play_pass_return" && input.paidOrigin === false)))
    throw new OpsError("invalid", "Only complimentary Circle credit expires at month end.");
  if (input.source === "promotional" && (input.account !== "wallet" || !promo?.basis?.trim() || !promo.approvedBy || !promo.disclosedAt)) throw new OpsError("invalid", "Promotional credit needs an approval basis and a shown expiry disclosure.");
  await lockFamily(tx, input.familyId);
  const [a] = await tx
    .insert(walletAllocations)
    .values({
      familyId: input.familyId,
      account: input.account,
      source: input.source,
      kind: input.kind ?? (input.account === "play_pass" ? "renewal" : "credit"),
      subscriptionId: input.subscriptionId ?? null,
      planId: input.planId ?? null,
      periodStart: input.periodStart ?? todayLA(),
      amountCents: input.amountCents,
      sourceRef: input.sourceRef ?? null,
      paidOrigin: promo ? false : (input.paidOrigin ?? true),
      expiryPolicy: promo ? PROMO_POLICY : input.bonusExpiresOn ? CIRCLE_BONUS_POLICY : "none",
      expiresOn: promo ? promo.expiresOn : (input.bonusExpiresOn ?? null),
      promoBasis: promo?.basis ?? null,
      promoApprovedBy: promo?.approvedBy ?? null,
      promoDisclosedAt: promo?.disclosedAt ?? null,
      reason: input.note,
      createdBy: input.createdBy,
      originPaymentId: input.origin?.paymentId ?? null,
      originAllocationId: input.origin?.allocationId ?? null,
      originBookingId: input.origin?.bookingId ?? null,
      originBookingItemId: input.origin?.bookingItemId ?? null,
      originInvoiceId: input.origin?.invoiceId ?? null,
      originRefundId: input.origin?.refundId ?? null,
      restrictedProgramIds: input.restrictedProgramIds ?? null,
    })
    .onConflictDoNothing({ target: walletAllocations.sourceRef })
    .returning();
  if (!a) return null;
  await tx.insert(walletEntries).values({
    familyId: input.familyId,
    allocationId: a.id,
    account: input.account,
    kind: input.account === "play_pass" ? "allocation" : "credit",
    amountCents: input.amountCents,
    note: input.note,
    createdBy: input.createdBy,
    idempotencyKey: `alloc:${a.id}`,
  });
  return a;
}

/**
 * Wallet credit. Non-expiring paid value unless it is a classified `promotional` grant with its approval and
 * disclosure, in which case the 24-month inactivity deadline starts now. Idempotent on `sourceRef`.
 */
export async function issueCredit(
  tx: Executor,
  input: {
    familyId: string;
    amountCents: number;
    sourceRef: string;
    note: string;
    createdBy: string;
    source?: WalletSource;
    promo?: { basis: string; approvedBy: string; disclosedAt?: Date } | null;
    origin?: AllocateInput["origin"];
    restrictedProgramIds?: string[] | null;
  },
) {
  const source = input.source ?? "booking_return";
  const today = todayLA();
  return allocate(tx, {
    familyId: input.familyId,
    account: "wallet",
    source,
    amountCents: input.amountCents,
    sourceRef: input.sourceRef,
    createdBy: input.createdBy,
    note: input.note,
    origin: input.origin,
    restrictedProgramIds: input.restrictedProgramIds,
    promo: source === "promotional" && input.promo ? { basis: input.promo.basis, approvedBy: input.promo.approvedBy, disclosedAt: input.promo.disclosedAt ?? new Date(), expiresOn: creditExpiry(today) } : null,
  });
}

/* ── What a balance may pay for ── */

/** Sessions Circle and Wallet may pay for (Camp Yalla and Yalla Happenings). */
export async function eligibleSessionIds(db: Executor, sessionIds: string[]) {
  if (!sessionIds.length) return new Set<string>();
  const rows = await db.select({ id: sessions.id, kind: programs.kind }).from(sessions).innerJoin(programs, eq(programs.id, sessions.programId)).where(inArray(sessions.id, sessionIds));
  return new Set(rows.filter((r) => balanceEligible(r.kind)).map((r) => r.id));
}

/** Sessions Circle balance can pay for: every bookable session. */
export async function circleSessionIds(db: Executor, sessionIds: string[]) {
  if (!sessionIds.length) return new Set<string>();
  const rows = await db.select({ id: sessions.id, kind: programs.kind }).from(sessions).innerJoin(programs, eq(programs.id, sessions.programId)).where(inArray(sessions.id, sessionIds));
  return new Set(rows.filter((r) => circleEligible(r.kind)).map((r) => r.id));
}

/** One fundable piece of an invoice: a booking item (net of its discounts), or a standalone program line. */
export type Unit = {
  key: string;
  bookingItemId: string | null;
  programId: string | null;
  /** Yalla Wallet credit may pay for it (by program category). */
  eligible: boolean;
  /** Circle balance may pay for it: any booked session or space reservation. */
  circleEligible: boolean;
  cents: number;
};

/**
 * Split an invoice into the pieces a balance could pay for. Item lines (and item discounts) stay with their
 * item; invoice-wide discounts, tax and adjustments are shared across charges in proportion. A line with no
 * booking item uses its own `programId`; with neither it is never eligible. Each unit's remaining value is
 * net of what balances have already paid for it on this invoice.
 */
export async function fundableUnits(db: Executor, invoiceId: string, opts: { gross?: boolean } = {}): Promise<Unit[]> {
  const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId));
  const itemIds = [...new Set(lines.map((l) => l.bookingItemId).filter(Boolean) as string[])];
  const itemKinds = new Map<string, { programId: string; kind: string; circle: boolean }>();
  if (itemIds.length) {
    const rows = await db
      .select({ id: bookingItems.id, programId: programs.id, kind: programs.kind })
      .from(bookingItems)
      .innerJoin(sessions, eq(sessions.id, bookingItems.sessionId))
      .innerJoin(programs, eq(programs.id, sessions.programId))
      .where(inArray(bookingItems.id, itemIds));
    for (const r of rows) itemKinds.set(r.id, { programId: r.programId, kind: r.kind, circle: circleEligible(r.kind) });
  }
  const lineProgramIds = [...new Set(lines.map((l) => l.programId).filter(Boolean) as string[])];
  const programKinds = new Map<string, { kind: string; circle: boolean }>();
  if (lineProgramIds.length)
    for (const p of await db.select({ id: programs.id, kind: programs.kind }).from(programs).where(inArray(programs.id, lineProgramIds))) programKinds.set(p.id, { kind: p.kind, circle: false });
  // A space reservation's invoice (desks, offices, rooms booked online) is a booking too: Circle balance pays for it.
  const [invRow] = await db.select({ spaceGroupId: invoices.spaceGroupId, membershipId: invoices.membershipId }).from(invoices).where(eq(invoices.id, invoiceId));
  const spaceInvoice = !!invRow?.spaceGroupId && !invRow.membershipId;

  const units = new Map<string, Unit & { charge: number }>();
  let shared = 0;
  for (const l of lines) {
    const isCharge = l.kind === "charge" || l.kind === "fee";
    let key: string | null = null;
    let programId: string | null = null;
    let kind: string | null = null;
    let circle = false;
    if (l.bookingItemId) {
      key = `item:${l.bookingItemId}`;
      programId = itemKinds.get(l.bookingItemId)?.programId ?? null;
      kind = itemKinds.get(l.bookingItemId)?.kind ?? null;
      circle = itemKinds.get(l.bookingItemId)?.circle ?? false;
    } else if (isCharge) {
      key = `line:${l.id}`;
      programId = l.programId;
      kind = l.programId ? (programKinds.get(l.programId)?.kind ?? null) : null;
      circle = spaceInvoice;
    }
    if (!key) {
      shared += l.amountCents;
      continue;
    }
    const u = units.get(key) ?? { key, bookingItemId: l.bookingItemId ?? null, programId, eligible: balanceEligible(kind), circleEligible: circle, cents: 0, charge: 0 };
    u.cents += l.amountCents;
    if (isCharge) u.charge += l.amountCents;
    units.set(key, u);
  }
  const list = [...units.values()];
  const charges = list.reduce((s, u) => s + Math.max(0, u.charge), 0);
  if (shared && charges > 0) {
    let given = 0;
    list.forEach((u, i) => {
      const part = i === list.length - 1 ? shared - given : Math.round((shared * Math.max(0, u.charge)) / charges);
      given += part;
      u.cents += part;
    });
  }
  if (opts.gross) return list.map(({ charge: _c, ...u }) => ({ ...u, cents: Math.max(0, u.cents) }));
  // Less what balances already paid for each piece on this invoice (net of anything returned).
  const paid = await db
    .select({ item: walletEntries.bookingItemId, n: sql<number>`-sum(${walletEntries.amountCents})::int` })
    .from(walletEntries)
    .where(and(eq(walletEntries.invoiceId, invoiceId), inArray(walletEntries.kind, ["booking_debit", "booking_refund"])))
    .groupBy(walletEntries.bookingItemId);
  const already = new Map(paid.map((p) => [p.item ?? "", p.n]));
  return list.map(({ charge: _c, ...u }) => ({ ...u, cents: Math.max(0, u.cents - (u.bookingItemId ? (already.get(u.bookingItemId) ?? 0) : 0)) }));
}

/** What a booked item actually cost on its invoice: its lines, its discounts and its share of invoice-wide ones. */
export async function itemNetCents(db: Executor, invoiceId: string, bookingItemId: string) {
  return (await fundableUnits(db, invoiceId, { gross: true })).find((u) => u.bookingItemId === bookingItemId)?.cents ?? 0;
}

/** The part of an invoice either balance may cover. */
export async function eligibleInvoiceCents(db: Executor, _bookingId: string | null, invoiceId: string) {
  return (await fundableUnits(db, invoiceId)).filter((u) => u.eligible || u.circleEligible).reduce((s, u) => s + u.cents, 0);
}

/**
 * Which pieces a grant may pay for. Circle balance (and Circle value returned to the Wallet from a cancelled
 * booking) follows Circle eligibility; other Wallet credit follows the program category.
 */
const grantCovers = (account: Account, g: { source: string }, u: Unit) => (account === "play_pass" || g.source === "play_pass_return" ? u.circleEligible : u.eligible);

type Piece = { allocationId: string; account: Account; bookingItemId: string | null; cents: number };

/**
 * Decide which grants pay for which eligible pieces. Yalla Wallet first (so promotional credit with a deadline
 * is used before it could lapse), then Circle; within each account, the order of `openGrants`. Grants with a
 * narrower program restriction only pay for those programs. `skip` is value already held by other checkouts,
 * taken from the front of each account's order. Never more than `cap` in total or per-account `max`.
 */
async function plan(
  db: Executor,
  familyId: string,
  units: Unit[],
  opts: { cap: number; wallet: boolean; playPass: boolean; max?: { wallet?: number; playPass?: number }; skip?: { wallet: number; pass: number } },
) {
  const pieces: Piece[] = [];
  let cap = opts.cap;
  const room = new Map(units.filter((u) => (u.eligible || u.circleEligible) && u.cents > 0).map((u) => [u.key, u.cents]));
  for (const account of ["wallet", "play_pass"] as Account[]) {
    if (account === "wallet" ? !opts.wallet : !opts.playPass) continue;
    let limit = (account === "wallet" ? opts.max?.wallet : opts.max?.playPass) ?? Number.POSITIVE_INFINITY;
    let skip = account === "wallet" ? (opts.skip?.wallet ?? 0) : (opts.skip?.pass ?? 0);
    for (const g of await openGrants(db, familyId, account)) {
      let left = g.left;
      const skipped = Math.min(left, skip);
      left -= skipped;
      skip -= skipped;
      for (const u of units) {
        if (left <= 0 || cap <= 0 || limit <= 0) break;
        const r = room.get(u.key) ?? 0;
        if (r <= 0) continue;
        if (!grantCovers(account, g, u)) continue;
        if (g.restrictedProgramIds?.length && (!u.programId || !g.restrictedProgramIds.includes(u.programId))) continue;
        const take = Math.min(left, r, cap, limit);
        pieces.push({ allocationId: g.id, account, bookingItemId: u.bookingItemId, cents: take });
        room.set(u.key, r - take);
        left -= take;
        cap -= take;
        limit -= take;
      }
    }
  }
  const total = (a: Account) => pieces.filter((p) => p.account === a).reduce((s, p) => s + p.cents, 0);
  return { pieces, wallet: total("wallet"), playPass: total("play_pass") };
}

/** What each balance could pay toward an invoice right now (for checkout and staff screens). */
export async function balancePreview(db: Executor, familyId: string, invoiceId: string, dueCents: number, opts: { wallet?: boolean; playPass?: boolean; exceptBookingId?: string } = {}) {
  const units = await fundableUnits(db, invoiceId);
  const held = await heldByAccount(db, familyId, opts.exceptBookingId);
  const p = await plan(db, familyId, units, { cap: dueCents, wallet: opts.wallet !== false, playPass: opts.playPass !== false, skip: { wallet: held.wallet, pass: held.pass } });
  return {
    wallet: p.wallet,
    playPass: p.playPass,
    eligibleCents: units.filter((u) => u.eligible || u.circleEligible).reduce((s, u) => s + u.cents, 0),
    ineligibleCents: units.filter((u) => !u.eligible && !u.circleEligible).reduce((s, u) => s + u.cents, 0),
  };
}

/** Write the debits for a plan: one balance payment per account used, with entries per grant and item. */
async function post(tx: Executor, actor: Actor, input: { familyId: string; invoiceId: string; bookingId: string | null; pieces: Piece[]; keyBase: string; reservationId?: string; note: string }) {
  const byAccount = new Map<Account, Piece[]>();
  for (const p of input.pieces) byAccount.set(p.account, [...(byAccount.get(p.account) ?? []), p]);
  let total = 0;
  for (const [account, pieces] of byAccount) {
    const amount = pieces.reduce((s, p) => s + p.cents, 0);
    if (amount <= 0) continue;
    const [pay] = await tx
      .insert(payments)
      .values({
        invoiceId: input.invoiceId,
        familyId: input.familyId,
        amountCents: amount,
        method: account,
        status: "succeeded",
        provider: account,
        idempotencyKey: `${account === "wallet" ? "wallet" : "play-pass"}:${input.keyBase}`,
        recordedBy: actor.name,
        succeededAt: new Date(),
      })
      .onConflictDoNothing({ target: payments.idempotencyKey })
      .returning();
    if (!pay) continue;
    let i = 0;
    for (const p of pieces)
      await tx.insert(walletEntries).values({
        familyId: input.familyId,
        allocationId: p.allocationId,
        account,
        kind: "booking_debit",
        amountCents: -p.cents,
        bookingId: input.bookingId,
        bookingItemId: p.bookingItemId,
        invoiceId: input.invoiceId,
        paymentId: pay.id,
        reservationId: input.reservationId ?? null,
        note: input.note,
        createdBy: actor.name,
        idempotencyKey: `debit:${account}:${input.keyBase}:${i++}`,
      });
    total += amount;
    if (account === "wallet") await extendPromoDeadlines(tx, input.familyId);
    await audit(tx, actor, { action: account === "wallet" ? "wallet.spent" : "playpass.spent", entityType: "invoice", entityId: input.invoiceId, summary: `${usd(amount)} ${account === "wallet" ? "paid from the Yalla Wallet" : "paid from Circle balance"} (${input.note})` });
  }
  return total;
}

/**
 * A successful, nonzero Wallet redemption restarts the 24-month inactivity period for the family's remaining
 * promotional credit: each deadline becomes 24 months after today if that's later. Deadlines never move earlier.
 */
export async function extendPromoDeadlines(tx: Executor, familyId: string, today = todayLA()) {
  const next = creditExpiry(today);
  await tx
    .update(walletAllocations)
    .set({ expiresOn: next })
    .where(and(eq(walletAllocations.familyId, familyId), eq(walletAllocations.account, "wallet"), eq(walletAllocations.expiryPolicy, PROMO_POLICY), isNotNull(walletAllocations.expiresOn), lt(walletAllocations.expiresOn, next), sql`${walletAllocations.expiresOn} >= ${today}`));
}

/* ── Checkout: hold, then spend on confirmation ── */

export async function heldReservation(db: Executor, bookingId: string) {
  const [r] = await db
    .select()
    .from(walletReservations)
    .where(and(eq(walletReservations.bookingId, bookingId), eq(walletReservations.status, "held")));
  return r ?? null;
}

export type BalanceChoice = { wallet?: boolean; playPass?: boolean };

/**
 * Hold balance for a booking being paid for: what the chosen accounts can pay toward its eligible items, never
 * more than is owed. Held value can't be spent by another checkout. Returns the amount held (0 if none).
 */
export async function reserveForBooking(db: DB, bookingId: string, invoiceId: string, outstandingCents: number, choice: BalanceChoice = {}) {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
    if (!b || !b.holdExpiresAt) return 0;
    await lockFamily(tx, b.familyId);
    const existing = await heldReservation(tx, bookingId);
    if (existing) return existing.amountCents;
    const held = await heldByAccount(tx, b.familyId);
    const p = await plan(tx, b.familyId, await fundableUnits(tx, invoiceId), { cap: outstandingCents, wallet: choice.wallet !== false, playPass: choice.playPass !== false, skip: { wallet: held.wallet, pass: held.pass } });
    const amount = p.wallet + p.playPass;
    if (amount <= 0) return 0;
    await tx.insert(walletReservations).values({ familyId: b.familyId, bookingId, invoiceId, amountCents: amount, creditCents: p.wallet, status: "held", expiresAt: b.holdExpiresAt });
    return amount;
  });
}

/**
 * What a booking's held balance will pay for, per booking item (planned exactly as `captureForBooking` will
 * spend it). Used to work out the Circle member saving on the part the balance doesn't cover.
 */
export async function heldCoverage(db: Executor, bookingId: string) {
  const out = new Map<string, number>();
  const r = await heldReservation(db, bookingId);
  if (!r) return out;
  const held = await heldByAccount(db, r.familyId, bookingId);
  const p = await plan(db, r.familyId, await fundableUnits(db, r.invoiceId), {
    cap: r.amountCents,
    wallet: r.creditCents > 0,
    playPass: r.amountCents - r.creditCents > 0,
    max: { wallet: r.creditCents, playPass: r.amountCents - r.creditCents },
    skip: { wallet: held.wallet, pass: held.pass },
  });
  for (const piece of p.pieces) out.set(piece.bookingItemId ?? "", (out.get(piece.bookingItemId ?? "") ?? 0) + piece.cents);
  return out;
}

/** The held amounts for a booking, split by account. */
export async function heldSplit(db: Executor, bookingId: string) {
  const r = await heldReservation(db, bookingId);
  return r ? { wallet: r.creditCents, playPass: r.amountCents - r.creditCents } : { wallet: 0, playPass: 0 };
}

/**
 * Spend the held value when the booking is confirmed: a "Paid from Yalla Wallet" and/or "Paid from Circle balance"
 * payment with matching debits. Idempotent. If the hold had already been released (a card payment landed late),
 * it takes what it can of the same amounts from what's available now; anything uncovered stays owed.
 */
export async function captureForBooking(tx: Executor, actor: Actor, bookingId: string) {
  const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b) return 0;
  await lockFamily(tx, b.familyId);
  let r = await heldReservation(tx, bookingId);
  if (!r) {
    const [released] = await tx
      .select()
      .from(walletReservations)
      .where(and(eq(walletReservations.bookingId, bookingId), eq(walletReservations.status, "released")))
      .orderBy(desc(walletReservations.createdAt))
      .limit(1);
    const captured = await tx.select({ id: walletReservations.id }).from(walletReservations).where(and(eq(walletReservations.bookingId, bookingId), eq(walletReservations.status, "captured")));
    if (!released || captured.length) return 0;
    const held = await heldByAccount(tx, b.familyId);
    const p = await plan(tx, b.familyId, await fundableUnits(tx, released.invoiceId), {
      cap: released.amountCents,
      wallet: released.creditCents > 0,
      playPass: released.amountCents - released.creditCents > 0,
      max: { wallet: released.creditCents, playPass: released.amountCents - released.creditCents },
      skip: { wallet: held.wallet, pass: held.pass },
    });
    if (p.wallet + p.playPass <= 0) return 0;
    [r] = await tx.insert(walletReservations).values({ familyId: b.familyId, bookingId, invoiceId: released.invoiceId, amountCents: p.wallet + p.playPass, creditCents: p.wallet, status: "held", expiresAt: new Date() }).returning();
  }
  const [inv] = await tx.select().from(invoices).where(eq(invoices.id, r.invoiceId));
  const held = await heldByAccount(tx, b.familyId, bookingId);
  const p = await plan(tx, b.familyId, await fundableUnits(tx, r.invoiceId), {
    cap: r.amountCents,
    wallet: r.creditCents > 0,
    playPass: r.amountCents - r.creditCents > 0,
    max: { wallet: r.creditCents, playPass: r.amountCents - r.creditCents },
    skip: { wallet: held.wallet, pass: held.pass },
  });
  const spent = await post(tx, actor, { familyId: b.familyId, invoiceId: r.invoiceId, bookingId, pieces: p.pieces, keyBase: r.id, reservationId: r.id, note: `Booking ${b.reference}${inv ? ` (${inv.number})` : ""}` });
  await tx.update(walletReservations).set({ status: "captured", settledAt: new Date() }).where(eq(walletReservations.id, r.id));
  await refreshInvoiceStatus(tx, r.invoiceId);
  return spent;
}

/** A checkout that didn't complete: the held value simply becomes available again. No credit is created. */
export async function releaseForBooking(db: Executor, bookingId: string) {
  await db
    .update(walletReservations)
    .set({ status: "released", settledAt: new Date() })
    .where(and(eq(walletReservations.bookingId, bookingId), eq(walletReservations.status, "held")));
}

/** Release holds whose checkout time has ended (run with the hold expiry job). */
export async function releaseExpiredReservations(db: Executor, now = new Date()) {
  const rows = await db
    .update(walletReservations)
    .set({ status: "released", settledAt: now })
    .where(and(eq(walletReservations.status, "held"), lt(walletReservations.expiresAt, now)))
    .returning({ id: walletReservations.id });
  return rows.length;
}

/**
 * Pay what an invoice owes from the family's balances (staff, or automatically when an invoice is created):
 * eligible items only, never more than is owed or held. Idempotent per `idempotencyKey`.
 */
export async function payInvoiceFromWallet(db: Executor, actor: Actor, input: { invoiceId: string; idempotencyKey: string; maxCents?: number } & BalanceChoice) {
  return (db as DB).transaction(async (tx) => {
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId));
    if (!inv || inv.status === "void") throw new OpsError("invalid", "Invoice not found.");
    if (inv.membershipId) return 0; // Club Yalla dues are never paid from a balance.
    await lockFamily(tx, inv.familyId);
    const keyBase = `pay:${input.idempotencyKey}`;
    const done = await tx.select().from(payments).where(inArray(payments.idempotencyKey, [`wallet:${keyBase}`, `play-pass:${keyBase}`]));
    if (done.length) return done.reduce((s, p) => s + p.amountCents, 0);
    const { invoiceTotals } = await import("@/lib/ops/billing");
    const t = (await invoiceTotals(tx, [inv.id])).get(inv.id)!;
    const due = Math.min(t.balance, input.maxCents ?? t.balance);
    if (due <= 0) return 0;
    const held = await heldByAccount(tx, inv.familyId);
    const p = await plan(tx, inv.familyId, await fundableUnits(tx, inv.id), { cap: due, wallet: input.wallet !== false, playPass: input.playPass !== false, skip: { wallet: held.wallet, pass: held.pass } });
    const spent = await post(tx, actor, { familyId: inv.familyId, invoiceId: inv.id, bookingId: inv.bookingId, pieces: p.pieces, keyBase, note: inv.description ? `${inv.description} (${inv.number})` : inv.number });
    if (spent) await refreshInvoiceStatus(tx, inv.id);
    return spent;
  });
}

/**
 * Balances first, automatically, for eligible items on a new invoice (Club Yalla dues excluded). Skipped while a
 * card checkout for the invoice is open, so nothing is collected twice. Idempotent per invoice total.
 */
export async function autoApplyWallet(db: Executor, actor: Actor, invoiceId: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv || inv.status === "void" || inv.membershipId) return 0;
  const { invoiceTotals } = await import("@/lib/ops/billing");
  const t = (await invoiceTotals(db, [inv.id])).get(inv.id)!;
  if (t.balance <= 0) return 0;
  const [pendingCard] = await db.select({ id: payments.id }).from(payments).where(and(eq(payments.invoiceId, inv.id), eq(payments.status, "pending")));
  if (pendingCard) return 0;
  const w = await walletSummary(db, inv.familyId);
  if (w.availableCents <= 0) return 0;
  return payInvoiceFromWallet(db, actor, { invoiceId: inv.id, idempotencyKey: `auto:${inv.id}:${t.total}` });
}

/* ── Returning balance payments (cancellations and refunds) ── */

/** How much of each debit on a balance payment has already been returned, per debit entry. */
async function debitsWithReturns(tx: Executor, paymentId: string) {
  const debits = await tx.select().from(walletEntries).where(and(eq(walletEntries.paymentId, paymentId), eq(walletEntries.kind, "booking_debit"))).orderBy(asc(walletEntries.createdAt), asc(walletEntries.idempotencyKey));
  // Wallet debits come back as booking_refund entries on the same grant; Circle debits come back as new
  // Wallet grants linked to the payment and grant they came from.
  const walletBack = await tx
    .select({ allocationId: walletEntries.allocationId, item: walletEntries.bookingItemId, n: sql<number>`sum(${walletEntries.amountCents})::int` })
    .from(walletEntries)
    .where(and(eq(walletEntries.paymentId, paymentId), eq(walletEntries.kind, "booking_refund")))
    .groupBy(walletEntries.allocationId, walletEntries.bookingItemId);
  const passBack = await tx
    .select({ allocationId: walletAllocations.originAllocationId, item: walletAllocations.originBookingItemId, n: sql<number>`sum(${walletAllocations.amountCents})::int` })
    .from(walletAllocations)
    .where(and(eq(walletAllocations.originPaymentId, paymentId), eq(walletAllocations.source, "play_pass_return")))
    .groupBy(walletAllocations.originAllocationId, walletAllocations.originBookingItemId);
  const back = new Map<string, number>();
  for (const r of [...walletBack, ...passBack]) back.set(`${r.allocationId}|${r.item ?? ""}`, (back.get(`${r.allocationId}|${r.item ?? ""}`) ?? 0) + r.n);
  return debits.map((d) => {
    const k = `${d.allocationId}|${d.bookingItemId ?? ""}`;
    const already = Math.min(-d.amountCents, back.get(k) ?? 0);
    back.set(k, (back.get(k) ?? 0) - already);
    return { d, left: -d.amountCents - already };
  });
}

/** What can still be returned of a balance payment, optionally only for some booking items. */
export async function returnableBalance(tx: Executor, paymentId: string, bookingItemIds?: string[]) {
  return (await debitsWithReturns(tx, paymentId)).filter((x) => !bookingItemIds || (x.d.bookingItemId && bookingItemIds.includes(x.d.bookingItemId))).reduce((s, x) => s + x.left, 0);
}

/**
 * Return value paid from a balance (a cancelled booking, or a refund of a balance payment). Traces each cent to the
 * grant that paid it, newest first:
 * - from a Yalla Wallet grant: back to that grant (paid stays paid; promotional keeps its conditions). If that
 *   promotional grant has since lapsed, a new promotional grant with a fresh 24 months is created instead.
 * - from a Circle membership grant: a new Yalla Wallet credit (`play_pass_return`, paid, never expires) linked to the payment
 *   and grant. Circle history keeps the original spend; no spendable Circle balance is restored.
 * Idempotent on `key`. Never returns more than was spent.
 */
export async function restoreWalletPayment(tx: Executor, input: { paymentId: string; amountCents: number; key: string; note: string; createdBy: string; bookingItemIds?: string[] }) {
  const [p] = await tx.select().from(payments).where(eq(payments.id, input.paymentId));
  if (!p || (p.method !== "wallet" && p.method !== "play_pass")) throw new OpsError("invalid", "That isn’t a Circle membership or Yalla Wallet payment.");
  await lockFamily(tx, p.familyId);
  const rows = (await debitsWithReturns(tx, p.id)).filter((x) => !input.bookingItemIds || (x.d.bookingItemId && input.bookingItemIds.includes(x.d.bookingItemId)));
  const can = rows.reduce((s, x) => s + x.left, 0);
  if (input.amountCents <= 0 || input.amountCents > can) throw new OpsError("invalid", `Up to ${usd(can)} of this payment can be returned.`);
  const today = todayLA();
  let left = input.amountCents;
  let i = 0;
  const out = { toWallet: 0, fromPlayPass: 0, fromWallet: 0 };
  for (const { d, left: room } of [...rows].reverse()) {
    if (left <= 0) break;
    const give = Math.min(room, left);
    if (give <= 0) continue;
    const key = `${input.key}:${i++}`;
    const [g] = await tx.select().from(walletAllocations).where(eq(walletAllocations.id, d.allocationId!));
    if (g.account === "play_pass") {
      // Complimentary Circle credit comes back complimentary, with its own last day: a cancellation never turns
      // Yalla's bonus into paid, never-expiring value. Purchased Circle value comes back as paid Wallet credit.
      const complimentary = !g.paidOrigin;
      const credit = await allocate(tx, {
        familyId: p.familyId,
        account: "wallet",
        source: "play_pass_return",
        amountCents: give,
        sourceRef: key,
        createdBy: input.createdBy,
        note: input.note,
        paidOrigin: !complimentary,
        bonusExpiresOn: complimentary ? g.expiresOn : null,
        origin: { paymentId: p.id, allocationId: g.id, bookingId: d.bookingId, bookingItemId: d.bookingItemId, invoiceId: p.invoiceId },
      });
      if (!credit) return out; // already returned under this key
      // The Circle membership history keeps its spend and shows where the value went (no change to the balance).
      await tx.insert(walletEntries).values({ familyId: p.familyId, allocationId: g.id, account: "play_pass", kind: "returned_to_wallet", amountCents: 0, bookingId: d.bookingId, bookingItemId: d.bookingItemId, invoiceId: p.invoiceId, paymentId: p.id, note: `${usd(give)} returned to the Yalla Wallet as credit (${input.note})`, createdBy: input.createdBy, idempotencyKey: `${key}:note` }).onConflictDoNothing({ target: walletEntries.idempotencyKey });
      out.fromPlayPass += give;
    } else if (g.expiryPolicy === PROMO_POLICY && g.expiresOn && g.expiresOn < today) {
      const credit = await allocate(tx, {
        familyId: p.familyId,
        account: "wallet",
        source: "promotional",
        amountCents: give,
        sourceRef: key,
        createdBy: input.createdBy,
        note: input.note,
        promo: { basis: g.promoBasis ?? "Restored promotional credit", approvedBy: g.promoApprovedBy ?? input.createdBy, disclosedAt: new Date(), expiresOn: creditExpiry(today) },
        origin: { paymentId: p.id, allocationId: g.id, bookingId: d.bookingId, bookingItemId: d.bookingItemId, invoiceId: p.invoiceId },
        restrictedProgramIds: g.restrictedProgramIds,
      });
      if (!credit) return out;
      // Count it against the original debit, so it can't be returned twice.
      await tx.insert(walletEntries).values({ familyId: p.familyId, allocationId: g.id, account: "wallet", kind: "booking_refund", amountCents: give, bookingId: d.bookingId, bookingItemId: d.bookingItemId, invoiceId: p.invoiceId, paymentId: p.id, note: `Moved to a new promotional grant (${input.note})`, createdBy: input.createdBy, idempotencyKey: `${key}:returned` });
      await tx.insert(walletEntries).values({ familyId: p.familyId, allocationId: g.id, account: "wallet", kind: "expiration", amountCents: -give, note: "Lapsed promotional grant: returned value moved to a new grant", createdBy: input.createdBy, idempotencyKey: `${key}:lapsed` });
      out.fromWallet += give;
    } else {
      const [row] = await tx
        .insert(walletEntries)
        .values({ familyId: p.familyId, allocationId: g.id, account: "wallet", kind: "booking_refund", amountCents: give, bookingId: d.bookingId, bookingItemId: d.bookingItemId, invoiceId: p.invoiceId, paymentId: p.id, note: input.note, createdBy: input.createdBy, idempotencyKey: key })
        .onConflictDoNothing({ target: walletEntries.idempotencyKey })
        .returning();
      if (!row) return out;
      out.fromWallet += give;
    }
    left -= give;
  }
  out.toWallet = out.fromPlayPass + out.fromWallet;
  return out;
}

/* ── Staff corrections, cash redemption and expiry ── */

/**
 * A documented correction by an administrator, to one account. Positive adds value (Circle: a paid-value
 * correction only; Wallet: a classified credit), negative removes available value from that account only.
 */
export async function adjustWallet(db: DB, actor: Actor, input: { familyId: string; amountCents: number; note: string; idempotencyKey: string; account?: Account; source?: WalletSource }) {
  const account: Account = input.account ?? "wallet";
  if (!input.note.trim()) throw new OpsError("invalid", "Say why the balance is being adjusted.");
  if (!Number.isInteger(input.amountCents) || input.amountCents === 0) throw new OpsError("invalid", "Enter an amount other than zero.");
  return db.transaction(async (tx) => {
    await lockFamily(tx, input.familyId);
    const [done] = await tx.select().from(walletEntries).where(sql`${walletEntries.idempotencyKey} like ${`adjust:${input.idempotencyKey}%`}`);
    const [doneAlloc] = await tx.select().from(walletAllocations).where(eq(walletAllocations.sourceRef, `adjust:${input.idempotencyKey}`));
    if (done || doneAlloc) return;
    if (input.amountCents > 0) {
      const source = account === "play_pass" ? "paid_correction" : (input.source ?? "paid_correction");
      if (source === "promotional") throw new OpsError("invalid", "Promotional credit is issued from Give Yalla Wallet credit, with its approval and disclosure.");
      const added = await allocate(tx, { familyId: input.familyId, account, source, amountCents: input.amountCents, sourceRef: `adjust:${input.idempotencyKey}`, createdBy: actor.name, note: input.note, kind: "adjustment" });
      if (!added) return;
      if (account === "wallet") await recordWalletCredit(tx, { familyId: input.familyId, transactionKey: `adjust:${input.idempotencyKey}`, amountCents: input.amountCents, reason: input.note });
    } else {
      const grants = await openGrants(tx, input.familyId, account);
      const held = await heldByAccount(tx, input.familyId);
      const available = Math.max(0, grants.reduce((s, g) => s + g.left, 0) - (account === "wallet" ? held.wallet : held.pass));
      if (-input.amountCents > available) throw new OpsError("invalid", `Only ${usd(available)} of ${ACCOUNT_LABEL[account]} is available to remove.`);
      let left = -input.amountCents;
      let i = 0;
      for (const g of [...grants].reverse()) {
        if (left <= 0) break;
        const take = Math.min(g.left, left);
        await tx.insert(walletEntries).values({ familyId: input.familyId, allocationId: g.id, account, kind: "adjustment", amountCents: -take, note: input.note, createdBy: actor.name, idempotencyKey: `adjust:${input.idempotencyKey}:${i++}` });
        left -= take;
      }
    }
    await audit(tx, actor, { action: account === "wallet" ? "wallet.adjusted" : "playpass.adjusted", entityType: "family", entityId: input.familyId, summary: `${ACCOUNT_LABEL[account]} adjusted by ${usd(input.amountCents)}: ${input.note}` });
  });
}

/** Covered value a family could take as cash: Circle purchased value plus paid Wallet value (not promotional). */
export async function cashRedeemable(db: Executor, familyId: string) {
  const w = await walletSummary(db, familyId);
  return w.passCents + w.walletPaidCents;
}

/**
 * Pay out a covered balance under $15 in cash, as California requires for covered balances (Civ. Code
 * § 1749.5(b)(2)). Records the payout against the paid grants; promotional credit isn't cash value and stays.
 */
export async function redeemForCash(db: DB, actor: Actor, input: { familyId: string; method: string; idempotencyKey: string; note?: string }) {
  return db.transaction(async (tx) => {
    await lockFamily(tx, input.familyId);
    const [done] = await tx.select().from(walletEntries).where(sql`${walletEntries.idempotencyKey} like ${`cash:${input.idempotencyKey}%`}`);
    if (done) return 0;
    const covered = await cashRedeemable(tx, input.familyId);
    if (covered <= 0) throw new OpsError("invalid", "There’s no paid balance to redeem.");
    if (covered >= CASH_REDEMPTION_LIMIT_CENTS) throw new OpsError("invalid", `Cash redemption applies to balances under ${usd(CASH_REDEMPTION_LIMIT_CENTS)}. This family has ${usd(covered)}.`);
    let i = 0;
    for (const account of ["play_pass", "wallet"] as Account[]) {
      for (const g of await openGrants(tx, input.familyId, account)) {
        if (account === "wallet" && g.expiryPolicy === PROMO_POLICY) continue;
        await tx.insert(walletEntries).values({ familyId: input.familyId, allocationId: g.id, account, kind: "cash_redemption", amountCents: -g.left, note: `Redeemed for cash (${input.method})${input.note ? `: ${input.note}` : ""}`, createdBy: actor.name, idempotencyKey: `cash:${input.idempotencyKey}:${i++}` });
      }
    }
    await audit(tx, actor, { action: "wallet.cash_redemption", entityType: "family", entityId: input.familyId, summary: `${usd(covered)} balance redeemed for cash (${input.method})` });
    return covered;
  });
}

/**
 * Record lapsed credit (daily job): `promo_inactivity_24m` Wallet grants and month-end complimentary Circle credit
 * past their last day. Paid, returned, compensation and unknown-origin value is never touched.
 */
export async function expireCredits(db: DB, today = todayLA()) {
  const due = await db
    .select({ a: walletAllocations, left: LEFT })
    .from(walletAllocations)
    .where(
      and(
        sql`((${walletAllocations.account} = 'wallet' and ${walletAllocations.expiryPolicy} = ${PROMO_POLICY}) or ${walletAllocations.expiryPolicy} = ${CIRCLE_BONUS_POLICY})`,
        eq(walletAllocations.paidOrigin, false),
        isNotNull(walletAllocations.expiresOn),
        lt(walletAllocations.expiresOn, today),
      ),
    );
  let n = 0;
  for (const { a } of due) {
    await db.transaction(async (tx) => {
      await lockFamily(tx, a.familyId);
      const [{ left }] = await tx.select({ left: sql<number>`coalesce(sum(${walletEntries.amountCents}), 0)::int` }).from(walletEntries).where(eq(walletEntries.allocationId, a.id));
      if (left <= 0) return;
      const inserted = await tx
        .insert(walletEntries)
        .values({
          familyId: a.familyId,
          allocationId: a.id,
          account: a.account,
          kind: "expiration",
          amountCents: -left,
          note: a.expiryPolicy === CIRCLE_BONUS_POLICY ? `Unused complimentary Circle credit expired after ${a.expiresOn}` : `Promotional credit expired after ${a.expiresOn}`,
          createdBy: "system",
          idempotencyKey: `expire:${a.id}:${a.expiresOn}`,
        })
        .onConflictDoNothing({ target: walletEntries.idempotencyKey })
        .returning();
      if (inserted.length) n++;
    });
  }
  return n;
}

/* ── Reading ── */

/** Recent ledger activity for a family, newest first (both accounts, each entry labelled by account). */
export async function walletActivity(db: Executor, familyId: string, limit = 50) {
  return db
    .select()
    .from(walletEntries)
    .where(eq(walletEntries.familyId, familyId))
    .orderBy(desc(walletEntries.createdAt))
    .limit(limit);
}

/** Each grant with what's been used and what's left. */
export async function allocationsWithUse(db: Executor, familyId: string) {
  const rows = await db.select({ a: walletAllocations, left: LEFT }).from(walletAllocations).where(eq(walletAllocations.familyId, familyId)).orderBy(desc(walletAllocations.periodStart), desc(walletAllocations.createdAt));
  return rows.map((r) => ({ ...r.a, leftCents: r.left, usedCents: r.a.amountCents - r.left }));
}

/**
 * How much of each balance payment came from each account, per invoice and per payment, from the ledger
 * (so a legacy payment that drew from both is shown as two amounts).
 */
export async function balanceSources(db: Executor, invoiceIds: string[]) {
  const out = { byInvoice: new Map<string, { wallet: number; playPass: number }>(), byPayment: new Map<string, { wallet: number; playPass: number }>() };
  if (!invoiceIds.length) return out;
  const pays = await db
    .select()
    .from(payments)
    .where(and(inArray(payments.invoiceId, invoiceIds), eq(payments.status, "succeeded"), inArray(payments.method, ["wallet", "play_pass"])));
  if (!pays.length) return out;
  const debits = await db
    .select({ paymentId: walletEntries.paymentId, account: walletEntries.account, n: sql<number>`-sum(${walletEntries.amountCents})::int` })
    .from(walletEntries)
    .where(and(inArray(walletEntries.paymentId, pays.map((p) => p.id)), eq(walletEntries.kind, "booking_debit")))
    .groupBy(walletEntries.paymentId, walletEntries.account);
  for (const p of pays) {
    const rows = debits.filter((d) => d.paymentId === p.id);
    let wallet = rows.filter((r) => r.account === "wallet").reduce((s, r) => s + r.n, 0);
    let playPass = rows.filter((r) => r.account === "play_pass").reduce((s, r) => s + r.n, 0);
    // No ledger detail: fall back to the payment's own method (it records the account it posted to).
    if (!rows.length) p.method === "play_pass" ? (playPass = p.amountCents) : (wallet = p.amountCents);
    out.byPayment.set(p.id, { wallet, playPass });
    const t = out.byInvoice.get(p.invoiceId) ?? { wallet: 0, playPass: 0 };
    t.wallet += wallet;
    t.playPass += playPass;
    out.byInvoice.set(p.invoiceId, t);
  }
  return out;
}

/** Families with promotional credit whose deadline is within `days` (for reminders). */
export async function promoDeadlines(db: Executor, today = todayLA(), days = 60) {
  const rows = await db
    .select({ a: walletAllocations, left: LEFT })
    .from(walletAllocations)
    .where(and(eq(walletAllocations.account, "wallet"), eq(walletAllocations.expiryPolicy, PROMO_POLICY), isNotNull(walletAllocations.expiresOn), sql`${walletAllocations.expiresOn} >= ${today}`, sql`${walletAllocations.expiresOn} <= ${addDaysISO(today, days)}`));
  return rows.filter((r) => r.left > 0);
}

