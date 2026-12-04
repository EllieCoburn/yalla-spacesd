"use server";

import { eq } from "drizzle-orm";
import { adminAction } from "@/lib/admin/action";
import { OpsError } from "@/lib/audit";
import { randomToken } from "@/lib/auth/crypto";
import { playPassPlans, playPassSubscriptions } from "@/lib/db/schema";
import { processEvent } from "@/lib/payments/webhooks";
import { newPlanVersion, setCircleSpots, setProgramEligibility, setWeeklyRelease } from "@/lib/circle/admin";
import { renewalAmount } from "@/lib/circle/changes";
import { adjustWallet, issueCredit, redeemForCash, type WalletSource } from "@/lib/circle/wallet";
import { giveWalletCredit } from "@/lib/ops/wallet-credit-email";
import { resolveOffer } from "@/lib/ops/yalla-cancellations";
import { audit } from "@/lib/audit";

/**
 * A documented correction to one account: Circle (paid-value corrections only) or the Yalla Wallet. Positive adds,
 * negative removes from that account only. Nothing here can create expiring value.
 */
export const adjustWalletAction = adminAction("playpass.manage", async ({ db, actor, str, cents, form }) => {
  const amount = cents("amount");
  if (amount == null || amount === 0) throw new OpsError("invalid", "Enter an amount, e.g. 25 to add or -25 to remove.");
  const account = str("account") === "play_pass" ? "play_pass" : "wallet";
  const source = str("source") === "compensation" ? "compensation" : str("source") === "refund_credit" ? "refund_credit" : "paid_correction";
  // A positive Wallet adjustment emails the family this reason exactly as written.
  await adjustWallet(db, actor, { familyId: str("familyId"), amountCents: amount, note: String(form.get("note") ?? "").replace(/\r/g, "").trim(), idempotencyKey: str("idempotencyKey") || randomToken(8), account, source });
  return `${account === "play_pass" ? "Circle balance" : "Yalla Wallet"} ${amount > 0 ? "increased" : "reduced"} by $${(Math.abs(amount) / 100).toFixed(2)}.`;
});

/** Pay out a covered balance under $15 in cash (Cal. Civ. Code § 1749.5(b)(2)), recorded against the paid grants. */
export const redeemCashAction = adminAction("billing.refund", async ({ db, actor, str }) => {
  const paid = await redeemForCash(db, actor, { familyId: str("familyId"), method: str("method") || "cash", idempotencyKey: str("idempotencyKey") || randomToken(8), note: str("note") || undefined });
  return paid ? `Recorded $${(paid / 100).toFixed(2)} paid out (${str("method") || "cash"}).` : "Already recorded.";
});

/** New price or allocation for future members of a tier. */
export const newPlanAction = adminAction("playpass.manage", async ({ db, actor, str, cents, num }) => {
  const [current] = await db.select().from(playPassPlans).where(eq(playPassPlans.tier, str("tier")));
  if (!current) throw new OpsError("not_found", "Unknown Circle.");
  const p = await newPlanVersion(db, actor, {
    tier: str("tier"),
    name: str("name") || current.name,
    priceCents: cents("price") ?? 0,
    allocationCents: cents("allocation") ?? 0,
    minExperiences: num("minExperiences") ?? current.minExperiences,
    badge: str("badge"),
  });
  return `${p.name} updated for new members. Existing members keep their current price and balance.`;
});

export const eligibilityAction = adminAction("playpass.manage", async ({ db, actor, str, bool }) => {
  // One switch: a program either accepts Circle balance (and the member saving) or doesn't.
  const on = bool("eligible");
  await setProgramEligibility(db, actor, str("programId"), { eligible: on, redemption: on });
  return on ? "Circle balance can now be used for it." : "Circle balance can no longer be used for it.";
});

export const weeklyReleaseAction = adminAction("playpass.manage", async ({ db, actor, str, bool }) => {
  await setWeeklyRelease(db, actor, str("programId"), bool("on"));
  return bool("on") ? "Weekly release on: next week opens to Circle families first." : "Weekly release off: sessions open as usual.";
});

