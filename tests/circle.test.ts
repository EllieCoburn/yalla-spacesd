/**
 * Yalla Circle: monthly funding split into the family's contribution and Yalla's complimentary credit, Circle
 * credit spent first, admin-configured eligibility (including Yalla Flex), and the member saving on whatever the
 * balance doesn't cover. Synthetic families, the test payment provider and captured email only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, like } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import type { GuardianContext } from "@/lib/family-auth";
import { createHold, startCheckout } from "@/lib/ops/bookings";
import { invoiceTotals } from "@/lib/ops/billing";
import { setSettingValue } from "@/lib/ops/settings";
import { processEvent } from "@/lib/payments/webhooks";
import { reverseMembershipCharge, startSignup } from "@/lib/playpass/membership";
import { openGrants, walletSummary } from "@/lib/playpass/wallet";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);
afterEach(() => vi.useRealTimers());

let n = 0;
const evt = () => `evt_circle_${++n}_${Math.random().toString(36).slice(2, 6)}`;

async function circlePlans() {
  const rows = await db()
    .insert(s.playPassPlans)
    .values([
      { tier: "circle-250", name: "Circle 250", priceCents: 25000, allocationCents: 27000, minExperiences: 0, sortOrder: 1 },
      { tier: "circle-500", name: "Circle 500", priceCents: 50000, allocationCents: 55000, minExperiences: 0, sortOrder: 2 },
      { tier: "circle-900", name: "Circle 900", priceCents: 90000, allocationCents: 100000, minExperiences: 0, sortOrder: 3, badge: "Best value" },
    ])
    .returning();
  return Object.fromEntries(rows.map((r) => [r.tier, r]));
}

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

/** Join on the 1st (a full month) through the real signup and a verified test webhook. */
async function join(f: Awaited<ReturnType<typeof family>>, tier: string) {
  const { subscriptionId } = await startSignup(db(), ctx(f), { tier, acceptTerms: true, baseUrl: "http://test" });
  const [sub] = await db().select().from(s.playPassSubscriptions).where(eq(s.playPassSubscriptions.id, subscriptionId));
  await processEvent(db(), "test", { id: evt(), type: "membership.checkout_completed", checkoutRef: sub.checkoutRef!, customerRef: "tcus_c", subscriptionRef: `tsub_${sub.id}`, localId: sub.id });
  await processEvent(db(), "test", {
    id: evt(),
    type: "membership.invoice_paid",
    invoiceRef: `tin_${sub.id}`,
    subscriptionRef: `tsub_${sub.id}`,
    localId: sub.id,
    amountCents: sub.initialChargeCents,
    reason: "initial",
    chargeRef: `tch_${sub.id}`,
  });
  return (await db().select().from(s.playPassSubscriptions).where(eq(s.playPassSubscriptions.id, subscriptionId)))[0];
}

/** Hold and start checkout; returns the invoice and what the card would be asked for. */
async function checkout(familyId: string, items: { sessionId: string; childId: string }[]) {
  const hold = await createHold(db(), owner, { familyId, items, source: "public", acknowledgePaperwork: true });
  const out = await startCheckout(db(), owner, hold.booking.id, { base: "http://test" });
  const [inv] = await db().select().from(s.invoices).where(eq(s.invoices.bookingId, hold.booking.id));
  const [card] = await db().select().from(s.payments).where(and(eq(s.payments.invoiceId, inv.id), eq(s.payments.method, "card")));
  const savings = await db().select().from(s.invoiceLines).where(and(eq(s.invoiceLines.invoiceId, inv.id), like(s.invoiceLines.description, "Circle member savings%")));
  return { booking: hold.booking, invoice: inv, card: card ?? null, free: out.free, savings: savings.reduce((t, l) => t - l.amountCents, 0) };
}

const flex = (priceCents = 16000, circle = true) => program({ kind: "drop_in", name: "Yalla Flex", priceCents, playPassEligible: circle, walletRedemptionAllowed: circle });

describe("Circle funding", () => {
  it("adds the contribution and Yalla's Circle credit as two grants, Circle credit spent first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-01T18:00:00Z"));
    await circlePlans();
    const f = await family("Rivera");
    await join(f, "circle-500");
    const grants = await openGrants(db(), f.family.id, "play_pass");
    expect(grants.map((g) => [g.source, g.paidOrigin, g.left])).toEqual([
      ["membership_bonus", false, 5000],
      ["membership_payment", true, 50000],
    ]);
    expect((await walletSummary(db(), f.family.id)).passCents).toBe(55000);
  });

  it("each tier funds its advertised monthly credit", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-01T18:00:00Z"));
    await circlePlans();
    for (const [tier, total] of [
      ["circle-250", 27000],
      ["circle-500", 55000],
      ["circle-900", 100000],
    ] as const) {
      const f = await family(tier);
      await join(f, tier);
      expect((await walletSummary(db(), f.family.id)).passCents).toBe(total);
    }
  });

  it("a refunded membership payment takes back the same share of both grants, once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-01T18:00:00Z"));
    await circlePlans();
    const f = await family("Refund");
    const sub = await join(f, "circle-500");
    await reverseMembershipCharge(db(), { paymentRef: `tch_${sub.id}`, refundedTotalCents: 25000, kind: "refund" });
    await reverseMembershipCharge(db(), { paymentRef: `tch_${sub.id}`, refundedTotalCents: 25000, kind: "refund" });
    expect((await walletSummary(db(), f.family.id)).passCents).toBe(27500);
  });
});

