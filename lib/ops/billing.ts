/**
 * Billing ledger.
 *
 * Amounts are derived, never stored as a single mutable "balance":
 *   total     = Σ invoice lines (charges, fees, tax, minus discounts, ± adjustments)
 *   paid      = Σ succeeded payments (card / offline)
 *   credit    = Σ succeeded credit applications
 *   refunded  = Σ succeeded refunds
 *   balance   = total − paid − credit + refunded
 * Corrections are new adjustment lines or refund rows. Settled history is never rewritten.
 */
import { and, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { autoApplyWallet, issueCredit, restoreWalletPayment } from "@/lib/circle/wallet";
import { recordWalletCredit } from "@/lib/circle/credit-notice";
import { bookingItems, bookings, credits, discounts, guardians, invoiceLines, invoices, payments, refunds, scheduledCharges, sessions } from "@/lib/db/schema";
import { fmtDateTime } from "@/lib/time";
import { notifyFamily } from "@/lib/notify";
import { activeProvider, providerFor } from "@/lib/payments/provider";
import { randomToken } from "@/lib/auth/crypto";
import { CLUB_YALLA_BILLED_HERE } from "./memberships";
import { getPolicy } from "./settings";
import { invoiceStatusPath } from "@/lib/links";

export const usd = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type InvoiceTotals = {
  invoiceId: string;
  charges: number;
  discounts: number;
  tax: number;
  adjustments: number;
  total: number;
  paid: number;
  /** Stored value applied: legacy account credit, Yalla Wallet and Circle (each also shown on its own). */
  creditApplied: number;
  /** "Paid from Yalla Wallet" (method wallet). Legacy mixed payments are split by the ledger: see balanceSources. */
  walletApplied: number;
  /** "Paid from Circle balance" (method play_pass). */
  playPassApplied: number;
  refunded: number;
  /** The part of `refunded` that went back to the Yalla Wallet or Circle balance, not to a card or as cash. */
  returnedToWallet: number;
  balance: number;
};

export async function invoiceTotals(db: Executor, invoiceIds: string[]): Promise<Map<string, InvoiceTotals>> {
  const out = new Map<string, InvoiceTotals>();
  if (!invoiceIds.length) return out;
  for (const id of invoiceIds) out.set(id, { invoiceId: id, charges: 0, discounts: 0, tax: 0, adjustments: 0, total: 0, paid: 0, creditApplied: 0, walletApplied: 0, playPassApplied: 0, refunded: 0, returnedToWallet: 0, balance: 0 });
  const lines = await db
    .select({ invoiceId: invoiceLines.invoiceId, kind: invoiceLines.kind, amount: sql<number>`sum(${invoiceLines.amountCents})::int` })
    .from(invoiceLines)
    .where(inArray(invoiceLines.invoiceId, invoiceIds))
    .groupBy(invoiceLines.invoiceId, invoiceLines.kind);
  for (const l of lines) {
    const t = out.get(l.invoiceId)!;
    if (l.kind === "charge" || l.kind === "fee") t.charges += l.amount;
    else if (l.kind === "discount") t.discounts += l.amount;
    else if (l.kind === "tax") t.tax += l.amount;
    else t.adjustments += l.amount;
  }
  const pays = await db
    .select({ invoiceId: payments.invoiceId, method: payments.method, amount: sql<number>`sum(${payments.amountCents})::int` })
    .from(payments)
    .where(and(inArray(payments.invoiceId, invoiceIds), eq(payments.status, "succeeded")))
    .groupBy(payments.invoiceId, payments.method);
  for (const p of pays) {
    const t = out.get(p.invoiceId)!;
    if (p.method === "credit") t.creditApplied += p.amount;
    else if (p.method === "wallet") {
      t.creditApplied += p.amount;
      t.walletApplied += p.amount;
    } else if (p.method === "play_pass") {
      t.creditApplied += p.amount;
      t.playPassApplied += p.amount;
    } else t.paid += p.amount;
  }
  const refs = await db
    .select({ invoiceId: refunds.invoiceId, wallet: sql<boolean>`${refunds.providerRef} = 'yalla_wallet'`, amount: sql<number>`sum(${refunds.amountCents})::int` })
    .from(refunds)
    .where(and(inArray(refunds.invoiceId, invoiceIds), eq(refunds.status, "succeeded")))
    .groupBy(refunds.invoiceId, sql`${refunds.providerRef} = 'yalla_wallet'`);
  for (const r of refs) {
    out.get(r.invoiceId)!.refunded += r.amount;
    if (r.wallet) out.get(r.invoiceId)!.returnedToWallet += r.amount;
  }
  for (const t of out.values()) {
    t.total = t.charges + t.discounts + t.tax + t.adjustments;
    t.balance = t.total - t.paid - t.creditApplied + t.refunded;
  }
  return out;
}

async function nextInvoiceNumber(db: Executor) {
  const [r] = await db.execute<{ n: number }>(sql`SELECT COUNT(*)::int + 1001 AS n FROM invoices`);
  return `INV-${r.n}-${randomToken(2).toUpperCase().replace(/[^A-Z0-9]/g, "X")}`;
}

/** `discountType` says how a cancellation treats the line (lib/billing/discount-types.ts). */
export type LineInput = { kind: "charge" | "discount" | "fee" | "tax" | "adjustment"; description: string; quantity?: number; unitCents: number; bookingItemId?: string | null; programId?: string | null; discountType?: string | null };

export async function createInvoice(
  db: Executor,
  actor: Actor,
  input: {
    familyId: string;
    bookingId?: string | null;
    membershipId?: string | null;
    description: string;
    dueOn?: string | null;
    periodStart?: string | null;
    periodEnd?: string | null;
    lines: LineInput[];
    /** Yalla Wallet first (default): only false where a checkout sets wallet funds aside itself until it's paid. */
    applyWallet?: boolean;
  },
) {
  const [inv] = await db
    .insert(invoices)
    .values({
      number: await nextInvoiceNumber(db),
      familyId: input.familyId,
      bookingId: input.bookingId ?? null,
      membershipId: input.membershipId ?? null,
      description: input.description,
      dueOn: input.dueOn ?? null,
      periodStart: input.periodStart ?? null,
      periodEnd: input.periodEnd ?? null,
      status: "open",
    })
    .returning();
  const taxPercent = await getPolicy(db, "billing.taxPercent");
  const lines = [...input.lines];
  if (taxPercent > 0) {
    const taxable = lines.filter((l) => l.kind !== "tax").reduce((s, l) => s + (l.quantity ?? 1) * l.unitCents, 0);
    if (taxable > 0) lines.push({ kind: "tax", description: `Tax (${taxPercent}%)`, unitCents: Math.round((taxable * taxPercent) / 100) });
  }
  if (lines.length)
    await db.insert(invoiceLines).values(
      lines.map((l) => ({
        invoiceId: inv.id,
        kind: l.kind,
        description: l.description,
        quantity: l.quantity ?? 1,
        unitCents: l.unitCents,
        amountCents: (l.quantity ?? 1) * l.unitCents,
        bookingItemId: l.bookingItemId ?? null,
        programId: l.programId ?? null,
        discountType: l.discountType ?? null,
        createdBy: actor.name,
      })),
    );
  await audit(db, actor, { action: "billing.invoice_create", entityType: "invoice", entityId: inv.id, summary: `Created invoice ${inv.number}` });
  await refreshInvoiceStatus(db, inv.id);
  // The family's Yalla Wallet pays first; only what's left is ever charged by card.
  if (input.applyWallet !== false) await autoApplyWallet(db, actor, inv.id);
  // A Circle member's booking: what the balance didn't cover costs a little less.
  if (input.applyWallet !== false && input.bookingId) {
    const { applyCircleSavings } = await import("@/lib/circle/savings");
    if (await applyCircleSavings(db, actor, inv.id)) await refreshInvoiceStatus(db, inv.id);
  }
  return inv;
}

/** Recomputes paid/open from the ledger. Void invoices stay void. */
export async function refreshInvoiceStatus(db: Executor, invoiceId: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv || inv.status === "void" || inv.status === "draft" || inv.status === "uncollectible") return inv;
  const t = (await invoiceTotals(db, [invoiceId])).get(invoiceId)!;
  const status = t.total > 0 && t.balance <= 0 ? "paid" : t.total <= 0 && t.paid === 0 ? "paid" : "open";
  if (status !== inv.status) await db.update(invoices).set({ status, updatedAt: new Date() }).where(eq(invoices.id, invoiceId));
  return { ...inv, status };
}

