"use server";

import { redirect } from "next/navigation";
import { adminAction } from "@/lib/admin/action";
import { OpsError } from "@/lib/audit";
import { requestMeta } from "@/lib/auth/session";
import {
  addAdjustment,
  applyCredit,
  grantCredit,
  invoiceDueCharges,
  recordOfflinePayment,
  refundPayment,
  saveDiscount,
  sendInvoicePaymentLink,
  skipScheduledCharge,
  voidInvoice,
  usd,
} from "@/lib/ops/billing";
import { todayLA } from "@/lib/time";
import { emailedPhrase } from "@/lib/notify";
import { trustedBaseUrl } from "@/lib/base-url";

async function baseUrl() {
  return trustedBaseUrl((await requestMeta()).host);
}

const required = (v: number | null, label: string) => {
  if (v == null || v <= 0) throw new OpsError("invalid", `Enter ${label}.`);
  return v;
};

export const offlinePaymentAction = adminAction("billing.manage", async ({ db, actor, str, cents }) => {
  const method = str("method") as "offline_cash" | "offline_check" | "offline_other";
  if (!["offline_cash", "offline_check", "offline_other"].includes(method)) throw new OpsError("invalid", "Choose how it was paid.");
  if (!str("note")) throw new OpsError("invalid", "Add a reference (check number, receipt, who approved it).");
  const p = await recordOfflinePayment(db, actor, { invoiceId: str("invoiceId"), amountCents: required(cents("amount"), "the amount received"), method, note: str("note"), idempotencyKey: str("idempotencyKey") });
  return p ? `Recorded ${usd(p.amountCents)}.` : "That payment was already recorded.";
});

export const applyCreditAction = adminAction("billing.manage", async ({ db, actor, str, cents }) => {
  await applyCredit(db, actor, str("invoiceId"), required(cents("amount"), "an amount"), str("idempotencyKey"));
  return "Credit applied.";
});

export const refundAction = adminAction("billing.refund", async ({ db, actor, str, cents, bool }) => {
  const r = await refundPayment(db, actor, {
    paymentId: str("paymentId"),
    amountCents: required(cents("amount"), "the refund amount"),
    reason: str("reason"),
    reduceAmountOwed: bool("reduceAmountOwed"),
    idempotencyKey: str("idempotencyKey"),
  });
  return r.status === "pending" ? "Refund submitted — the provider is still processing it." : `Refunded ${usd(r.amountCents)}.`;
});

export const adjustmentAction = adminAction("billing.manage", async ({ db, actor, str, cents }) => {
  const amount = cents("amount");
  if (!amount) throw new OpsError("invalid", "Enter an amount (negative to reduce what’s owed).");
  await addAdjustment(db, actor, str("invoiceId"), amount, str("description"));
  return "Adjustment added.";
});

export const voidAction = adminAction("billing.manage", async ({ db, actor, str }) => {
  if (!str("reason")) throw new OpsError("invalid", "Give a reason for voiding.");
  await voidInvoice(db, actor, str("invoiceId"), str("reason"));
  // A late-fee invoice voided here also marks that late fee as waived, so the roster and Late sign-outs agree.
  const { lateFees } = await import("@/lib/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const waived = await db
    .update(lateFees)
    .set({ status: "waived", waivedBy: actor.name, waivedReason: str("reason") })
    .where(and(eq(lateFees.invoiceId, str("invoiceId")), eq(lateFees.status, "charged")))
    .returning();
  return waived.length ? "Invoice voided and the late fee waived. The family isn’t notified." : "Invoice voided.";
});

export const paymentLinkAction = adminAction("billing.manage", async ({ db, actor, str }) => {
  // From a booking, the booking's own path: it keeps the spots held while the link works and confirms if the wallet covers it.
  const res = str("bookingId") && !str("invoiceId")
    ? await (await import("@/lib/ops/bookings")).sendBookingPaymentLink(db, actor, str("bookingId"), await baseUrl(), { note: str("note") })
    : await sendInvoicePaymentLink(db, actor, str("invoiceId"), await baseUrl(), { note: str("note") });
  const wallet = res.walletCents ? `${usd(res.walletCents)} was paid from their Yalla Wallet first. ` : "";
  if (res.paidInFull) return { message: `${wallet}Nothing is left to pay, so no payment link was sent.`, data: res };
  const checkout = res.provider === "test" ? " The link opens the built-in test checkout, so no card is charged." : "";
  return { message: `${wallet}Payment link for what’s left ${emailedPhrase()}.${checkout}`, data: res };
});

export const grantCreditAction = adminAction("billing.manage", async ({ db, actor, str, cents }) => {
  if (!str("familyId")) throw new OpsError("invalid", "Choose a family.");
  await grantCredit(db, actor, str("familyId"), required(cents("amount"), "an amount"), str("reason"));
  return "Credit granted.";
});

export const invoiceDueAction = adminAction("billing.manage", async ({ db, actor, str }) => {
  const through = /^\d{4}-\d{2}-\d{2}$/.test(str("through")) ? str("through") : todayLA();
  const r = await invoiceDueCharges(db, actor, through);
  return r.created ? `Created ${r.created} invoice${r.created === 1 ? "" : "s"}.` : "No charges were due — nothing new was invoiced.";
});

export const skipChargeAction = adminAction("billing.manage", async ({ db, actor, str }) => {
  await skipScheduledCharge(db, actor, str("chargeId"), str("reason"));
  return "Charge skipped.";
});

export const discountAction = adminAction("billing.manage", async ({ db, actor, str, num, cents, bool, all }) => {
  const kind = str("kind") === "fixed" ? "fixed" : "percent";
  await saveDiscount(db, actor, {
    id: str("id") || undefined,
    code: str("code") || null,
    name: str("name"),
    kind,
    value: kind === "fixed" ? (cents("value") ?? 0) : (num("value") ?? 0),
    programIds: all("programIds").filter(Boolean),
    active: bool("active"),
    startsOn: str("startsOn") || null,
    endsOn: str("endsOn") || null,
    maxUses: num("maxUses"),
    oncePerFamily: bool("oncePerFamily"),
    firstBookingOnly: bool("firstBookingOnly"),
  });
  return "Discount saved.";
});

/** Owners only: permanently delete one invoice (test data), then back to the invoice list. */
export const deleteInvoiceAction = adminAction("staff.manage", async ({ db, actor, staff, str }) => {
  if (staff.roleKey !== "owner") throw new OpsError("forbidden", "Only an owner can permanently delete an invoice.");
  const { deleteInvoicePermanently } = await import("@/lib/ops/test-data");
  await deleteInvoicePermanently(db, actor, { invoiceId: str("invoiceId"), confirmNumber: str("confirmNumber") });
  redirect("/admin/billing/invoices");
});

/** Settle a cancellation the engine sent for review: recalculate it, or record a discretionary amount. */
export const resolveReconciliationAction = adminAction("billing.refund", async ({ db, actor, str, cents }) => {
  const { resolveReconciliationReview } = await import("@/lib/ops/reconcile");
  const { usd } = await import("@/lib/ops/billing");
  const action = str("action") === "settle" ? "settle" : "retry";
  const r = await resolveReconciliationReview(db, actor, { id: str("id"), action, creditCents: action === "settle" ? (cents("amount") ?? 0) : undefined, note: str("note") });
  if (!r.resolved) return `Still needs review: ${(r.reasons ?? []).join(" ")}`;
  return r.creditCents ? `Resolved. ${usd(r.creditCents)} returned to the family’s Yalla Wallet.` : "Resolved. Nothing was returned.";
});
