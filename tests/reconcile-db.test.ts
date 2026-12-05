/**
 * The cancellation engine against real paid bookings: sibling discounts re-worked when one child cancels, what each
 * cancellation returns to the Yalla Wallet, late cancellations, repeats, two at once, and the invoice afterwards.
 * Every credit here is a test-database credit, never a live one.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import type { GuardianContext } from "@/lib/family-auth";
import { createHold, startCheckout } from "@/lib/ops/bookings";
import { familyCancelItem, previewFamilyCancel } from "@/lib/ops/public-booking";
import { applyReconciliation, previewReconciliation, reconciliationReviews, resolveReconciliationReview } from "@/lib/ops/reconcile";
import { cancelBooking } from "@/lib/ops/bookings";
import { staffCancelBooking, staffCancelPreview } from "@/lib/ops/yalla-cancellations";
import { checkIn, markAbsent } from "@/lib/ops/attendance";
import { invoiceTotals } from "@/lib/ops/billing";
import { processEvent } from "@/lib/payments/webhooks";
import { walletSummary } from "@/lib/circle/wallet";
import { addDaysISO, todayLA } from "@/lib/time";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);

let n = 0;
const evt = () => `evt_rc_${++n}_${Math.random().toString(36).slice(2, 6)}`;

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

/** Leo (older) and Mila, booked together and paid by card. */
async function siblings(days: number[] = [10], opts: { kind?: "camp" | "drop_in"; pay?: boolean } = {}) {
  const p = await program({ kind: opts.kind ?? "camp", priceCents: 16000 });
  const sessions: (typeof s.sessions.$inferSelect)[] = [];
  for (const d of days) sessions.push(await session(p.id, { capacity: 8 }, d, "09:00", "15:00"));
  const f = await family("Rivera", [
    { first: "Leo", birth: addDaysISO(todayLA(), -365 * 5) },
    { first: "Mila", birth: addDaysISO(todayLA(), -365 * 3) },
  ]);
  const [leo, mila] = f.children;
  const items = sessions.flatMap((x) => [
    { sessionId: x.id, childId: leo.id },
    { sessionId: x.id, childId: mila.id },
  ]);
  const hold = await createHold(db(), owner, { familyId: f.family.id, items, source: "public", acknowledgePaperwork: true });
  await startCheckout(db(), owner, hold.booking.id, { base: "http://test" });
  const [inv] = await db().select().from(s.invoices).where(eq(s.invoices.bookingId, hold.booking.id));
  const [card] = await db().select().from(s.payments).where(and(eq(s.payments.invoiceId, inv.id), eq(s.payments.method, "card")));
  if (opts.pay !== false) await processEvent(db(), "test", { id: evt(), type: "payment.succeeded", checkoutRef: card.checkoutRef!, providerRef: `tpi_${card.id}`, amountCents: card.amountCents });
  const rows = await db().select().from(s.bookingItems).where(eq(s.bookingItems.bookingId, hold.booking.id));
  const item = (child: string, day = 0) => rows.find((r) => r.childId === child && r.sessionId === sessions[day].id)!;
  return { f, g: ctx(f), booking: hold.booking, invoice: inv, card, sessions, leo: (d = 0) => item(leo.id, d), mila: (d = 0) => item(mila.id, d) };
}

const wallet = async (familyId: string) => (await walletSummary(db(), familyId)).creditCents;

