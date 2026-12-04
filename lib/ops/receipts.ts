/**
 * The payment receipt families get by email: what they paid for, every service and extra on its
 * own line, each discount or coupon broken out, and how it was paid.
 */
import { asc, eq } from "drizzle-orm";
import type { Executor } from "@/lib/db";
import { invoiceLines, invoices } from "@/lib/db/schema";
import { fmtDateTime } from "@/lib/time";
import { invoiceTotals, usd, type InvoiceTotals } from "./billing";
import { checkoutLabel } from "./bookings";

const money = (cents: number) => (cents < 0 ? "−" + usd(-cents) : usd(cents));

type Line = typeof invoiceLines.$inferSelect;

/** The itemized table: every charge, each discount broken out, the total, and what's already been paid and how. */
function invoiceTable(lines: Line[], t: InvoiceTotals, opts: { paidCents: number; last: string }) {
  const row = (l: Line) => {
    const qty = l.quantity > 1 ? ` (×${l.quantity})` : "";
    return `${l.description}${qty} | ${money(l.amountCents)}`;
  };
  const charges = lines.filter((l) => l.kind === "charge" || l.kind === "fee");
  const discounts = lines.filter((l) => l.kind === "discount");
  const other = lines.filter((l) => l.kind === "tax" || l.kind === "adjustment");
  const out: string[] = charges.map((l) => `$$ ${row(l)}`);
  if (discounts.length || other.length) out.push(`$$= Subtotal | ${money(charges.reduce((s, l) => s + l.amountCents, 0))}`);
  for (const l of discounts) out.push(`$$- ${row(l)}`);
  for (const l of other) out.push(`$$ ${row(l)}`);
  out.push(`$$= Total | ${money(t.total)}`);
  // Labelled by the account each balance payment actually drew from (the ledger), never by membership.
  if (t.walletApplied) out.push(`$$- Paid from Yalla Wallet | ${money(-t.walletApplied)}`);
  if (t.playPassApplied) out.push(`$$- Paid from Circle balance | ${money(-t.playPassApplied)}`);
  if (t.creditApplied - t.walletApplied - t.playPassApplied > 0) out.push(`$$- Paid from account credit | ${money(-(t.creditApplied - t.walletApplied - t.playPassApplied))}`);
  if (opts.paidCents) out.push(`$$- Paid by card | ${money(-opts.paidCents)}`);
  if (t.paid - opts.paidCents > 0) out.push(`$$- Paid earlier | ${money(-(t.paid - opts.paidCents))}`);
  if (t.refunded) out.push(`$$ Refunded | ${money(t.refunded)}`);
  out.push(`$$= ${opts.last} | ${money(Math.max(t.balance, 0))}`);
  return out.join("\n");
}

async function load(db: Executor, invoiceId: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId)).orderBy(asc(invoiceLines.createdAt));
  const t = (await invoiceTotals(db, [invoiceId])).get(invoiceId)!;
  // What the family is paying for, in words they recognize ("Camp Yalla · Wed, Nov 25").
  const service = inv.bookingId ? (await checkoutLabel(db, inv.bookingId)).name : (inv.description ?? "your Yalla booking");
  return { inv, lines, t, service };
}

export async function receiptVars(db: Executor, invoiceId: string, opts: { paidCents: number; paidAt?: Date; baseUrl: string }) {
  const { inv, lines, t, service } = await load(db, invoiceId);
  const receipt = invoiceTable(lines, t, { paidCents: opts.paidCents, last: "Remaining balance" });
  return {
    service,
    invoice_number: inv.number,
    amount: usd(opts.paidCents),
    paid_at: fmtDateTime(opts.paidAt ?? new Date()),
    receipt,
    // Kept for templates edited in Admin before receipts were itemized.
    line_items: lines.map((l) => `• ${l.description}: ${money(l.amountCents)}`).join("\n"),
    balance: usd(Math.max(t.balance, 0)),
    book_link: `${opts.baseUrl}/book`,
  };
}

/**
 * A payment request: the same itemized table, ending with what's left to pay. Anything already taken
 * from their Yalla Wallet or Circle is said in plain words first, so the family sees at a glance
 * that it has come off before they press pay.
 */
export async function paymentRequestVars(db: Executor, invoiceId: string) {
  const { lines, t, service } = await load(db, invoiceId);
  const applied = [
    t.walletApplied ? `${usd(t.walletApplied)} from your Yalla Wallet` : "",
    t.playPassApplied ? `${usd(t.playPassApplied)} from your Circle balance` : "",
    t.creditApplied - t.walletApplied - t.playPassApplied > 0 ? `${usd(t.creditApplied - t.walletApplied - t.playPassApplied)} of account credit` : "",
  ].filter(Boolean);
  const note = applied.length ? `Good news: ${applied.join(" and ")} has been automatically applied, so you only pay ${usd(Math.max(t.balance, 0))}.\n\n` : "";
  return {
    service,
    payment_summary: note + invoiceTable(lines, t, { paidCents: 0, last: "Left to pay" }),
    balance_note: applied.length ? `${usd(t.total)} total · ${applied.join(" · ")} already applied` : "",
  };
}
