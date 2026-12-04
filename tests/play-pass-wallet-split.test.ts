/**
 * Play Pass and Yalla Wallet are two separate financial features (the owner's acceptance checks, numbered as in
 * the request). Synthetic families only; the test payment provider and captured email throughout.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import type { GuardianContext } from "@/lib/family-auth";
import { createHold, expireHolds, startCheckout } from "@/lib/ops/bookings";
import { createInvoice, invoiceTotals, refundPayment } from "@/lib/ops/billing";
import { returnPaid } from "@/lib/ops/credits";
import { familyCancelItem } from "@/lib/ops/public-booking";
import { receiptVars } from "@/lib/ops/receipts";
import { countdown, sendPromoExpiryReminders } from "@/lib/ops/wallet-credit-email";
import { POLICIES } from "@/lib/ops/settings";
import { processEvent } from "@/lib/payments/webhooks";
import { requestCancel } from "@/lib/circle/changes";
import { startSignup } from "@/lib/circle/membership";
import { allocate, balanceSources, creditExpiry, expireCredits, issueCredit, payInvoiceFromWallet, reserveForBooking, walletSummary } from "@/lib/circle/wallet";
import { invoicePdf } from "@/lib/billing/invoice-pdf";
import { addDaysISO, todayLA } from "@/lib/time";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);
afterEach(() => vi.useRealTimers());

let n = 0;
const evt = () => `evt_split_${++n}_${Math.random().toString(36).slice(2, 6)}`;
const ctx = (f: Awaited<ReturnType<typeof family>>): GuardianContext => ({
  sessionId: "t",
  guardianId: f.guardian.id,
  familyId: f.family.id,
  familyName: f.family.name,
  firstName: f.guardian.firstName,
  lastName: f.guardian.lastName,
  email: f.guardian.email,
  canBook: true,
  canViewBilling: true,
  canViewSensitive: true,
  emailVerified: true,
  hasPassword: true,
});
const immersive = () => program({ kind: "happening", name: "Immersive Play Sessions", priceCents: 4500 });
const camp = () => program({ kind: "camp", name: "Camp Yalla", priceCents: 6000 });
const flex = () => program({ kind: "drop_in", name: "Yalla Flex", priceCents: 15000 });
const wallet = (familyId: string, cents: number, extra: Partial<Parameters<typeof issueCredit>[1]> = {}) =>
  db().transaction((tx) => issueCredit(tx, { familyId, amountCents: cents, sourceRef: `w:${Math.random()}`, note: "Returned booking", createdBy: "test", ...extra }));
const pass = (familyId: string, cents: number, periodStart = todayLA()) =>
  db().transaction((tx) => allocate(tx, { familyId, account: "play_pass", source: "membership_payment", amountCents: cents, sourceRef: `pp:${Math.random()}`, createdBy: "test", note: "Play Pass", periodStart }));

/** Hold, check out (balances first) and pay any card remainder through a verified test webhook. */
async function book(familyId: string, items: { sessionId: string; childId: string }[], choice = {}) {
  const hold = await createHold(db(), owner, { familyId, items, source: "public", acknowledgePaperwork: true });
  await startCheckout(db(), owner, hold.booking.id, { base: "http://test" }, choice);
  const [inv] = await db().select().from(s.invoices).where(eq(s.invoices.bookingId, hold.booking.id));
  const [card] = await db().select().from(s.payments).where(and(eq(s.payments.invoiceId, inv.id), eq(s.payments.method, "card")));
  if (card) await processEvent(db(), "test", { id: evt(), type: "payment.succeeded", checkoutRef: card.checkoutRef!, providerRef: `tpi_${card.id}`, amountCents: card.amountCents });
  const items2 = await db().select().from(s.bookingItems).where(eq(s.bookingItems.bookingId, hold.booking.id));
  return { booking: hold.booking, invoice: inv, card: card ?? null, items: items2 };
}
const pays = (invoiceId: string) => db().select().from(s.payments).where(and(eq(s.payments.invoiceId, invoiceId), eq(s.payments.status, "succeeded")));