describe("Sibling reconciliation through the family portal", () => {
  it("charges $304 for Leo and Mila together (Mila gets the 10% sibling discount)", async () => {
    const x = await siblings();
    expect(x.card.amountCents).toBe(30400);
  });

  it("Scenario A: Mila cancels, $144 returns and Leo stays at $160", async () => {
    const x = await siblings();
    const r = await familyCancelItem(db(), x.g, x.mila().id);
    expect(r.credited).toBe(14400);
    expect(await wallet(x.f.family.id)).toBe(14400);
  });

  it("Scenario B: Leo cancels, $144 returns because Mila now pays full price", async () => {
    const x = await siblings();
    const p = await previewFamilyCancel(db(), x.g, x.leo().id);
    expect(p.creditCents).toBe(14400);
    expect(p.siblings).toEqual([expect.objectContaining({ child: "Mila", changeCents: 1600 })]);
    const r = await familyCancelItem(db(), x.g, x.leo().id, new Date(), { expectedCreditCents: p.creditCents });
    expect(r.credited).toBe(14400);
    expect(r.summary).toMatch(/Mila will still be joining us/);
    expect(await wallet(x.f.family.id)).toBe(14400);
  });

  it("Scenarios C and D: both cancel, in either order, and $304 comes back in total", async () => {
    for (const order of [
      ["leo", "mila"],
      ["mila", "leo"],
    ] as const) {
      await reset();
      const x = await siblings();
      const a = await familyCancelItem(db(), x.g, x[order[0]]().id);
      const b = await familyCancelItem(db(), x.g, x[order[1]]().id);
      expect(a.credited + b.credited).toBe(30400);
      expect(await wallet(x.f.family.id)).toBe(30400);
    }
  });

  it("groups siblings per day: Leo cancels Monday only and $144 returns", async () => {
    const x = await siblings([10, 11]);
    expect(x.card.amountCents).toBe(60800);
    const r = await familyCancelItem(db(), x.g, x.leo(0).id);
    expect(r.credited).toBe(14400);
    const r2 = await familyCancelItem(db(), x.g, x.leo(1).id);
    expect(r2.credited).toBe(14400);
    expect(await wallet(x.f.family.id)).toBe(28800);
  });

  it("returns nothing for a late cancellation, and the payment for the other child stays whole", async () => {
    const x = await siblings([2]);
    // 20 hours before it starts is inside the 24-hour window.
    const start = x.sessions[0].startsAt;
    const late = new Date(start.getTime() - 20 * 3600_000);
    const r = await familyCancelItem(db(), x.g, x.leo().id, late);
    expect(r.credited).toBe(0);
    expect(r.late).toBe(true);
    const t = (await invoiceTotals(db(), [x.invoice.id])).get(x.invoice.id)!;
    expect(t.balance).toBe(0);
    expect(t.paid).toBe(30400);
    // Mila is still coming. If she then cancels on time, $144 comes back: the forfeited booking keeps $160 at full price.
    const early = await familyCancelItem(db(), x.g, x.mila().id, new Date(start.getTime() - 30 * 3600_000));
    expect(early.credited).toBe(14400);
  });

  it("treats a second click as the same cancellation", async () => {
    const x = await siblings();
    const first = await familyCancelItem(db(), x.g, x.mila().id);
    const again = await familyCancelItem(db(), x.g, x.mila().id);
    expect(first.credited).toBe(14400);
    expect(again.duplicate).toBe(true);
    expect(await wallet(x.f.family.id)).toBe(14400);
  });

  it("asks the family to confirm again when the amount changed after they looked", async () => {
    const x = await siblings();
    const p = await previewFamilyCancel(db(), x.g, x.leo().id);
    await familyCancelItem(db(), x.g, x.mila().id);
    await expect(familyCancelItem(db(), x.g, x.leo().id, new Date(), { expectedCreditCents: p.creditCents })).rejects.toMatchObject({ code: "amount_changed" });
    const r = await familyCancelItem(db(), x.g, x.leo().id);
    expect(r.credited).toBe(16000);
  });

  it("comes out the same when both siblings are cancelled at the same moment", async () => {
    const x = await siblings();
    const rs = await Promise.all([familyCancelItem(db(), x.g, x.leo().id), familyCancelItem(db(), x.g, x.mila().id)]);
    expect(rs[0].credited + rs[1].credited).toBe(30400);
    expect(await wallet(x.f.family.id)).toBe(30400);
  });

  it("returns nothing when nothing was paid", async () => {
    const x = await siblings([10], { pay: false });
    const p = await previewReconciliation(db(), x.booking.id, [{ itemId: x.leo().id, outcome: "released" }]);
    expect(p.creditCents).toBe(0);
  });

  it("keeps the card receipt and records the wallet return, never a card refund", async () => {
    const x = await siblings();
    await familyCancelItem(db(), x.g, x.leo().id);
    const [pay] = await db().select().from(s.payments).where(eq(s.payments.id, x.card.id));
    expect(pay.status).toBe("succeeded");
    const refunds = await db().select().from(s.refunds).where(eq(s.refunds.paymentId, x.card.id));
    expect(refunds.every((r) => r.providerRef === "yalla_wallet")).toBe(true);
    const lines = await db().select().from(s.invoiceLines).where(eq(s.invoiceLines.invoiceId, x.invoice.id));
    expect(lines.filter((l) => l.discountType === "sibling")).toHaveLength(1); // the original discount is never rewritten
    expect(lines.some((l) => l.reconciliationId)).toBe(true);
    const recs = await db().select().from(s.bookingReconciliations).where(eq(s.bookingReconciliations.bookingId, x.booking.id));
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ status: "applied", creditCents: 14400, owedBeforeCents: 30400, owedAfterCents: 16000 });
  });
});