export async function addAdjustment(db: Executor, actor: Actor, invoiceId: string, amountCents: number, description: string) {
  if (!description.trim()) throw new OpsError("invalid", "Describe the adjustment.");
  if (!amountCents) throw new OpsError("invalid", "Enter an amount.");
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv || inv.status === "void") throw new OpsError("invalid", "This invoice can’t be adjusted.");
  await db.insert(invoiceLines).values({ invoiceId, kind: "adjustment", description, unitCents: amountCents, amountCents, createdBy: actor.name });
  await audit(db, actor, { action: "billing.adjustment", entityType: "invoice", entityId: invoiceId, summary: `Adjustment ${usd(amountCents)} on ${inv.number}: ${description}` });
  return refreshInvoiceStatus(db, invoiceId);
}

/** Card checkouts last at most 24 hours (Stripe's limit), so an older "pending" one can no longer be paid. */
export const CHECKOUT_MAX_MS = 24 * 3600_000 - 120_000;
export function isLiveCheckout(p: { status: string; checkoutRef: string | null; createdAt: Date }, now = new Date()) {
  return p.status === "pending" && !!p.checkoutRef && now.getTime() - p.createdAt.getTime() < CHECKOUT_MAX_MS;
}

/**
 * Closes every unfinished card checkout on these invoices, so a link already emailed can't charge for something that
 * changed or no longer exists. A payment that completes anyway is still recorded by the webhook (never lost).
 */