describe("Paying with the Yalla Wallet (no Play Pass)", () => {
  it("1–2 · a family with Wallet credit and no Play Pass pays a $45 Immersive Play session; the invoice says Paid from Yalla Wallet", async () => {
    const p = await immersive();
    const sess = await session(p.id, {}, 20, "09:00", "12:00");
    const f = await family("Kim");
    await wallet(f.family.id, 11200);
    const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }]);
    expect(r.card).toBeNull();
    const t = (await invoiceTotals(db(), [r.invoice.id])).get(r.invoice.id)!;
    expect(t).toMatchObject({ total: 4500, walletApplied: 4500, playPassApplied: 0, balance: 0 });
    expect((await pays(r.invoice.id)).map((p) => p.method)).toEqual(["wallet"]);
    // Labels come from the ledger postings.
    expect((await balanceSources(db(), [r.invoice.id])).byInvoice.get(r.invoice.id)).toEqual({ wallet: 4500, playPass: 0 });
    const receipt = (await receiptVars(db(), r.invoice.id, { paidCents: 0, baseUrl: "http://test" })).receipt;
    expect(receipt).toContain("Paid from Yalla Wallet | −$45.00");
    expect(receipt).not.toContain("Play Pass");
    expect(receipt).toContain("Remaining balance | $0.00");
    // No membership was created or implied.
    expect(await db().select().from(s.playPassSubscriptions)).toHaveLength(0);
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ creditCents: 6700, passCents: 0 });
  });
});

describe("The December / January Belong example", () => {
  async function belong() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T20:00:00Z"));
    await db().insert(s.playPassPlans).values({ tier: "belong", name: "Belong", priceCents: 24000, allocationCents: 24000, minExperiences: 4, sortOrder: 3 });
    const f = await family("Belong");
    const { subscriptionId } = await startSignup(db(), ctx(f), { tier: "belong", acceptTerms: true, baseUrl: "http://test" });
    const [sub] = await db().select().from(s.playPassSubscriptions).where(eq(s.playPassSubscriptions.id, subscriptionId));
    await processEvent(db(), "test", { id: evt(), type: "membership.checkout_completed", checkoutRef: sub.checkoutRef!, customerRef: "tcus", subscriptionRef: `tsub_${sub.id}`, localId: sub.id });
    await processEvent(db(), "test", { id: evt(), type: "membership.invoice_paid", invoiceRef: `tin_dec_${sub.id}`, subscriptionRef: `tsub_${sub.id}`, localId: sub.id, amountCents: sub.initialChargeCents, reason: "initial", chargeRef: "tpi_dec" });
    return { f, sub };
  }
  const renewJan = async (sub: { id: string }) => {
    vi.setSystemTime(new Date("2027-01-01T20:00:00Z"));
    await processEvent(db(), "test", { id: evt(), type: "membership.invoice_paid", invoiceRef: `tin_jan_${sub.id}`, subscriptionRef: `tsub_${sub.id}`, localId: sub.id, amountCents: 24000, reason: "renewal", chargeRef: "tpi_jan" });
  };

  for (const order of ["cancel before the January renewal", "cancel after the January renewal"]) {
    it(`3 · ends at $435 Play Pass and $45 Wallet (${order}), with exactly one $45 credit and no card refund`, async () => {
      const { f, sub } = await belong();
      expect(await walletSummary(db(), f.family.id)).toMatchObject({ passCents: 24000, creditCents: 0 });
      const p = await immersive();
      const sess = await session(p.id, {}, 18, "09:00", "12:00"); // Saturday, December 19
      const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }]);
      expect((await pays(r.invoice.id)).map((x) => [x.method, x.amountCents])).toEqual([["play_pass", 4500]]);
      expect(await walletSummary(db(), f.family.id)).toMatchObject({ passCents: 19500, creditCents: 0 });
      if (order.includes("after")) await renewJan(sub);
      vi.setSystemTime(new Date(order.includes("after") ? "2027-01-02T20:00:00Z" : "2026-12-05T20:00:00Z"));
      if (order.includes("after")) await db().update(s.sessions).set({ startsAt: new Date("2027-01-10T17:00:00Z"), endsAt: new Date("2027-01-10T20:00:00Z"), localDate: "2027-01-10" }).where(eq(s.sessions.id, sess.id));
      await familyCancelItem(db(), ctx(f), r.items[0].id);
      if (!order.includes("after")) {
        expect(await walletSummary(db(), f.family.id)).toMatchObject({ passCents: 19500, creditCents: 4500 });
        await renewJan(sub);
      }
      expect(await walletSummary(db(), f.family.id)).toMatchObject({ passCents: 43500, creditCents: 4500 });
      const credits = await db().select().from(s.walletAllocations).where(and(eq(s.walletAllocations.familyId, f.family.id), eq(s.walletAllocations.account, "wallet")));
      expect(credits).toHaveLength(1);
      expect(credits[0]).toMatchObject({ amountCents: 4500, source: "play_pass_return", paidOrigin: true, expiryPolicy: "none", expiresOn: null });
      expect(await db().select().from(s.refunds).where(eq(s.refunds.providerRef, "yalla_wallet"))).toHaveLength(1);
      expect((await db().select().from(s.refunds)).filter((x) => x.providerRef !== "yalla_wallet")).toHaveLength(0);
      // The renewal charge didn't change, and the December grant ($195 left) is spent before January's.
      const charges = await db().select().from(s.playPassCharges).where(eq(s.playPassCharges.subscriptionId, sub.id));
      expect(charges.map((c) => c.amountCents).sort()).toEqual([24000, 24000]);
      const grants = await db().select().from(s.walletAllocations).where(and(eq(s.walletAllocations.familyId, f.family.id), eq(s.walletAllocations.account, "play_pass")));
      expect(grants.every((g) => g.expiresOn == null && g.expiryPolicy === "none")).toBe(true);
    });
  }
});

