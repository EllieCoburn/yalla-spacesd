"use server";

import { STAFF_CANCEL_MODES, staffCancelBooking, type StaffCancelMode } from "@/lib/ops/yalla-cancellations";

import { redirect } from "next/navigation";
import { adminAction } from "@/lib/admin/action";
import { OpsError } from "@/lib/audit";
import { requestMeta } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { markAbsent, undoAttendance } from "@/lib/ops/attendance";
import {
  addBookingNote,
  addChildToBooking,
  confirmAdminBooking,
  createHold,
  decideRequest,
  moveItem,
  previewMove,
  resendConfirmation,
  sendBookingPaymentLink,
  type ItemRequest,
} from "@/lib/ops/bookings";
import { fmtDate } from "@/lib/time";
import { emailedPhrase } from "@/lib/notify";
import { usd } from "@/lib/ops/billing";
import { trustedBaseUrl } from "@/lib/base-url";

async function baseUrl() {
  return trustedBaseUrl((await requestMeta()).host);
}

export const createBookingAction = adminAction("bookings.manage", async ({ db, actor, staff, str, all, bool }) => {
  const familyId = str("familyId");
  const childIds = all("childIds").filter(Boolean);
  const sessionIds = all("sessionIds").filter(Boolean);
  const mode = str("mode") || "invoice";
  if (!familyId) throw new OpsError("invalid", "Choose a family.");
  if (!sessionIds.length) throw new OpsError("invalid", "Choose at least one session.");
  // Sessions booked as a half day (Yalla Flex) carry the program's half-day extra; createHold validates and prices it.
  const halfKey = str("halfDayKey");
  const halfIds = new Set(halfKey ? all("halfSessionIds").filter(Boolean) : []);
  const addons = (sessionId: string) => (halfIds.has(sessionId) ? [halfKey] : undefined);
  const items: ItemRequest[] = sessionIds.flatMap((sessionId): ItemRequest[] => (childIds.length ? childIds.map((childId) => ({ sessionId, childId, addons: addons(sessionId) })) : [{ sessionId, childId: null }]));
  const wantsOverride = bool("override");
  if (wantsOverride && !can(staff, "capacity.override")) throw new OpsError("forbidden", "You don’t have permission to override capacity.");
  const hold = await createHold(db, actor, {
    familyId,
    items,
    source: "admin",
    override: wantsOverride ? { reason: str("overrideReason") } : null,
    acknowledgePaperwork: bool("ackPaperwork"),
  });
  if (mode === "link") {
    await sendBookingPaymentLink(db, actor, hold.booking.id, await baseUrl());
  } else {
    await confirmAdminBooking(db, actor, hold.booking.id, { createInvoice: mode === "invoice", notify: bool("notify") });
  }
  redirect(`/admin/bookings/${hold.booking.id}?created=1`);
});

export const previewMoveAction = adminAction("bookings.manage", async ({ db, str }) => {
  const p = await previewMove(db, str("itemId"), str("targetSessionId"));
  return {
    data: {
      targetSessionId: p.target.id,
      label: `${p.program.name} · ${fmtDate(p.target.localDate)}`,
      remaining: p.remaining,
      problems: p.problems.map((x) => x.message),
      current: p.currentPriceCents,
      next: p.newPriceCents,
      difference: p.differenceCents,
      note: p.financialNote,
    },
  };
});

export const moveAction = adminAction("bookings.manage", async ({ db, actor, str, bool }) => {
  const res = await moveItem(db, actor, { itemId: str("itemId"), targetSessionId: str("targetSessionId"), notify: bool("notify") });
  redirect(`/admin/bookings/${res.booking.id}?done=moved`);
});