export async function closePendingCheckouts(db: Executor, invoiceIds: string[]) {
  if (!invoiceIds.length) return 0;
  const pending = await db
    .update(payments)
    .set({ status: "cancelled" })
    .where(and(inArray(payments.invoiceId, invoiceIds), eq(payments.status, "pending")))
    .returning({ provider: payments.provider, checkoutRef: payments.checkoutRef });
  for (const p of pending) if (p.checkoutRef) await providerFor(p.provider).expireCheckout?.(p.checkoutRef);
  return pending.length;
}

export async function voidInvoice(db: Executor, actor: Actor, invoiceId: string, reason: string) {
  const t = (await invoiceTotals(db, [invoiceId])).get(invoiceId)!;
  if (t.paid || t.creditApplied) throw new OpsError("has_payments", "This invoice has payments. Refund or adjust instead of voiding.");
  await closePendingCheckouts(db, [invoiceId]);
  const [inv] = await db.update(invoices).set({ status: "void", updatedAt: new Date() }).where(eq(invoices.id, invoiceId)).returning();
  await audit(db, actor, { action: "billing.void", entityType: "invoice", entityId: invoiceId, summary: `Voided ${inv.number}: ${reason}` });
}

export async function recordOfflinePayment(
  db: Executor,
  actor: Actor,
  input: { invoiceId: string; amountCents: number; method: "offline_cash" | "offline_check" | "offline_other"; note: string; idempotencyKey: string },
) {
  if (input.amountCents <= 0) throw new OpsError("invalid", "Enter a positive amount.");
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, input.invoiceId));
  if (!inv || inv.status === "void") throw new OpsError("invalid", "Invoice not found or void.");
  const inserted = await db
    .insert(payments)
    .values({
      invoiceId: inv.id,
      familyId: inv.familyId,
      amountCents: input.amountCents,
      method: input.method,
      status: "succeeded",
      provider: "offline",
      providerRef: input.note.slice(0, 200),
      idempotencyKey: input.idempotencyKey,
      recordedBy: actor.name,
      succeededAt: new Date(),
    })
    .onConflictDoNothing({ target: payments.idempotencyKey })
    .returning();
  if (!inserted.length) return null; // duplicate submit
  await audit(db, actor, { action: "billing.offline_payment", entityType: "invoice", entityId: inv.id, summary: `Recorded ${usd(input.amountCents)} ${input.method.replace("offline_", "")} payment on ${inv.number}` });
  await refreshInvoiceStatus(db, inv.id);
  return inserted[0];
}