describe("Admin exceptions and no-shows", () => {
  it("a no-show keeps the payment, and an approved illness exception later returns $144", async () => {
    const x = await siblings();
    await applyReconciliation(db(), owner, { bookingId: x.booking.id, changes: [{ itemId: x.leo().id, outcome: "forfeited" }], kind: "no_show", reason: "Marked absent", idempotencyKey: `t-ns`, attendance: "no_show" });
    expect(await wallet(x.f.family.id)).toBe(0);
    const r = await applyReconciliation(db(), owner, { bookingId: x.booking.id, changes: [{ itemId: x.leo().id, outcome: "released" }], kind: "exception", reason: "Leo was ill (doctor's note)", idempotencyKey: `t-ex` });
    expect(r.creditCents).toBe(14400);
    expect(await wallet(x.f.family.id)).toBe(14400);
  });
});

describe("Staff cancellations", () => {
  it("family cancelled in time: the same $144 as the portal, with the preview matching", async () => {
    const x = await siblings();
    const p = await staffCancelPreview(db(), x.booking.id, [x.leo().id]);
    expect(p!.family_policy.creditCents).toBe(14400);
    expect(p!.family_courtesy.creditCents).toBe(14400);
    expect(p!.family_none.creditCents).toBe(0);
    expect(p!.yallaOfferCents).toBe(16000);
    const r = await staffCancelBooking(db(), owner, { bookingId: x.booking.id, itemIds: [x.leo().id], reason: "Called us", notify: false, mode: "family_policy" });
    expect(r.credited).toBe(14400);
    expect(await wallet(x.f.family.id)).toBe(14400);
  });

  it("courtesy credit for a late cancellation follows the same sibling rule", async () => {
    const x = await siblings([2]);
    const late = new Date(x.sessions[0].startsAt.getTime() - 3 * 3600_000);
    const r = await staffCancelBooking(db(), owner, { bookingId: x.booking.id, itemIds: [x.mila().id], reason: "Mila has a fever", notify: false, mode: "family_courtesy", now: late });
    expect(r.credited).toBe(14400);
  });

  it("Yalla cancelling offers what was actually paid after discounts, never the list price", async () => {
    const x = await siblings();
    const r = await staffCancelBooking(db(), owner, { bookingId: x.booking.id, itemIds: [x.mila().id], reason: "Staff shortage", notify: false, mode: "yalla" });
    expect(r.offered).toBe(14400);
    expect(r.credited).toBe(0);
  });

  it("no longer lets a paid booking be cancelled around the engine", async () => {
    const x = await siblings();
    await expect(cancelBooking(db(), owner, { bookingId: x.booking.id, reason: "x", notify: false })).rejects.toThrow(/paid for/);
  });
});