export const cancelAction = adminAction("bookings.manage", async ({ db, actor, staff, str, all, bool }) => {
  const itemIds = all("itemIds").filter(Boolean);
  const mode = str("mode") as StaffCancelMode;
  if (!STAFF_CANCEL_MODES.some((m) => m.value === mode)) throw new OpsError("invalid", "Choose who cancelled.");
  // A courtesy credit is money the policy doesn't owe, so it needs refund permission (and the reason is required).
  if (mode === "family_courtesy" && !can(staff, "billing.refund")) throw new OpsError("forbidden", "You don’t have permission to give a courtesy credit.");
  const r = await staffCancelBooking(db, actor, { bookingId: str("bookingId"), itemIds: itemIds.length ? itemIds : undefined, reason: str("reason"), notify: bool("notify"), mode });
  redirect(`/admin/bookings/${str("bookingId")}?done=${r.review ? "cancelled_review" : r.offered ? "cancelled_offer" : r.credited ? "cancelled_credit" : "cancelled"}`);
});

export const addChildAction = adminAction("bookings.manage", async ({ db, actor, staff, str, bool }) => {
  const override = bool("override");
  if (override && !can(staff, "capacity.override")) throw new OpsError("forbidden", "You don’t have permission to override capacity.");
  await addChildToBooking(db, actor, { bookingId: str("bookingId"), sessionId: str("sessionId"), childId: str("childId"), override: override ? { reason: str("overrideReason") } : null });
  redirect(`/admin/bookings/${str("bookingId")}?done=child_added`);
});

export const absenceAction = adminAction("bookings.manage", async ({ db, actor, str }) => {
  await markAbsent(db, actor, { sessionId: str("sessionId"), childId: str("childId"), note: str("note") || undefined });
  return "Absence recorded as a no-show. The payment is kept, and a sibling who attended now pays full price from it, so nothing is charged or credited.";
});

export const undoAbsenceAction = adminAction("bookings.manage", async ({ db, actor, str }) => {
  await undoAttendance(db, actor, { sessionId: str("sessionId"), childId: str("childId") });
  return "Attendance reset to expected.";
});

export const resendAction = adminAction("bookings.manage", async ({ db, actor, str }) => {
  await resendConfirmation(db, actor, str("bookingId"));
  return `Confirmation ${emailedPhrase()}.`;
});

export const noteAction = adminAction("bookings.manage", async ({ db, actor, str }) => {
  await addBookingNote(db, actor, str("bookingId"), str("body"));
  return "Note added.";
});

export const decideAction = adminAction("bookings.manage", async ({ db, actor, str }) => {
  const approve = str("decision") === "approve";
  const r = await decideRequest(db, actor, str("bookingId"), approve, str("note") || undefined, { baseUrl: await baseUrl() });
  if (r.outcome === "declined") return `Declined. The spots are released and the family was ${emailedPhrase()}.`;
  if (r.outcome === "confirmed") return `Approved and confirmed, since there’s nothing to pay. The confirmation was ${emailedPhrase()}.`;
  if (r.outcome === "paid_from_wallet") return "Approved and confirmed. Their Yalla Wallet covered the full amount.";
  return `Approved. A payment link was ${emailedPhrase()}, and the booking confirms when they pay.`;
});

export const paymentLinkAction = adminAction("bookings.manage", async ({ db, actor, str }) => {
  const res = await sendBookingPaymentLink(db, actor, str("bookingId"), await baseUrl(), { note: str("note") });
  const wallet = res.walletCents ? `${usd(res.walletCents)} was paid from their Yalla Wallet. ` : "";
  if (res.paidInFull) return `${wallet}Nothing is left to pay, so no link was sent.`;
  return `${wallet}Payment link ${emailedPhrase()}.`;
});

export const confirmNowAction = adminAction("bookings.manage", async ({ db, actor, str, bool }) => {
  const res = await confirmAdminBooking(db, actor, str("bookingId"), { createInvoice: bool("invoice"), notify: bool("notify") });
  if (res.status === "needs_attention") throw new OpsError("capacity", "The spots are no longer available. Move the booking or authorize an override.");
  return `Booking ${res.status === "confirmed" ? "confirmed" : res.status}.${bool("invoice") ? ` An invoice was created for the amount due.` : ""}`;
});