describe("Circle checkout", () => {
  async function member(tier = "circle-250") {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-03-01T18:00:00Z"));
    await circlePlans();
    const f = await family("Member", [
      { first: "Ada", birth: "2024-06-01" },
      { first: "Ben", birth: "2024-06-01" },
    ]);
    await join(f, tier);
    vi.useRealTimers();
    return f;
  }

  it("matches the worked example: $320 of Flex, $270 from the balance, 5% off the $50 left, $47.50 due", async () => {
    const f = await member("circle-250");
    const p = await flex(16000);
    const a = await session(p.id, { capacity: 4 }, 7);
    const b = await session(p.id, { capacity: 4 }, 8);
    const r = await checkout(f.family.id, [
      { sessionId: a.id, childId: f.children[0].id },
      { sessionId: b.id, childId: f.children[0].id },
    ]);
    expect(r.savings).toBe(250);
    expect(r.card?.amountCents).toBe(4750);
    const t = (await invoiceTotals(db(), [r.invoice.id])).get(r.invoice.id)!;
    expect(t.charges).toBe(32000);
  });

  it("no member saving on a booking the balance covers in full", async () => {
    const f = await member("circle-500");
    const p = await flex(16000);
    const a = await session(p.id, { capacity: 4 });
    const r = await checkout(f.family.id, [{ sessionId: a.id, childId: f.children[0].id }]);
    expect(r.free).toBe(true);
    expect(r.savings).toBe(0);
    expect((await walletSummary(db(), f.family.id)).passCents).toBe(55000 - 16000);
  });

  it("Circle balance can't pay for a program an administrator hasn't made eligible, and gives no saving there", async () => {
    const f = await member("circle-500");
    const p = await flex(16000, false);
    const a = await session(p.id, { capacity: 4 });
    const r = await checkout(f.family.id, [{ sessionId: a.id, childId: f.children[0].id }]);
    expect(r.card?.amountCents).toBe(16000);
    expect(r.savings).toBe(0);
  });

  it("a session override makes one otherwise-ineligible session eligible", async () => {
    const f = await member("circle-500");
    const p = await flex(16000, false);
    const a = await session(p.id, { capacity: 4, playPassEligible: true });
    const r = await checkout(f.family.id, [{ sessionId: a.id, childId: f.children[0].id }]);
    expect(r.free).toBe(true);
  });

  it("families without an active membership never get the member saving", async () => {
    const f = await family("Guest");
    const p = await flex(16000);
    const a = await session(p.id, { capacity: 4 });
    const r = await checkout(f.family.id, [{ sessionId: a.id, childId: f.children[0].id }]);
    expect(r.savings).toBe(0);
    expect(r.card?.amountCents).toBe(16000);
  });

  it("siblings share one balance across children", async () => {
    const f = await member("circle-250");
    const p = await flex(8000);
    const a = await session(p.id, { capacity: 4 });
    const r = await checkout(f.family.id, [
      { sessionId: a.id, childId: f.children[0].id },
      { sessionId: a.id, childId: f.children[1].id },
    ]);
    expect(r.free).toBe(true);
    expect((await walletSummary(db(), f.family.id)).passCents).toBe(27000 - 16000);
  });

  it("doesn't stack with a sibling discount unless Settings allows it", async () => {
    const f = await member("circle-250");
    await setSettingValue(db(), "billing.siblingDiscountPercent", 10, owner);
    await setSettingValue(db(), "playpass.siblingDiscountWithWallet", true, owner);
    const p = await flex(20000);
    const a = await session(p.id, { capacity: 4 });
    const r = await checkout(f.family.id, [
      { sessionId: a.id, childId: f.children[0].id },
      { sessionId: a.id, childId: f.children[1].id },
    ]);
    // $400 less a $20 sibling discount on the second child = $380; $270 from the balance. The first child's item
    // has no other discount, so only the uncovered part of it gets the saving.
    const lines = await db().select().from(s.invoiceLines).where(eq(s.invoiceLines.invoiceId, r.invoice.id));
    const savingItems = lines.filter((l) => l.description.startsWith("Circle member savings")).map((l) => l.bookingItemId);
    const siblingItems = lines.filter((l) => l.description.startsWith("Sibling discount")).map((l) => l.bookingItemId);
    expect(savingItems.some((id) => siblingItems.includes(id))).toBe(false);
  });

  it("a retried checkout works the saving out again rather than adding it twice", async () => {
    const f = await member("circle-250");
    const p = await flex(16000);
    const a = await session(p.id, { capacity: 4 }, 7);
    const b = await session(p.id, { capacity: 4 }, 8);
    const r = await checkout(f.family.id, [
      { sessionId: a.id, childId: f.children[0].id },
      { sessionId: b.id, childId: f.children[0].id },
    ]);
    await startCheckout(db(), owner, r.booking.id, { base: "http://test" });
    const t = (await invoiceTotals(db(), [r.invoice.id])).get(r.invoice.id)!;
    expect(t.discounts).toBe(-250);
  });
});
