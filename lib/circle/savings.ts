/**
 * Yalla Circle member savings: once a family's Circle balance has been applied, what's left of every booking costs
 * a little less (5% by default, Settings → Policies → Yalla Circle).
 *
 * - Only for families with an active Circle membership (not paused, not awaiting a failed payment).
 * - Only on the part the family pays with a card; never on what balances cover.
 * - On top of other discounts by default (Settings can switch that off).
 * - One discount line per item, so cancellations and refunds treat it like any other discount on the item.
 * - Recalculated while nothing has been paid on the invoice (a retried checkout); fixed once anything is paid.
 */
import { and, eq, inArray, like, or } from "drizzle-orm";
import { audit, type Actor } from "@/lib/audit";
import type { Executor } from "@/lib/db";
import { invoiceLines, invoices, payments } from "@/lib/db/schema";
import { getPolicy } from "@/lib/ops/settings";
import { todayLA } from "@/lib/time";
import { openSubscription } from "@/lib/circle/membership";
import { fundableUnits, heldCoverage, usd, walletSummary } from "@/lib/circle/wallet";
import type { CheckoutWallet } from "./checkout-wallet";

/** Balances and member saving for checkout (sent to the browser). */
export async function checkoutWallet(db: Executor, familyId: string): Promise<CheckoutWallet> {
  const w = await walletSummary(db, familyId);
  const memberPercent = (await activeCircleMember(db, familyId)) ? await memberDiscountPercent(db) : 0;
  return { passCents: w.passCents, creditCents: w.creditCents, memberPercent };
}

export const SAVINGS_PREFIX = "Circle member savings";
const TAX_ON_SAVINGS = `Tax on ${SAVINGS_PREFIX.toLowerCase()}`;

/** Whether a family's Circle membership currently carries member benefits. */
export async function activeCircleMember(db: Executor, familyId: string, today = todayLA()) {
  const sub = await openSubscription(db, familyId);
  if (!sub || sub.status !== "active") return false;
  const paused = !!sub.pauseStartsOn && !!sub.resumeOn && today >= sub.pauseStartsOn && today < sub.resumeOn;
  return !paused;
}

/** The member saving percentage (whole or decimal percent; 0 turns it off). */
export async function memberDiscountPercent(db: Executor) {
  const p = Number(await getPolicy(db, "circle.memberDiscountPercent"));
  return Number.isFinite(p) && p > 0 && p < 100 ? p : 0;
}

/** cents × percent ÷ 100, rounded half up to the cent. */
export const percentOf = (cents: number, percent: number) => Math.floor((cents * percent * 100 + 5000) / 10000);

/** Take the member saving off an invoice nothing has been paid on yet, so it can be worked out afresh. */
export async function resetCircleSavings(db: Executor, invoiceId: string) {
  const paid = await db.select({ id: payments.id }).from(payments).where(and(eq(payments.invoiceId, invoiceId), eq(payments.status, "succeeded")));
  if (paid.length) return;
  await db
    .delete(invoiceLines)
    .where(and(eq(invoiceLines.invoiceId, invoiceId), inArray(invoiceLines.kind, ["discount", "tax"]), or(like(invoiceLines.description, `${SAVINGS_PREFIX}%`), eq(invoiceLines.description, TAX_ON_SAVINGS))));
}

/**
 * Add (or refresh) the member saving on a booking invoice. Call after the family's balances are held or applied.
 * Returns the total saving now on the invoice (positive cents).
 */
export async function applyCircleSavings(db: Executor, actor: Actor, invoiceId: string, opts: { bookingId?: string | null; /** Balance that will pay part of an invoice with no booking hold (space reservations). */ coveredCents?: number } = {}) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv || inv.status === "void" || inv.membershipId) return 0;
  const existing = await db
    .select()
    .from(invoiceLines)
    .where(and(eq(invoiceLines.invoiceId, invoiceId), eq(invoiceLines.kind, "discount"), like(invoiceLines.description, `${SAVINGS_PREFIX}%`)));
  const paid = await db.select({ id: payments.id }).from(payments).where(and(eq(payments.invoiceId, invoiceId), eq(payments.status, "succeeded")));
  const current = -existing.reduce((s, l) => s + l.amountCents, 0);
  // Something has been paid: the saving stays as it was when it was worked out.
  if (existing.length && paid.length) return current;
  if (existing.length) await db.delete(invoiceLines).where(inArray(invoiceLines.id, existing.map((l) => l.id)));
  const taxLines = await db.select().from(invoiceLines).where(and(eq(invoiceLines.invoiceId, invoiceId), eq(invoiceLines.kind, "tax"), eq(invoiceLines.description, TAX_ON_SAVINGS)));
  if (taxLines.length && !paid.length) await db.delete(invoiceLines).where(inArray(invoiceLines.id, taxLines.map((l) => l.id)));

  const percent = await memberDiscountPercent(db);
  if (!percent || !(await activeCircleMember(db, inv.familyId))) return 0;
  const stacks = !!(await getPolicy(db, "circle.memberDiscountStacks"));
  const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId));
  const otherDiscounts = lines.filter((l) => l.kind === "discount");
  if (!stacks && otherDiscounts.some((l) => !l.bookingItemId)) return 0;
  const discounted = new Set(otherDiscounts.map((l) => l.bookingItemId).filter(Boolean) as string[]);
  const covered = opts.bookingId ? await heldCoverage(db, opts.bookingId) : new Map<string, number>();
  const units = await fundableUnits(db, invoiceId);
  // Without a booking hold, the balance that will be applied is taken from the first pieces in order (as it's spent).
  if (opts.coveredCents) {
    let left = opts.coveredCents;
    for (const u of units) {
      if (!u.circleEligible || left <= 0) continue;
      const take = Math.min(left, u.cents);
      covered.set(u.bookingItemId ?? "", (covered.get(u.bookingItemId ?? "") ?? 0) + take);
      left -= take;
    }
  }
  const add: (typeof invoiceLines.$inferInsert)[] = [];
  for (const u of units) {
    if (!u.circleEligible) continue;
    if (!stacks && u.bookingItemId && discounted.has(u.bookingItemId)) continue;
    const rest = u.cents - (covered.get(u.bookingItemId ?? "") ?? 0);
    const off = rest > 0 ? percentOf(rest, percent) : 0;
    if (off <= 0) continue;
    add.push({ invoiceId, kind: "discount", description: `${SAVINGS_PREFIX} (${percent}%)`, quantity: 1, unitCents: -off, amountCents: -off, bookingItemId: u.bookingItemId ?? null, discountType: "circle_saving", createdBy: actor.name });
  }
  if (!add.length) return 0;
  await db.insert(invoiceLines).values(add);
  const total = -add.reduce((s, l) => s + (l.amountCents ?? 0), 0);
  // If the invoice carries tax, the saving reduces it too.
  const taxPercent = Number(await getPolicy(db, "billing.taxPercent"));
  if (taxPercent > 0 && lines.some((l) => l.kind === "tax")) {
    const taxOff = Math.round((total * taxPercent) / 100);
    if (taxOff > 0) await db.insert(invoiceLines).values({ invoiceId, kind: "tax", description: TAX_ON_SAVINGS, quantity: 1, unitCents: -taxOff, amountCents: -taxOff, createdBy: actor.name });
  }
  await audit(db, actor, { action: "circle.member_savings", entityType: "invoice", entityId: invoiceId, summary: `${SAVINGS_PREFIX}: ${usd(total)} (${percent}% of the eligible amount not covered by balances)` });
  return total;
}