export async function creditBalance(db: Executor, familyId: string) {
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${credits.amountCents}), 0)::int` }).from(credits).where(eq(credits.familyId, familyId));
  return r.n;
}

export async function grantCredit(db: Executor, actor: Actor, familyId: string, amountCents: number, reason: string) {
  if (amountCents <= 0) throw new OpsError("invalid", "Enter a positive amount.");
  if (!reason.trim()) throw new OpsError("invalid", "Give a reason for the credit.");
  await db.insert(credits).values({ familyId, amountCents, reason, createdBy: actor.name });
  await audit(db, actor, { action: "billing.credit_grant", entityType: "family", entityId: familyId, summary: `Granted ${usd(amountCents)} credit: ${reason}` });
}

export async function applyCredit(db: Executor, actor: Actor, invoiceId: string, amountCents: number, idempotencyKey: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv) throw new OpsError("invalid", "Invoice not found.");
  const available = await creditBalance(db, inv.familyId);
  const t = (await invoiceTotals(db, [invoiceId])).get(invoiceId)!;
  if (amountCents <= 0 || amountCents > available) throw new OpsError("invalid", `The family has ${usd(available)} credit available.`);
  if (amountCents > t.balance) throw new OpsError("invalid", `The invoice balance is ${usd(t.balance)}.`);
  const inserted = await db
    .insert(payments)
    .values({ invoiceId, familyId: inv.familyId, amountCents, method: "credit", status: "succeeded", provider: "credit", idempotencyKey, recordedBy: actor.name, succeededAt: new Date() })
    .onConflictDoNothing({ target: payments.idempotencyKey })
    .returning();
  if (!inserted.length) return;
  await db.insert(credits).values({ familyId: inv.familyId, amountCents: -amountCents, reason: `Applied to ${inv.number}`, invoiceId, createdBy: actor.name });
  await audit(db, actor, { action: "billing.credit_apply", entityType: "invoice", entityId: invoiceId, summary: `Applied ${usd(amountCents)} credit to ${inv.number}` });
  await refreshInvoiceStatus(db, invoiceId);
}

/**
 * Refunds go to the provider first; the refund row records each step so a failure partway
 * through is visible and retryable with the same idempotency key (no double refunds).
 */
export async function refundPayment(
  db: Executor,
  actor: Actor,
  input: {
    paymentId: string;
    amountCents: number;
    reason: string;
    reduceAmountOwed: boolean;
    idempotencyKey: string;
    /** Return a card or offline payment as Yalla Wallet credit (paid value; it doesn't expire) instead of to the card. */
    toWallet?: boolean;
    /** How a card payment returned as credit is classified: a family's own cancellation, or a refund taken as credit. */
    creditSource?: "booking_return" | "refund_credit";
    /** Return only what these booking items were paid with (for a balance payment). */
    bookingItemIds?: string[];
    /** The booking item the "reduce amount owed" adjustment belongs to (one cancelled item). */
    adjustmentItemId?: string | null;
    /** When money goes back to the Yalla Wallet: the reason in the family's email (defaults to `reason`). */
    familyReason?: string | null;
    /** False when the caller sends one combined wallet email itself (e.g. a credit plus a thank-you bonus). */
    walletEmail?: boolean;
  },
) {
  // Money returned to the Yalla Wallet is emailed to the family once per refund transaction.
  const walletNotice = async (transactionKey: string, familyId: string, invoiceId: string) => {
    if (input.walletEmail === false) return;
    // Staff refund notes are internal, so without a family reason the email says what was returned from which invoice.
    let reason = input.familyReason?.trim();
    if (!reason) {
      const [inv] = await db.select({ number: invoices.number, description: invoices.description }).from(invoices).where(eq(invoices.id, invoiceId));
      reason = `We returned ${usd(input.amountCents)} to your Yalla Wallet from ${inv?.description ? `${inv.description} (invoice ${inv.number})` : `invoice ${inv?.number ?? ""}`.trim()}.`;
    }
    await recordWalletCredit(db, { familyId, transactionKey, amountCents: input.amountCents, reason });
  };
  const [p] = await db.select().from(payments).where(eq(payments.id, input.paymentId));
  if (!p || p.status !== "succeeded") throw new OpsError("invalid", "Only successful payments can be refunded.");
  if (!input.reason.trim()) throw new OpsError("invalid", "Give a reason for the refund.");
  const existing = await db.select().from(refunds).where(eq(refunds.idempotencyKey, input.idempotencyKey));
  if (existing[0]?.status === "succeeded") return existing[0];
  const [{ refunded }] = await db
    .select({ refunded: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::int` })
    .from(refunds)
    .where(and(eq(refunds.paymentId, p.id), inArray(refunds.status, ["succeeded", "pending"]), sql`${refunds.idempotencyKey} <> ${input.idempotencyKey}`));
  if (input.amountCents <= 0 || input.amountCents > p.amountCents - refunded)
    throw new OpsError("invalid", `You can refund up to ${usd(p.amountCents - refunded)} of this payment.`);

  let refund = existing[0];
  if (!refund) {
    [refund] = await db
      .insert(refunds)
      .values({ paymentId: p.id, invoiceId: p.invoiceId, amountCents: input.amountCents, status: "pending", reason: input.reason, idempotencyKey: input.idempotencyKey, requestedBy: actor.name })
      .returning();
    await audit(db, actor, { action: "billing.refund_requested", entityType: "invoice", entityId: p.invoiceId, summary: `Requested ${usd(input.amountCents)} refund: ${input.reason}` });
  }

  if (p.method === "wallet" || p.method === "play_pass") {
    // Balance payments always come back as Yalla Wallet credit: Wallet value to the grant it came from, Circle
    // value as new paid Wallet credit (never as spendable Circle balance). Traced grant by grant.
    await restoreWalletPayment(db, { paymentId: p.id, amountCents: input.amountCents, key: `restore:${input.idempotencyKey}`, note: `Returned: ${input.reason}`, createdBy: actor.name, bookingItemIds: input.bookingItemIds });
    [refund] = await db.update(refunds).set({ status: "succeeded", completedAt: new Date(), providerRef: "yalla_wallet" }).where(eq(refunds.id, refund.id)).returning();
    await walletNotice(`restore:${input.idempotencyKey}`, p.familyId, p.invoiceId);
  } else if (p.method === "credit") {
    // Credit applications are reversed back to the family's credit balance.
    await db.insert(credits).values({ familyId: p.familyId, amountCents: input.amountCents, reason: `Reversed credit: ${input.reason}`, invoiceId: p.invoiceId, createdBy: actor.name });
    [refund] = await db.update(refunds).set({ status: "succeeded", completedAt: new Date() }).where(eq(refunds.id, refund.id)).returning();
  } else if (input.toWallet) {
    await issueCredit(db, { familyId: p.familyId, amountCents: input.amountCents, sourceRef: `refund:${refund.id}`, note: input.reason, createdBy: actor.name, source: input.creditSource ?? "refund_credit", origin: { paymentId: p.id, invoiceId: p.invoiceId, refundId: refund.id } });
    [refund] = await db.update(refunds).set({ status: "succeeded", completedAt: new Date(), providerRef: "yalla_wallet" }).where(eq(refunds.id, refund.id)).returning();
    await walletNotice(`refund:${refund.id}`, p.familyId, p.invoiceId);
  } else if (p.provider === "offline") {
    // Offline refunds are recorded as given by staff (cash/check returned).
    [refund] = await db.update(refunds).set({ status: "succeeded", completedAt: new Date(), providerRef: "offline" }).where(eq(refunds.id, refund.id)).returning();
  } else {
    let result: Awaited<ReturnType<ReturnType<typeof providerFor>["refund"]>>;
    try {
      result = await providerFor(p.provider).refund({ providerRef: p.providerRef!, amountCents: input.amountCents, idempotencyKey: input.idempotencyKey, reason: input.reason });
    } catch (e) {
      result = { status: "failed", failureReason: (e as Error).message };
    }
    [refund] = await db
      .update(refunds)
      .set({
        status: result.status,
        providerRef: result.providerRef ?? refund.providerRef,
        failureReason: result.failureReason ?? null,
        completedAt: result.status === "pending" ? null : new Date(),
      })
      .where(eq(refunds.id, refund.id))
      .returning();
  }

  if (refund.status === "failed") {
    await audit(db, actor, { action: "billing.refund_failed", entityType: "invoice", entityId: p.invoiceId, summary: `Refund of ${usd(input.amountCents)} failed: ${refund.failureReason}` });
    throw new OpsError("refund_failed", `The refund didn’t go through: ${refund.failureReason}. Nothing was changed on the invoice. You can retry.`, { refundId: refund.id });
  }
  if (refund.status === "succeeded") {
    if (input.reduceAmountOwed)
      await db.insert(invoiceLines).values({ invoiceId: p.invoiceId, kind: "adjustment", description: `Refund adjustment: ${input.reason}`, unitCents: -input.amountCents, amountCents: -input.amountCents, bookingItemId: input.adjustmentItemId ?? null, createdBy: actor.name });
    await audit(db, actor, { action: "billing.refund", entityType: "invoice", entityId: p.invoiceId, summary: `Refunded ${usd(input.amountCents)}${input.reduceAmountOwed ? " and reduced the amount owed" : ""}: ${input.reason}` });
    await refreshInvoiceStatus(db, p.invoiceId);
  }
  return refund;
}