/** Extend a child's day after the family asks (late stay, Early Bird, half day → full day): added to the booking's invoice. */
export const extendCareAction = adminAction(["bookings.manage", "billing.manage"], async ({ db, actor, str, all }) => {
  const { extendCare } = await import("@/lib/ops/extend-care");
  const send = str("send") === "account" ? "account" : "link";
  const r = await extendCare(db, actor, { bookingId: str("bookingId"), picks: all("pick"), coupon: str("coupon") || "none", send, baseUrl: await baseUrl(), idempotencyKey: str("idempotencyKey") });
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  const paid = r.walletCents ? ` ${money(r.walletCents)} was paid from their Yalla Wallet.` : "";
  const due = r.balanceCents > 0 ? (r.linkSent ? ` The family has been emailed a payment link for ${money(r.balanceCents)}.` : ` ${money(r.balanceCents)} is still due on their account.`) : " Nothing more is due.";
  return `Added ${r.added} to invoice ${r.invoice.number}${r.coupon ? ` with ${r.coupon}` : ""}.${paid}${due}`;
});

/** Pay what's owed on an invoice from the family's Yalla Wallet. */
export const payFromWalletAction = adminAction("billing.manage", async ({ db, actor, str }) => {
  const { payInvoiceFromWallet } = await import("@/lib/circle/wallet");
  const paid = await payInvoiceFromWallet(db, actor, { invoiceId: str("invoiceId"), idempotencyKey: str("idempotencyKey") || crypto.randomUUID() });
  if (!paid) throw new OpsError("invalid", "There’s nothing in their Yalla Wallet to use on this invoice.");
  return `$${(paid / 100).toFixed(2)} paid from their Yalla Wallet. No card was charged.`;
});

/** Apply a coupon to a whole booking after the fact. */
export const applyBookingCouponAction = adminAction(["bookings.manage", "billing.manage"], async ({ db, actor, str }) => {
  const { applyCouponToBooking } = await import("@/lib/ops/extend-care");
  const r = await applyCouponToBooking(db, actor, { bookingId: str("bookingId"), code: str("code") });
  const off = `$${(r.offCents / 100).toFixed(2)}`;
  return r.balanceCents < 0
    ? `${r.code} applied: ${off} off. They’d already paid, so they’re owed $${(-r.balanceCents / 100).toFixed(2)}. Refund it or add it as credit from invoice ${r.invoice.number}.`
    : `${r.code} applied: ${off} off invoice ${r.invoice.number}.`;
});


/**
 * An admin approves credit for a late cancellation or a no-show (illness or something unexpected): the item is treated
 * as if it had been cancelled in time, with the same sibling re-working, and what that returns goes to the Yalla Wallet.
 * Needs refund permission and a reason. The amount shown is checked again before anything changes.
 */
export const creditExceptionAction = adminAction("billing.refund", async ({ db, actor, str }) => {
  const bookingId = str("bookingId");
  const itemId = str("itemId");
  const expected = Number(str("expectedCents"));
  const { applyReconciliation, bookingReconciliationHistory } = await import("@/lib/ops/reconcile");
  const n = (await bookingReconciliationHistory(db, bookingId)).length;
  const r = await applyReconciliation(db, actor, {
    bookingId,
    changes: [{ itemId, outcome: "released" }],
    kind: "exception",
    reason: `Credit exception: ${str("reason")}`,
    idempotencyKey: `exception:${itemId}:${n}`,
    expectedCreditCents: Number.isFinite(expected) ? expected : undefined,
    familyReason: "Team Yalla approved credit for a reservation that was cancelled late or missed, so what you paid for it was returned to your Yalla Wallet.",
  });
  return r.review ? "Sent to Billing → Cancellation reviews. The payment on this booking needs a look before anything is credited." : r.creditCents ? `Approved. ${usd(r.creditCents)} returned to the family’s Yalla Wallet.` : "Approved. Nothing had been paid for it, so nothing was returned.";
});