describe("Play Pass", () => {
  it("4 · spends the oldest grant first", async () => {
    const f = await family("Fifo");
    const dec = await pass(f.family.id, 24000, "2026-12-01");
    const jan = await pass(f.family.id, 24000, "2027-01-01");
    const c = await camp();
    const a = await session(c.id, { priceCents: 30000 }, 9);
    const r = await book(f.family.id, [{ sessionId: a.id, childId: f.children[0].id }]);
    const debits = await db().select().from(s.walletEntries).where(and(eq(s.walletEntries.invoiceId, r.invoice.id), eq(s.walletEntries.kind, "booking_debit")));
    expect(debits.map((d) => [d.allocationId, -d.amountCents])).toEqual([
      [dec!.id, 24000],
      [jan!.id, 6000],
    ]);
  });

  it("5 & 19 · purchased value never expires and stays usable, with the Wallet, after the membership ends", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-13T20:00:00Z"));
    await db().insert(s.playPassPlans).values({ tier: "gather", name: "Gather", priceCents: 18000, allocationCents: 20000, minExperiences: 3, sortOrder: 2 });
    const f = await family("Leaver");
    const { subscriptionId } = await startSignup(db(), ctx(f), { tier: "gather", acceptTerms: true, baseUrl: "http://test" });
    const [sub] = await db().select().from(s.playPassSubscriptions).where(eq(s.playPassSubscriptions.id, subscriptionId));
    await processEvent(db(), "test", { id: evt(), type: "membership.checkout_completed", checkoutRef: sub.checkoutRef!, customerRef: "tcus", subscriptionRef: `tsub_${sub.id}`, localId: sub.id });
    await processEvent(db(), "test", { id: evt(), type: "membership.invoice_paid", invoiceRef: `tin_${sub.id}`, subscriptionRef: `tsub_${sub.id}`, localId: sub.id, amountCents: sub.initialChargeCents, reason: "initial", chargeRef: "tpi" });
    await wallet(f.family.id, 1000);
    const before = await walletSummary(db(), f.family.id);
    await requestCancel(db(), ctx(f));
    vi.setSystemTime(new Date("2029-06-01T20:00:00Z")); // years later
    const { applyPlayPassSchedules } = await import("@/lib/circle/changes");
    await applyPlayPassSchedules(db());
    expect((await db().select().from(s.playPassSubscriptions).where(eq(s.playPassSubscriptions.id, sub.id)))[0].status).toBe("canceled");
    expect(await expireCredits(db())).toBe(0);
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ passCents: before.passCents, creditCents: 1000 });
    const p = await immersive();
    const sess = await session(p.id, {}, 5);
    const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }]);
    expect(r.card).toBeNull();
    expect((await pays(r.invoice.id)).map((x) => x.method).sort()).toEqual(["play_pass", "wallet"]);
  });
});