export async function familyLedger(db: Executor, familyId: string) {
  const invs = await db.select().from(invoices).where(eq(invoices.familyId, familyId)).orderBy(desc(invoices.issuedAt));
  const totals = await invoiceTotals(
    db,
    invs.map((i) => i.id),
  );
  const outstanding = invs.filter((i) => i.status === "open").reduce((s, i) => s + Math.max(totals.get(i.id)!.balance, 0), 0);
  return { invoices: invs.map((i) => ({ ...i, totals: totals.get(i.id)! })), outstanding, credit: await creditBalance(db, familyId) };
}

/** What each family owes and holds in credit, for many families at once (the Families list). */
export async function familyBalances(db: Executor, familyIds: string[]) {
  const out = new Map<string, { outstanding: number; credit: number }>(familyIds.map((id) => [id, { outstanding: 0, credit: 0 }]));
  if (!familyIds.length) return out;
  const [open, creditRows] = await Promise.all([
    db.select({ id: invoices.id, familyId: invoices.familyId }).from(invoices).where(and(inArray(invoices.familyId, familyIds), eq(invoices.status, "open"))),
    db
      .select({ familyId: credits.familyId, n: sql<number>`coalesce(sum(${credits.amountCents}), 0)::int` })
      .from(credits)
      .where(inArray(credits.familyId, familyIds))
      .groupBy(credits.familyId),
  ]);
  const totals = await invoiceTotals(db, open.map((i) => i.id));
  for (const i of open) out.get(i.familyId)!.outstanding += Math.max(totals.get(i.id)!.balance, 0);
  for (const c of creditRows) out.get(c.familyId)!.credit = c.n;
  return out;
}