describe("Exceptions, attendance and review", () => {
  it("a late cancellation keeps the payment until an admin approves an exception for it", async () => {
    const x = await siblings([2]);
    const late = new Date(x.sessions[0].startsAt.getTime() - 5 * 3600_000);
    await familyCancelItem(db(), x.g, x.leo().id, late);
    expect(await wallet(x.f.family.id)).toBe(0);
    const r = await applyReconciliation(db(), owner, { bookingId: x.booking.id, changes: [{ itemId: x.leo().id, outcome: "released" }], kind: "exception", reason: "Leo was ill", idempotencyKey: "t-late-ex" });
    expect(r.creditCents).toBe(14400);
    const [item] = await db().select().from(s.bookingItems).where(eq(s.bookingItems.id, x.leo().id));
    expect(item.financialOutcome).toBe("released");
  });

  it("marking a sibling absent neither credits nor charges, and checking them in puts it back", async () => {
    const x = await siblings([3]);
    await markAbsent(db(), owner, { sessionId: x.sessions[0].id, childId: x.leo().childId! });
    let [leo] = await db().select().from(s.bookingItems).where(eq(s.bookingItems.id, x.leo().id));
    expect(leo.financialOutcome).toBe("forfeited");
    expect(await wallet(x.f.family.id)).toBe(0);
    const t = (await invoiceTotals(db(), [x.invoice.id])).get(x.invoice.id)!;
    expect(t.balance).toBe(0);
    await checkIn(db(), owner, { sessionId: x.sessions[0].id, childId: x.leo().childId! });
    [leo] = await db().select().from(s.bookingItems).where(eq(s.bookingItems.id, x.leo().id));
    expect(leo.financialOutcome).toBeNull();
    expect((await invoiceTotals(db(), [x.invoice.id])).get(x.invoice.id)!.balance).toBe(0);
  });

  it("a disputed payment goes to review: the spot is released, nothing is credited, and an admin settles it", async () => {
    const x = await siblings();
    await db().update(s.payments).set({ disputeStatus: "needs_response" }).where(eq(s.payments.id, x.card.id));
    const r = await familyCancelItem(db(), x.g, x.leo().id);
    expect(r.review).toBe(true);
    expect(r.credited).toBe(0);
    const [leo] = await db().select().from(s.bookingItems).where(eq(s.bookingItems.id, x.leo().id));
    expect(leo.status).toBe("cancelled");
    const queue = await reconciliationReviews(db());
    expect(queue).toHaveLength(1);
    // Retrying while it's still disputed keeps it open.
    expect((await resolveReconciliationReview(db(), owner, { id: queue[0].r.id, action: "retry", note: "check" })).resolved).toBe(false);
    await db().update(s.payments).set({ disputeStatus: "won" }).where(eq(s.payments.id, x.card.id));
    const done = await resolveReconciliationReview(db(), owner, { id: queue[0].r.id, action: "retry", note: "Dispute won" });
    expect(done).toMatchObject({ resolved: true, creditCents: 14400 });
    expect(await wallet(x.f.family.id)).toBe(14400);
    expect(await reconciliationReviews(db())).toHaveLength(0);
  });

  it("an admin can settle a review with their own amount, capped at what's left to return", async () => {
    const x = await siblings();
    await db().update(s.payments).set({ disputeStatus: "needs_response" }).where(eq(s.payments.id, x.card.id));
    await familyCancelItem(db(), x.g, x.mila().id);
    const [q] = await reconciliationReviews(db());
    await expect(resolveReconciliationReview(db(), owner, { id: q.r.id, action: "settle", creditCents: 99999, note: "too much" })).rejects.toThrow(/left to return/);
    const r = await resolveReconciliationReview(db(), owner, { id: q.r.id, action: "settle", creditCents: 10000, note: "Agreed with the family" });
    expect(r).toMatchObject({ resolved: true, creditCents: 10000 });
    expect(await wallet(x.f.family.id)).toBe(10000);
    const [mila] = await db().select().from(s.bookingItems).where(eq(s.bookingItems.id, x.mila().id));
    expect(mila.financialOutcome).toBe("settled");
    // A second resolve does nothing.
    expect((await resolveReconciliationReview(db(), owner, { id: q.r.id, action: "settle", creditCents: 10000, note: "again" })).creditCents).toBe(0);
    expect(await wallet(x.f.family.id)).toBe(10000);
  });

  it("explains the sibling adjustment in the Yalla Wallet history", async () => {
    const x = await siblings();
    await familyCancelItem(db(), x.g, x.leo().id);
    const grants = await db().select().from(s.walletAllocations).where(eq(s.walletAllocations.familyId, x.f.family.id));
    const notes = JSON.stringify(grants);
    expect(notes).toMatch(/Includes a \$16\.00 sibling discount adjustment to Mila’s remaining booking/);
  });
});