describe("Cancellations and refunds", () => {
  it("6 · a Play Pass-funded cancellation enters the Wallet exactly once, as paid value that never expires", async () => {
    const f = await family("Once");
    await pass(f.family.id, 10000);
    const p = await immersive();
    const sess = await session(p.id, {}, 10);
    const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }]);
    await familyCancelItem(db(), ctx(f), r.items[0].id);
    // A retry of the same return (same key) adds nothing.
    await returnPaid(db(), owner, { bookingId: r.booking.id, amountCents: 4500, key: `family-cancel:${r.items[0].id}`, reason: "retry", to: "wallet", bookingItemIds: [r.items[0].id] }).catch(() => null);
    const credits = await db().select().from(s.walletAllocations).where(and(eq(s.walletAllocations.familyId, f.family.id), eq(s.walletAllocations.account, "wallet")));
    expect(credits).toHaveLength(1);
    expect(credits[0]).toMatchObject({ source: "play_pass_return", paidOrigin: true, expiresOn: null, originPaymentId: (await pays(r.invoice.id))[0].id });
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ passCents: 5500, creditCents: 4500 });
    // The Play Pass history keeps the spend and points to where it went.
    const note = await db().select().from(s.walletEntries).where(and(eq(s.walletEntries.familyId, f.family.id), eq(s.walletEntries.kind, "returned_to_wallet")));
    expect(note).toHaveLength(1);
    expect(note[0].amountCents).toBe(0);
  });

  it("7 · a Wallet-funded cancellation returns to the same grants: total value unchanged, promotional stays promotional", async () => {
    const f = await family("Same");
    const promo = await wallet(f.family.id, 2000, { source: "promotional", promo: { basis: "Spring 2027 campaign", approvedBy: "Owner" } });
    const paid = await wallet(f.family.id, 2500);
    const before = await walletSummary(db(), f.family.id);
    const p = await immersive();
    const sess = await session(p.id, {}, 10);
    const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }]);
    expect(r.card).toBeNull();
    await familyCancelItem(db(), ctx(f), r.items[0].id);
    const after = await walletSummary(db(), f.family.id);
    expect(after.creditCents).toBe(before.creditCents);
    expect(after.walletPromoCents).toBe(2000);
    expect(after.walletPaidCents).toBe(2500);
    const grants = await db().select().from(s.walletAllocations).where(eq(s.walletAllocations.familyId, f.family.id));
    expect(grants.map((g) => g.id).sort()).toEqual([promo!.id, paid!.id].sort()); // no new grant was created
  });

  it("8 · a checkout that doesn't finish releases its hold without creating any Wallet credit", async () => {
    const f = await family("Release");
    await wallet(f.family.id, 2000);
    const c = await camp();
    const sess = await session(c.id, {}, 10);
    const hold = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: sess.id, childId: f.children[0].id }], source: "public", acknowledgePaperwork: true });
    await startCheckout(db(), owner, hold.booking.id, { base: "http://test" });
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ creditCents: 0, reservedCents: 2000 });
    await expireHolds(db(), new Date(Date.now() + 3 * 3600_000));
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ creditCents: 2000, reservedCents: 0 });
    expect(await db().select().from(s.walletAllocations).where(eq(s.walletAllocations.familyId, f.family.id))).toHaveLength(1);
    expect(await db().select().from(s.walletEntries).where(and(eq(s.walletEntries.familyId, f.family.id), inArray(s.walletEntries.kind, ["booking_debit", "booking_refund"])))).toHaveLength(0);
  });

  it("11 · a partial refund follows the actual allocations and can't exceed what was paid", async () => {
    const f = await family("Partial");
    await wallet(f.family.id, 3000);
    await pass(f.family.id, 3000);
    const c = await camp();
    const sess = await session(c.id, {}, 10);
    const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }]);
    const [w] = (await pays(r.invoice.id)).filter((p) => p.method === "wallet");
    const [pp] = (await pays(r.invoice.id)).filter((p) => p.method === "play_pass");
    expect([w.amountCents, pp.amountCents]).toEqual([3000, 3000]);
    await refundPayment(db(), owner, { paymentId: pp.id, amountCents: 1000, reason: "Partial", reduceAmountOwed: true, idempotencyKey: "p1" });
    await expect(refundPayment(db(), owner, { paymentId: pp.id, amountCents: 2500, reason: "Too much", reduceAmountOwed: true, idempotencyKey: "p2" })).rejects.toThrow(/up to \$20/i);
    await refundPayment(db(), owner, { paymentId: w.id, amountCents: 3000, reason: "All of it", reduceAmountOwed: true, idempotencyKey: "w1" });
    const s2 = await walletSummary(db(), f.family.id);
    // Play Pass value came back as Wallet credit; nothing returned to Play Pass.
    expect(s2).toMatchObject({ passCents: 0, creditCents: 4000 });
  });

  it("12 · duplicate renewal events add value once, and a failed renewal adds none (a repeated cancellation is check 6)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T20:00:00Z"));
    await db().insert(s.playPassPlans).values({ tier: "belong", name: "Belong", priceCents: 24000, allocationCents: 24000, minExperiences: 4, sortOrder: 3 });
    const f = await family("Dup");
    const { subscriptionId } = await startSignup(db(), ctx(f), { tier: "belong", acceptTerms: true, baseUrl: "http://test" });
    const [sub] = await db().select().from(s.playPassSubscriptions).where(eq(s.playPassSubscriptions.id, subscriptionId));
    await processEvent(db(), "test", { id: evt(), type: "membership.checkout_completed", checkoutRef: sub.checkoutRef!, customerRef: "tcus", subscriptionRef: `tsub_${sub.id}`, localId: sub.id });
    const paid = { type: "membership.invoice_paid" as const, invoiceRef: `tin_dup_${sub.id}`, subscriptionRef: `tsub_${sub.id}`, localId: sub.id, amountCents: 24000, reason: "initial" as const, chargeRef: "tpi_dup" };
    await processEvent(db(), "test", { id: evt(), ...paid });
    await processEvent(db(), "test", { id: evt(), ...paid }); // the provider sends it again
    // A failed renewal adds nothing.
    await processEvent(db(), "test", { id: evt(), type: "membership.invoice_failed", invoiceRef: `tin_fail_${sub.id}`, subscriptionRef: `tsub_${sub.id}`, localId: sub.id, amountCents: 24000, reason: "Card declined" });
    expect((await walletSummary(db(), f.family.id)).passCents).toBe(24000);
  });
});