/* ── Scheduled membership charges → invoices ── */

/**
 * Turns scheduled charges due on or before `through` into open invoices. Each charge row is locked
 * and re-checked, so running this twice (or concurrently) never creates duplicate invoices.
 */
export async function invoiceDueCharges(db: DB, actor: Actor, through: string) {
  const due = await db
    .select({ id: scheduledCharges.id })
    .from(scheduledCharges)
    .where(and(eq(scheduledCharges.status, "scheduled"), lte(scheduledCharges.scheduledFor, through), CLUB_YALLA_BILLED_HERE ? undefined : isNull(scheduledCharges.membershipId)));
  let created = 0;
  for (const { id } of due) {
    const made = await db.transaction(async (tx) => {
      const [c] = await tx.select().from(scheduledCharges).where(eq(scheduledCharges.id, id)).for("update");
      if (!c || c.status !== "scheduled") return false;
      const inv = await createInvoice(tx, actor, {
        familyId: c.familyId,
        membershipId: c.membershipId,
        description: c.description,
        dueOn: c.scheduledFor,
        periodStart: c.scheduledFor,
        lines: [{ kind: "charge", description: c.description, unitCents: c.amountCents }],
      });
      await tx.update(scheduledCharges).set({ status: "invoiced", invoiceId: inv.id }).where(eq(scheduledCharges.id, c.id));
      return true;
    });
    if (made) created++;
  }
  if (created) await audit(db, actor, { action: "billing.invoice_scheduled", entityType: "billing", summary: `Created ${created} invoice(s) from scheduled membership charges due by ${through}` });
  return { created, considered: due.length };
}

export async function skipScheduledCharge(db: Executor, actor: Actor, chargeId: string, reason: string) {
  if (!reason.trim()) throw new OpsError("invalid", "Give a reason for skipping this charge.");
  const [c] = await db
    .update(scheduledCharges)
    .set({ status: "skipped" })
    .where(and(eq(scheduledCharges.id, chargeId), eq(scheduledCharges.status, "scheduled")))
    .returning();
  if (!c) throw new OpsError("invalid", "Only scheduled charges can be skipped.");
  await audit(db, actor, { action: "billing.charge_skipped", entityType: "family", entityId: c.familyId, summary: `Skipped scheduled charge “${c.description}”: ${reason}` });
}

/* ── Payment links for open invoices ── */

type OpenInvoice = typeof invoices.$inferSelect;

/**
 * Gets an open invoice ready to pay by card: their Yalla Wallet pays first, then any Circle member saving.
 * If that covers everything, a booking still on hold is confirmed. Shared by staff payment links and families
 * paying from their portal, so both behave the same.
 */
async function prepareInvoiceForCard(db: DB, actor: Actor, invoiceId: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
  if (!inv || inv.status !== "open") throw new OpsError("invalid", "This invoice isn’t open for payment.");
  const fromWallet = await autoApplyWallet(db, actor, invoiceId);
  if (inv.bookingId) {
    const { applyCircleSavings } = await import("@/lib/circle/savings");
    await applyCircleSavings(db, actor, invoiceId, { bookingId: inv.bookingId });
  }
  const t = (await invoiceTotals(db, [invoiceId])).get(invoiceId)!;
  // A booking that isn't paid yet: its spots are being held until this time.
  const [held] = inv.bookingId
    ? await db
        .select({ until: bookings.holdExpiresAt })
        .from(bookings)
        .where(and(eq(bookings.id, inv.bookingId), inArray(bookings.status, ["held", "pending_payment"])))
    : [];
  const holdUntil = held?.until && held.until > new Date() ? held.until : null;
  if (held && !holdUntil) throw new OpsError("expired", "The hold on this booking has ended and its spots were released, so it can’t be paid now.");
  if (t.balance <= 0 && fromWallet && holdUntil) {
    const { confirmBooking } = await import("./bookings");
    await confirmBooking(db, actor, inv.bookingId!, { reason: "Paid from Yalla Wallet" });
  }
  return { inv, t, fromWallet, holdUntil };
}

