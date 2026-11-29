/**
 * Read-only reconciliation of the stored-value ledger, for staff (Admin → Play Passes → Reconciliation):
 * Play Pass memberships, balances per account and source, promotional deadlines, integrity checks, and the
 * record of every correction made by migration 0088. Nothing here changes any balance.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import type { Executor } from "@/lib/db";
import { invoices, ledgerCorrections, payments, playPassSubscriptions, walletAllocations, walletEntries } from "@/lib/db/schema";

const LEFT = sql<number>`coalesce((select sum(e.amount_cents) from wallet_entries e where e.allocation_id = "wallet_allocations"."id"), 0)::int`;

export async function reconciliation(db: Executor) {
  const subs = await db.select({ status: playPassSubscriptions.status, n: sql<number>`count(*)::int` }).from(playPassSubscriptions).groupBy(playPassSubscriptions.status);
  const grants = await db.select({ a: walletAllocations, left: LEFT }).from(walletAllocations);
  const bySource = new Map<string, { account: string; source: string; grants: number; issued: number; left: number; promo: boolean }>();
  for (const { a, left } of grants) {
    const k = `${a.account}|${a.source}|${a.expiryPolicy}`;
    const r = bySource.get(k) ?? { account: a.account, source: a.source, grants: 0, issued: 0, left: 0, promo: a.expiryPolicy !== "none" };
    r.grants++;
    r.issued += a.amountCents;
    r.left += left;
    bySource.set(k, r);
  }
  const familiesWithPass = new Set(grants.filter((g) => g.a.account === "play_pass" && g.left > 0).map((g) => g.a.familyId)).size;
  const familiesWithWallet = new Set(grants.filter((g) => g.a.account === "wallet" && g.left > 0).map((g) => g.a.familyId)).size;
  // Integrity: no grant below zero or above what it was issued for; entries always carry their grant's account.
  const overdrawn = grants.filter((g) => g.left < 0).map((g) => ({ id: g.a.id, familyId: g.a.familyId, left: g.left }));
  const overfull = grants.filter((g) => g.left > g.a.amountCents).map((g) => ({ id: g.a.id, familyId: g.a.familyId, left: g.left, amount: g.a.amountCents }));
  const [mismatch] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(walletEntries)
    .innerJoin(walletAllocations, eq(walletAllocations.id, walletEntries.allocationId))
    .where(sql`${walletEntries.account} is distinct from ${walletAllocations.account}`);
  const expiringNonPromo = grants.filter((g) => g.a.expiresOn && g.a.expiryPolicy === "none").length;
  const promo = grants.filter((g) => g.a.expiryPolicy !== "none" && g.left > 0).map((g) => ({ id: g.a.id, familyId: g.a.familyId, left: g.left, expiresOn: g.a.expiresOn, basis: g.a.promoBasis, approvedBy: g.a.promoApprovedBy }));
  const [expired] = await db.select({ n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(-sum(${walletEntries.amountCents}), 0)::int` }).from(walletEntries).where(eq(walletEntries.kind, "expiration"));
  const [reversed] = await db.select({ n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${walletEntries.amountCents}), 0)::int` }).from(walletEntries).where(eq(walletEntries.kind, "expiration_reversal"));
  const corrections = await db.select().from(ledgerCorrections).orderBy(desc(ledgerCorrections.createdAt)).limit(200);
  // Balance payments by account (method), and legacy "wallet" payments that drew on both accounts.
  const payRows = await db
    .select({ method: payments.method, n: sql<number>`count(*)::int`, cents: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int` })
    .from(payments)
    .where(and(eq(payments.status, "succeeded"), sql`${payments.method} in ('wallet', 'play_pass')`))
    .groupBy(payments.method);
  const mixed = await db
    .select({ paymentId: walletEntries.paymentId })
    .from(walletEntries)
    .where(eq(walletEntries.kind, "booking_debit"))
    .groupBy(walletEntries.paymentId)
    .having(sql`count(distinct ${walletEntries.account}) > 1`);
  return {
    subscriptions: Object.fromEntries(subs.map((s) => [s.status, s.n])) as Record<string, number>,
    familiesWithPass,
    familiesWithWallet,
    bySource: [...bySource.values()].sort((a, b) => a.account.localeCompare(b.account) || b.left - a.left),
    totals: {
      playPass: grants.filter((g) => g.a.account === "play_pass").reduce((s, g) => s + g.left, 0),
      wallet: grants.filter((g) => g.a.account === "wallet").reduce((s, g) => s + g.left, 0),
    },
    integrity: { overdrawn, overfull, entryAccountMismatches: mismatch.n, expiryDateWithoutPolicy: expiringNonPromo },
    promo,
    expirations: { entries: expired.n, cents: expired.cents, reversedEntries: reversed.n, reversedCents: reversed.cents },
    corrections,
    payments: payRows,
    mixedLegacyPayments: mixed.length,
  };
}

/** The ledger evidence for one invoice number: its balance payments and which account each debit came from. */
export async function invoiceEvidence(db: Executor, number: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.number, number));
  if (!inv) return null;
  const pays = await db.select().from(payments).where(eq(payments.invoiceId, inv.id));
  const debits = await db.select().from(walletEntries).where(and(eq(walletEntries.invoiceId, inv.id), eq(walletEntries.kind, "booking_debit")));
  const notes = await db.select().from(ledgerCorrections).where(and(eq(ledgerCorrections.entityType, "invoice"), eq(ledgerCorrections.entityId, inv.id)));
  return { inv, pays, debits, notes };
}