describe("Program eligibility, on the server", () => {
  it("9 · Circle balance pays for Yalla Flex, Yalla Wallet credit doesn't, and neither pays Club Yalla dues or a stray line", async () => {
    const f = await family("NoFlex");
    await wallet(f.family.id, 50000);
    await pass(f.family.id, 50000);
    const fl = await flex();
    const sess = await session(fl.id, {}, 10);
    const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }], { wallet: true, playPass: true });
    expect(r.card).toBeNull();
    expect((await pays(r.invoice.id)).map((p) => [p.method, p.amountCents])).toEqual([["play_pass", 15000]]);
    // Direct calls are refused the same way.
    const inv = await createInvoice(db(), owner, { familyId: f.family.id, description: "Flex", lines: [{ kind: "charge", description: "Flex day", unitCents: 15000, programId: fl.id }], applyWallet: false });
    expect(await payInvoiceFromWallet(db(), owner, { invoiceId: inv.id, idempotencyKey: "manip" })).toBe(0);
    const club = await program({ kind: "membership", name: "Club Yalla" });
    const clubInv = await createInvoice(db(), owner, { familyId: f.family.id, description: "Club", lines: [{ kind: "charge", description: "Club dues", unitCents: 90000, programId: club.id }], applyWallet: false });
    expect(await payInvoiceFromWallet(db(), owner, { invoiceId: clubInv.id, idempotencyKey: "club" })).toBe(0);
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ creditCents: 50000, passCents: 35000 });
  });

  it("10 · a mixed cart: Wallet credit on what it may pay for first, then Circle balance on everything, and reconciles", async () => {
    const f = await family("Mixed");
    await wallet(f.family.id, 3000);
    await pass(f.family.id, 5000);
    const c = await camp();
    const fl = await flex();
    const cs = await session(c.id, {}, 10);
    const fs = await session(fl.id, {}, 11);
    const r = await book(f.family.id, [
      { sessionId: cs.id, childId: f.children[0].id },
      { sessionId: fs.id, childId: f.children[0].id },
    ]);
    const campItem = r.items.find((i) => i.sessionId === cs.id)!;
    const ps = await pays(r.invoice.id);
    expect(ps.map((p) => [p.method, p.amountCents]).sort()).toEqual([
      ["card", 13000],
      ["play_pass", 5000],
      ["wallet", 3000],
    ]);
    const debits = await db().select().from(s.walletEntries).where(and(eq(s.walletEntries.invoiceId, r.invoice.id), eq(s.walletEntries.kind, "booking_debit")));
    // Yalla Wallet credit only on the camp day; Circle balance on the rest of camp, then Flex.
    expect(debits.filter((d) => d.account === "wallet").every((d) => d.bookingItemId === campItem.id)).toBe(true);
    expect((await invoiceTotals(db(), [r.invoice.id])).get(r.invoice.id)).toMatchObject({ total: 21000, walletApplied: 3000, playPassApplied: 5000, paid: 13000, balance: 0 });
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ creditCents: 0, passCents: 0 });
  });

  it("13 · two checkouts at once can't spend the same Wallet credit", async () => {
    const f = await family("Race");
    await wallet(f.family.id, 5000);
    const c = await camp();
    const a = await session(c.id, {}, 10);
    const b = await session(c.id, {}, 11);
    const h1 = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: a.id, childId: f.children[0].id }], source: "public", acknowledgePaperwork: true });
    const h2 = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: b.id, childId: f.children[0].id }], source: "public", acknowledgePaperwork: true });
    const { invoiceForBookingForTest } = await import("./play-pass-wallet-split.helpers");
    const [i1, i2] = await Promise.all([invoiceForBookingForTest(h1.booking.id), invoiceForBookingForTest(h2.booking.id)]);
    const [r1, r2] = await Promise.all([reserveForBooking(db(), h1.booking.id, i1, 6000), reserveForBooking(db(), h2.booking.id, i2, 6000)]);
    expect(r1 + r2).toBe(5000);
    expect((await walletSummary(db(), f.family.id)).creditCents).toBe(0);
  });
});