/**
 * A card checkout for what's left on an invoice. Reuses the open checkout for the same amount and hold;
 * a declined or abandoned attempt gets a fresh one, so a family can always try again.
 */
async function invoiceCheckout(db: DB, inv: OpenInvoice, balance: number, holdUntil: Date | null, baseUrl: string, details: string) {
  const provider = activeProvider();
  // A link for a booking on hold works exactly as long as the spots are held (Stripe needs at least 30 minutes);
  // any other invoice link works for 23 hours.
  const linkExpires = holdUntil ? new Date(Math.max(holdUntil.getTime(), Date.now() + 31 * 60_000)) : new Date(Date.now() + 23 * 3600 * 1000);
  let idem = `invoice-link:${inv.id}:${balance}:${holdUntil ? holdUntil.getTime() : new Date().toISOString().slice(0, 10)}`;
  const [existing] = await db.select().from(payments).where(eq(payments.idempotencyKey, idem));
  if (existing && isLiveCheckout(existing)) {
    return { url: existing.provider === "test" ? `${baseUrl}/pay/test/${existing.checkoutRef}` : (existing.providerRef ?? ""), provider: provider.name };
  }
  if (existing) {
    if (existing.status === "pending") await db.update(payments).set({ status: "cancelled" }).where(eq(payments.id, existing.id));
    idem = `${idem}:retry-${crypto.randomUUID().slice(0, 8)}`;
  }
  const paymentId = crypto.randomUUID();
  const [g] = await db.select().from(guardians).where(and(eq(guardians.familyId, inv.familyId), eq(guardians.isPrimary, true)));
  const checkout = await provider.createCheckout({
    paymentId,
    amountCents: balance,
    description: inv.description ? inv.description.slice(0, 120) : `Yalla invoice ${inv.number}`,
    details,
    customerEmail: g?.email,
    successUrl: `${baseUrl}${invoiceStatusPath(inv.number)}`,
    cancelUrl: `${baseUrl}${invoiceStatusPath(inv.number, { cancelled: "1" })}`,
    expiresAt: linkExpires,
    idempotencyKey: idem,
  });
  await db.insert(payments).values({
    id: paymentId,
    invoiceId: inv.id,
    familyId: inv.familyId,
    amountCents: balance,
    method: "card",
    status: "pending",
    provider: provider.name,
    checkoutRef: checkout.checkoutRef,
    providerRef: provider.name === "stripe" ? checkout.url : null,
    idempotencyKey: idem,
  });
  return { url: provider.name === "test" ? `${baseUrl}${checkout.url}` : checkout.url, provider: provider.name };
}

/**
 * A family paying an open invoice themselves (Family Portal, or "try again" after leaving checkout).
 * Returns the checkout to send them to, or paidInFull when their balances covered it.
 */
export async function payInvoiceOnline(db: DB, actor: Actor, invoiceId: string, baseUrl: string) {
  const { inv, t, fromWallet, holdUntil } = await prepareInvoiceForCard(db, actor, invoiceId);
  if (t.balance <= 0) return { url: null, walletCents: fromWallet, paidInFull: true as const, invoiceNumber: inv.number };
  const { paymentRequestVars } = await import("./receipts");
  const summary = await paymentRequestVars(db, invoiceId);
  const { url } = await invoiceCheckout(db, inv, t.balance, holdUntil, baseUrl, summary.balance_note ? `Invoice ${inv.number} · ${summary.balance_note}` : `Invoice ${inv.number}`);
  return { url, walletCents: fromWallet, paidInFull: false as const, invoiceNumber: inv.number };
}

/**
 * Emails the family a checkout link for what's left on an invoice. `note` is an optional personal message from staff,
 * shown first (e.g. "We've added extra discounts to your booking"). A booking whose spots are still on hold says so.
 */
