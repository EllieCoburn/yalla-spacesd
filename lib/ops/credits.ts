/**
 * Returning money when a reservation is cancelled (Policies & Terms → Canceling a reservation).
 *
 * - Family cancels within the credit window: what they paid comes back to their Yalla Wallet as paid credit that
 *   doesn't expire. Yalla Wallet value returns to the grant it came from; Circle balance becomes Yalla Wallet
 *   credit (never spendable Circle balance again); card payments become Yalla Wallet credit.
 * - Yalla cancels: the family chooses Yalla credit plus 5%, or a full refund to the original
 *   payment method (lib/ops/yalla-cancellations.ts).
 */
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { bookingItems, invoices, payments, refunds } from "@/lib/db/schema";
import { addonsFor } from "@/lib/booking/addons";
import { refundPayment } from "./billing";
import { recordWalletCredit } from "@/lib/circle/credit-notice";
import { returnableBalance } from "@/lib/circle/wallet";

/** Payments made from stored value (returned to the Yalla Wallet, never to a card). */
const stored = (method: string) => method === "wallet" || method === "play_pass" || method === "credit";

/** What one booked item cost: its price plus its add-ons. */
export function itemValue(item: Pick<typeof bookingItems.$inferSelect, "priceCents" | "addons">, kind: string, slug: string) {
  return (item.priceCents ?? 0) + addonsFor(kind, slug).filter((a) => item.addons.includes(a.key)).reduce((s, a) => s + a.priceCents, 0);
}

/** How much of each successful payment on a booking can still be returned, wallet payments first. */
async function returnablePayments(db: Executor, opts: { bookingId?: string; invoiceIds?: string[] }) {
  const invs = opts.invoiceIds ?? (await db.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.bookingId, opts.bookingId!), ne(invoices.status, "void")))).map((i) => i.id);
  if (!invs.length) return [];
  const pays = await db
    .select()
    .from(payments)
    .where(and(inArray(payments.invoiceId, invs), eq(payments.status, "succeeded")))
    .orderBy(asc(payments.succeededAt));
  const out: { p: typeof payments.$inferSelect; left: number }[] = [];
  for (const p of pays) {
    const [{ back }] = await db
      .select({ back: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::int` })
      .from(refunds)
      .where(and(eq(refunds.paymentId, p.id), inArray(refunds.status, ["succeeded", "pending"])));
    if (p.amountCents - back > 0) out.push({ p, left: p.amountCents - back });
  }
  // Wallet and credit payments go back first; then card and offline payments.
  return out.sort((a, b) => Number(!stored(a.p.method)) - Number(!stored(b.p.method)));
}

/** The total still returnable on a booking (or set of invoices). */
export async function returnableCents(db: Executor, opts: { bookingId?: string; invoiceIds?: string[] }) {
  return (await returnablePayments(db, opts)).reduce((s, r) => s + r.left, 0);
}

/**
 * Return up to `amountCents` of what was paid on a booking (or set of invoices).
 * `to: "wallet"` sends card payments to the Yalla Wallet as credit; `to: "original"` refunds them to
 * the card. Circle and credit funds always go back to the wallet. Idempotent per `key`.
 */
export async function returnPaid(
  db: DB,
  actor: Actor,
  input: {
    bookingId?: string;
    invoiceIds?: string[];
    amountCents: number;
    key: string;
    reason: string;
    to: "wallet" | "original";
    /** The reason in the family's "added to your Yalla Wallet" email (defaults to `reason`). */
    familyReason?: string | null;
    /** False when the caller sends one combined wallet email itself. */
    walletEmail?: boolean;
    /**
     * The booking items being cancelled. Balance-funded value is then returned exactly as those items were paid
     * (grant by grant); only the rest comes from other payments.
     */
    bookingItemIds?: string[];
    /**
     * Whether each return also lowers what the invoice says is owed (default). False when the caller has already
     * re-priced the invoice itself (the cancellation engine), so it isn't lowered twice.
     */
    reduceAmountOwed?: boolean;
  },
) {
  let want = input.amountCents;
  let familyId: string | null = null;
  let toWallet = 0;
  let toCard = 0;
  const pays = await returnablePayments(db, input);
  const give = async (p: (typeof pays)[number]["p"], amount: number, step: string, items?: string[]) => {
    const isStored = stored(p.method);
    familyId ??= p.familyId;
    await refundPayment(db, actor, {
      paymentId: p.id,
      amountCents: amount,
      reason: input.reason,
      reduceAmountOwed: input.reduceAmountOwed !== false,
      idempotencyKey: `${input.key}:${p.id}${step}`,
      toWallet: !isStored && input.to === "wallet",
      creditSource: "booking_return",
      bookingItemIds: items,
      adjustmentItemId: input.bookingItemIds?.length === 1 ? input.bookingItemIds[0] : null,
      // One email for the whole return (below), however many payments it came from.
      walletEmail: false,
    });
    if (isStored || input.to === "wallet") toWallet += amount;
    else toCard += amount;
    want -= amount;
  };
  const used = new Map<string, number>();
  // 1. What paid for the cancelled items from a balance, traced to those items.
  if (input.bookingItemIds?.length) {
    for (const { p, left } of pays) {
      if (want <= 0) break;
      if (p.method !== "wallet" && p.method !== "play_pass") continue;
      const traced = Math.min(left, await returnableBalance(db, p.id, input.bookingItemIds));
      const amount = Math.min(want, traced);
      if (amount <= 0) continue;
      await give(p, amount, ":items", input.bookingItemIds);
      used.set(p.id, amount);
    }
  }
  // 2. The rest, card and other payments first when items were named (their balance part is already back).
  const rest = input.bookingItemIds?.length ? [...pays].sort((a, b) => Number(a.p.method === "wallet" || a.p.method === "play_pass") - Number(b.p.method === "wallet" || b.p.method === "play_pass")) : pays;
  for (const { p, left } of rest) {
    if (want <= 0) break;
    const room = left - (used.get(p.id) ?? 0);
    const amount = Math.min(want, room);
    if (amount <= 0) continue;
    await give(p, amount, "");
  }
  if (toWallet > 0 && familyId && input.walletEmail !== false)
    await recordWalletCredit(db, { familyId, transactionKey: `return:${input.key}`, amountCents: toWallet, reason: input.familyReason?.trim() || input.reason });
  return { toWallet, toCard, total: toWallet + toCard };
}