describe("Promotional credit: the only value that can expire", () => {
  it("14 · only eligible promotional value expires; paid and unknown-origin value survives the same job", async () => {
    const f = await family("Expiry");
    await pass(f.family.id, 1000, "2024-01-01");
    await wallet(f.family.id, 1500);
    await wallet(f.family.id, 700, { source: "legacy_unknown" });
    const promo = await wallet(f.family.id, 2000, { source: "promotional", promo: { basis: "Holiday", approvedBy: "Owner" } });
    await db().update(s.walletAllocations).set({ expiresOn: addDaysISO(todayLA(), -1) }).where(eq(s.walletAllocations.id, promo!.id));
    // Even a Play Pass grant with a stray date isn't touched: only the promotional policy expires.
    await db().update(s.walletAllocations).set({ expiresOn: "2025-01-01" }).where(and(eq(s.walletAllocations.familyId, f.family.id), eq(s.walletAllocations.account, "play_pass")));
    expect(await expireCredits(db())).toBe(1);
    expect(await walletSummary(db(), f.family.id)).toMatchObject({ passCents: 1000, creditCents: 2200, walletPromoCents: 0 });
  });

  it("15 · the 24-month clock restarts only on a successful Wallet redemption, and never moves earlier", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-10T20:00:00Z"));
    const f = await family("Clock");
    const promo = await wallet(f.family.id, 2000, { source: "promotional", promo: { basis: "Launch", approvedBy: "Owner" } });
    expect(promo!.expiresOn).toBe("2028-03-10");
    const deadline = async () => (await db().select().from(s.walletAllocations).where(eq(s.walletAllocations.id, promo!.id)))[0].expiresOn;
    // Adding more credit (or a new grant) doesn't reset an older grant's clock; the new grant gets its own 24 months.
    vi.setSystemTime(new Date("2026-06-01T20:00:00Z"));
    const later = await wallet(f.family.id, 500, { source: "promotional", promo: { basis: "Summer", approvedBy: "Owner" } });
    expect(await deadline()).toBe("2028-03-10");
    expect(later!.expiresOn).toBe("2028-06-01");
    // A checkout that doesn't finish isn't a redemption.
    const c = await camp();
    const sess = await session(c.id, {}, 30);
    const hold = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: sess.id, childId: f.children[0].id }], source: "public", acknowledgePaperwork: true });
    await startCheckout(db(), owner, hold.booking.id, { base: "http://test" });
    await expireHolds(db(), new Date(Date.now() + 3 * 3600_000));
    expect(await deadline()).toBe("2028-03-10");
    // A successful, nonzero Wallet redemption on September 5 moves the remaining promotional credit to 24 months later.
    vi.setSystemTime(new Date("2026-09-05T20:00:00Z"));
    const inv = await createInvoice(db(), owner, { familyId: f.family.id, description: "Camp", lines: [{ kind: "charge", description: "Camp day", unitCents: 1000, programId: c.id }] });
    expect((await invoiceTotals(db(), [inv.id])).get(inv.id)!.walletApplied).toBe(1000);
    expect(await deadline()).toBe(creditExpiry("2026-09-05"));
    expect((await db().select().from(s.walletAllocations).where(eq(s.walletAllocations.id, later!.id)))[0].expiresOn).toBe("2028-09-05");
  });

  it("16 · the countdown and amounts are right at 60, 42, 30, 8, 1 and 0 days", async () => {
    const today = "2026-11-29";
    for (const [d, text] of [
      [60, "60 days"],
      [42, "42 days"],
      [30, "30 days"],
      [8, "8 days"],
      [1, "1 day"],
      [0, "expires today"],
    ] as const)
      expect(countdown(addDaysISO(today, d), today)).toBe(text);
    const f = await family("Count");
    await wallet(f.family.id, 14000);
    const a = await wallet(f.family.id, 6000, { source: "promotional", promo: { basis: "A", approvedBy: "Owner" } });
    const b = await wallet(f.family.id, 1500, { source: "promotional", promo: { basis: "B", approvedBy: "Owner" } });
    await db().update(s.walletAllocations).set({ expiresOn: addDaysISO(todayLA(), 60) }).where(eq(s.walletAllocations.id, a!.id));
    await db().update(s.walletAllocations).set({ expiresOn: addDaysISO(todayLA(), 200) }).where(eq(s.walletAllocations.id, b!.id));
    const w = await walletSummary(db(), f.family.id);
    // Only the promotional $60 is attached to the nearest date; the other date is separate; $140 never expires.
    expect(w.promoExpiries).toEqual([
      { expiresOn: addDaysISO(todayLA(), 60), cents: 6000 },
      { expiresOn: addDaysISO(todayLA(), 200), cents: 1500 },
    ]);
    expect(w).toMatchObject({ creditCents: 21500, walletPromoCents: 7500, walletPaidCents: 14000 });
  });

  it("17 · reminders go once per deadline and threshold, name only the promotional amount, and stop for spent or non-expiring credit", async () => {
    const f = await family("Remind");
    await wallet(f.family.id, 14000); // never expires: no reminder
    const promo = await wallet(f.family.id, 6000, { source: "promotional", promo: { basis: "A", approvedBy: "Owner" } });
    const at = async (days: number) => db().update(s.walletAllocations).set({ expiresOn: addDaysISO(todayLA(), days) }).where(eq(s.walletAllocations.id, promo!.id));
    const sent = () => db().select().from(s.messages).where(eq(s.messages.templateKey, "wallet_promo_expiry"));
    await at(90);
    expect(await sendPromoExpiryReminders(db(), { baseUrl: "http://test" })).toBe(0);
    await at(60);
    expect(await sendPromoExpiryReminders(db(), { baseUrl: "http://test" })).toBe(1);
    expect(await sendPromoExpiryReminders(db(), { baseUrl: "http://test" })).toBe(0);
    const [m] = await sent();
    expect(m.body).toContain("$60.00 of promotional credit");
    expect(m.body).toContain("The rest of your Yalla Wallet ($140) is not promotional credit");
    expect(m.body).not.toContain("Flex");
    await at(30);
    expect(await sendPromoExpiryReminders(db(), { baseUrl: "http://test" })).toBe(1);
    // Spent: nothing more to remind about.
    await db().insert(s.walletEntries).values({ familyId: f.family.id, allocationId: promo!.id, account: "wallet", kind: "adjustment", amountCents: -6000, note: "spent", createdBy: "test", idempotencyKey: `spent:${promo!.id}` });
    await at(29);
    expect(await sendPromoExpiryReminders(db(), { baseUrl: "http://test" })).toBe(0);
    expect(await sent()).toHaveLength(2);
  });
});