export async function sendInvoicePaymentLink(db: DB, actor: Actor, invoiceId: string, baseUrl: string, opts: { note?: string | null } = {}) {
  const { inv, t, fromWallet, holdUntil } = await prepareInvoiceForCard(db, actor, invoiceId);
  if (t.balance <= 0) {
    if (fromWallet) return { url: "", provider: "wallet" as const, walletCents: fromWallet, paidInFull: true };
    throw new OpsError("invalid", "This invoice has no balance due.");
  }
  // Itemized, with anything already taken from their wallet said up front (email and payment page).
  const { paymentRequestVars } = await import("./receipts");
  const summary = await paymentRequestVars(db, invoiceId);
  // How many different days the booking covers ("your preferred day" or "days").
  const heldDays = holdUntil
    ? new Set(
        (
          await db
            .select({ day: sessions.localDate })
            .from(bookingItems)
            .innerJoin(sessions, eq(sessions.id, bookingItems.sessionId))
            .where(eq(bookingItems.bookingId, inv.bookingId!))
        ).map((r) => r.day),
      ).size
    : 0;
  const note = opts.note?.trim().slice(0, 1000) ?? "";
  const { url, provider } = await invoiceCheckout(db, inv, t.balance, holdUntil, baseUrl, summary.balance_note ? `Invoice ${inv.number} · ${summary.balance_note}` : `Invoice ${inv.number}`);
  await notifyFamily(db, {
    key: "payment_request",
    familyId: inv.familyId,
    vars: {
      invoice_number: inv.number,
      amount: usd(t.balance),
      line_items: inv.description ?? "",
      payment_link: url,
      service: summary.service,
      payment_summary: summary.payment_summary,
      note: note ? `${note}\n\n` : "",
      hold_note: holdUntil ? ` Your spots are saved until ${fmtDateTime(holdUntil)}.` : "",
      request_subject: holdUntil ? "Looks like we almost made plans!" : `Payment for invoice ${inv.number}`,
      // A booking on hold reads as finishing the booking; an ordinary invoice as paying it.
      pay_prompt: holdUntil
        ? `Your Yalla adventure is almost booked! Complete your reservation before your preferred ${heldDays === 1 ? "day fills" : "days fill"} up.`
        : `You can pay the ${usd(t.balance)} left securely here:`,
      pay_button: holdUntil ? `[Complete My Booking](${url})` : url,
    },
    related: { type: "invoice", id: inv.id },
    createdBy: actor.name,
  });
  await audit(db, actor, { action: "billing.payment_link", entityType: "invoice", entityId: inv.id, summary: `Sent a payment link for ${usd(t.balance)} on ${inv.number}` });
  return { url, provider, walletCents: fromWallet, paidInFull: false };
}

/* ── Discounts & promo codes ── */

export async function saveDiscount(
  db: Executor,
  actor: Actor,
  input: {
    id?: string;
    code?: string | null;
    name: string;
    kind: "percent" | "fixed";
    value: number;
    programId?: string | null;
    /** Several programs (none: every program). Takes the place of programId. */
    programIds?: string[];
    active: boolean;
    startsOn?: string | null;
    endsOn?: string | null;
    maxUses?: number | null;
    oncePerFamily?: boolean;
    firstBookingOnly?: boolean;
  },
) {
  if (!input.name.trim()) throw new OpsError("invalid", "Name the discount.");
  if (input.kind === "percent" && (input.value <= 0 || input.value > 100)) throw new OpsError("invalid", "Percent discounts must be between 1 and 100.");
  if (input.kind === "fixed" && input.value <= 0) throw new OpsError("invalid", "Enter a positive amount.");
  const code = input.code?.trim().toUpperCase() || null;
  if (code && !/^[A-Z0-9-]{3,30}$/.test(code)) throw new OpsError("invalid", "Codes use 3–30 letters, numbers or dashes.");
  if (code) {
    const clash = await db.select({ id: discounts.id }).from(discounts).where(eq(discounts.code, code));
    if (clash.length && clash[0].id !== input.id) throw new OpsError("duplicate", "That code is already in use.");
  }
  const values = {
    code,
    name: input.name.trim(),
    kind: input.kind,
    value: input.value,
    programId: input.programIds ? (input.programIds.length === 1 ? input.programIds[0] : null) : input.programId || null,
    programIds: input.programIds && input.programIds.length > 1 ? input.programIds : null,
    active: input.active,
    startsOn: input.startsOn || null,
    endsOn: input.endsOn || null,
    maxUses: input.maxUses ?? null,
    oncePerFamily: input.oncePerFamily ?? false,
    firstBookingOnly: input.firstBookingOnly ?? false,
  };
  if (input.id) await db.update(discounts).set(values).where(eq(discounts.id, input.id));
  else await db.insert(discounts).values(values);
  await audit(db, actor, { action: "billing.discount", entityType: "discount", entityId: input.id ?? null, summary: `${input.id ? "Updated" : "Created"} discount “${values.name}”${code ? ` (${code})` : ""}` });
}