export const circleSpotsAction = adminAction("playpass.manage", async ({ db, actor, str, num, all }) => {
  const group = str("group");
  const r = await setCircleSpots(db, actor, {
    programId: str("programId"),
    from: str("from"),
    to: str("to"),
    weekdays: all("weekdays").map(Number).filter((n) => n >= 0 && n <= 6),
    spots: num("spots") ?? -1,
    cohortId: group.startsWith("cohort:") ? group.slice(7) : null,
    minAgeMonths: group.startsWith("age:") ? Number(group.slice(4)) : null,
  });
  if (!r.updated) return "No sessions matched those days. Check the program, dates and weekdays.";
  return `Saved on ${r.updated} session${r.updated === 1 ? "" : "s"}${r.capped ? ` (${r.capped} capped at the session’s capacity)` : ""}. Circle spots come out of each session’s capacity.`;
});

/**
 * Test mode only: run a month's renewal (or a failed one) through the same verified-event path a
 * real Stripe renewal takes. Disabled whenever Stripe is configured.
 */
export const simulateRenewalAction = adminAction("playpass.manage", async ({ db, str }) => {
  if (process.env.STRIPE_SECRET_KEY) throw new OpsError("invalid", "Renewals come from Stripe when it’s connected.");
  const [sub] = await db.select().from(playPassSubscriptions).where(eq(playPassSubscriptions.id, str("subscriptionId")));
  if (!sub || sub.provider !== "test") throw new OpsError("invalid", "Only test-mode memberships can be renewed by hand.");
  const amount = await renewalAmount(db, sub);
  if (amount == null) throw new OpsError("invalid", "This Circle is paused, so there’s no renewal to run.");
  const plan = { priceCents: amount };
  const invoiceRef = `tin_${randomToken(10)}`;
  const failed = str("outcome") === "fail";
  const r = await processEvent(
    db,
    "test",
    failed
      ? { id: `evt_admin_${randomToken(8)}`, type: "membership.invoice_failed", invoiceRef, subscriptionRef: sub.subscriptionRef, localId: sub.id, amountCents: plan.priceCents, reason: "Card declined (test)" }
      : { id: `evt_admin_${randomToken(8)}`, type: "membership.invoice_paid", invoiceRef, subscriptionRef: sub.subscriptionRef, localId: sub.id, amountCents: plan.priceCents, reason: "renewal", chargeRef: `tpi_${randomToken(10)}` },
  );
  return failed ? "Recorded a failed renewal (test)." : `Renewed (test): ${r.body}.`;
});

/**
 * Yalla Wallet credit from staff, classified: compensation, a paid-value correction or a refund taken as credit
 * (never expire), or a complimentary promotion (expires after 24 months without Wallet use, only with an approval
 * basis and the disclosure).
 */
export const courtesyCreditAction = adminAction("billing.manage", async ({ db, actor, str, cents, bool, form }) => {
  const amount = cents("amount");
  const source = (str("source") || "compensation") as WalletSource;
  // The reason is emailed to the family exactly as written (keep its line breaks).
  const added = await giveWalletCredit(db, actor, {
    familyId: str("familyId"),
    amountCents: amount ?? 0,
    reason: String(form.get("note") ?? ""),
    idempotencyKey: str("idempotencyKey") || randomToken(8),
    source,
    promoBasis: str("promoBasis"),
    disclosureShown: bool("disclosureShown"),
  });
  return `Added $${((amount ?? 0) / 100).toFixed(2)} to their Yalla Wallet${added?.expiresOn ? `: promotional credit, expires ${added.expiresOn} unless the Wallet is used` : ", which doesn’t expire"}. The family has been emailed.`;
});

/** Record a family's choice after Yalla cancelled (e.g. they called in). */
export const recordOfferChoiceAction = adminAction("billing.refund", async ({ db, actor, str }) => {
  const choice = str("choice");
  if (choice !== "credit" && choice !== "refund") throw new OpsError("invalid", "Choose credit or refund.");
  await resolveOffer(db, actor, { offerId: str("offerId"), choice });
  return choice === "credit" ? "Credit added to the family’s Yalla Wallet." : "Refund sent to the original payment method.";
});

/** Send the "added to your Yalla Wallet" email for a credit that didn't get one (e.g. added before the email existed). */
export const emailForCreditAction = adminAction("billing.manage", async ({ db, str, form }) => {
  const { emailForCredit } = await import("@/lib/ops/wallet-credit-email");
  await emailForCredit(db, { familyId: str("familyId"), entryId: str("entryId"), reason: String(form.get("note") ?? "") });
  return "Email sent to the family’s primary account email.";
});