describe("Corrections and the audit", () => {
  it("18 · a label-only correction for a $45 Wallet invoice changes no balance or amount charged", async () => {
    const p = await immersive();
    const sess = await session(p.id, {}, 20);
    const f = await family("Label");
    await wallet(f.family.id, 11200);
    const r = await book(f.family.id, [{ sessionId: sess.id, childId: f.children[0].id }]);
    const before = { w: await walletSummary(db(), f.family.id), pays: await pays(r.invoice.id), t: (await invoiceTotals(db(), [r.invoice.id])).get(r.invoice.id) };
    // Rendering the corrected invoice (labels derived from the ledger) moves no money.
    const pdf = await invoicePdf(db(), r.invoice.id);
    expect(pdf?.bytes.length).toBeGreaterThan(1000);
    expect(await walletSummary(db(), f.family.id)).toEqual(before.w);
    expect(await pays(r.invoice.id)).toEqual(before.pays);
    expect((await invoiceTotals(db(), [r.invoice.id])).get(r.invoice.id)).toEqual(before.t);
    expect((await balanceSources(db(), [r.invoice.id])).byInvoice.get(r.invoice.id)).toEqual({ wallet: 4500, playPass: 0 });
  });

  it("20 · no Play Pass expiration rule remains: the review-only rollover setting is gone and the expiry job never touches Play Pass", async () => {
    expect(Object.keys(POLICIES)).not.toContain("playpass.rollover");
    expect(Object.keys(POLICIES)).not.toContain("playpass.restoreOnFamilyCancel");
    const f = await family("Rule");
    const g = await pass(f.family.id, 5000, "2020-01-01");
    await db().update(s.walletAllocations).set({ expiresOn: "2021-01-01" }).where(eq(s.walletAllocations.id, g!.id));
    expect(await expireCredits(db())).toBe(0);
    expect((await walletSummary(db(), f.family.id)).passCents).toBe(5000);
  });
});
