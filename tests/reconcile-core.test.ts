/**
 * The cancellation engine's arithmetic, without a database: every worked example from the refund policy, plus
 * randomized families checked against the financial invariants.
 */
import { describe, expect, it } from "vitest";
import { planReconciliation, type CoreItem, type CoreLine, type Outcome } from "@/lib/billing/reconcile-core";

/* ── A tiny simulated booking: items, invoice lines and money collected, changed the way the engine applies it ── */

type Kid = { name: string; price: number; sibling?: number; date?: string; extra?: number; coupon?: number; program?: string };

let seq = 0;
function booking(kids: Kid[], opts: { paid?: number; sharedLines?: { amount: number; description: string; discountType?: string }[] } = {}) {
  const items: CoreItem[] = [];
  const lines: CoreLine[] = [];
  for (const k of kids) {
    const id = `i${String(++seq).padStart(4, "0")}`;
    items.push({ id, childId: `c-${k.name}`, childName: k.name, programId: k.program ?? "flex", siblingEligible: true, familyRate: false, localDate: k.date ?? "2027-01-11", priceCents: k.price, movedFromItemId: null, status: "confirmed", attendance: "expected", financialOutcome: null });
    lines.push(line(id, "charge", k.price));
    if (k.extra) lines.push(line(id, "charge", k.extra));
    if (k.sibling) lines.push({ ...line(id, "discount", -k.sibling), description: `Sibling discount (10%) · ${k.name}`, discountType: "sibling" });
    if (k.coupon) lines.push({ ...line(id, "discount", -k.coupon), description: "Promo", discountType: "admin" });
  }
  for (const s of opts.sharedLines ?? []) lines.push({ ...line(null, "discount", s.amount), description: s.description, discountType: s.discountType ?? null });
  const total = lines.reduce((s, l) => s + l.amountCents, 0);
  return { items, lines, collected: opts.paid ?? total, credited: 0 };
}
function line(itemId: string | null, kind: string, amount: number): CoreLine {
  return { id: `l${++seq}`, invoiceId: "inv", kind, amountCents: amount, bookingItemId: itemId, discountType: null, description: kind, reconciliationId: null };
}
const id = (b: ReturnType<typeof booking>, name: string, date = "2027-01-11") => b.items.find((i) => i.childName === name && i.localDate === date)!.id;

/** Run one change and apply it as the engine does: settlement lines per item, the credit out of what was collected. */
function run(b: ReturnType<typeof booking>, changes: Record<string, Outcome>) {
  const plan = planReconciliation({ items: b.items, lines: b.lines, collectedCents: b.collected, changes: new Map(Object.entries(changes)) });
  if (plan.reviewReasons.length) throw new Error(plan.reviewReasons.join(" "));
  const rec = `r${++seq}`;
  for (const r of plan.items) if (r.finalCents !== r.currentCents) b.lines.push({ ...line(r.itemId, "adjustment", r.finalCents - r.currentCents), reconciliationId: rec });
  for (const [itemId, o] of Object.entries(changes)) {
    const it = b.items.find((i) => i.id === itemId)!;
    if (o === "released" || o === "yalla") it.status = it.status === "confirmed" && it.attendance === "absent" ? it.status : "cancelled";
    it.financialOutcome = o === "attending" ? null : o;
  }
  b.collected -= plan.creditCents;
  b.credited += plan.creditCents;
  return plan;
}
const owed = (b: ReturnType<typeof booking>) => b.lines.reduce((s, l) => s + l.amountCents, 0);
const finalOf = (plan: ReturnType<typeof run>, itemId: string) => plan.items.find((r) => r.itemId === itemId)!.finalCents;

describe("Standard cancellations return exactly what was paid", () => {
  it.each([
    [16000, 0, 16000],
    [16000, 1600, 14400],
    [20000, 4000, 16000],
    [8000, 800, 7200],
    [10000, 10000, 0],
  ])("retail %i, discount %i → credit %i", (retail, discount, credit) => {
    const b = booking([{ name: "Solo", price: retail, coupon: discount || undefined }]);
    expect(run(b, { [b.items[0].id]: "released" }).creditCents).toBe(credit);
  });

  it("cancels some days of a larger purchase line by line, never by averaging", () => {
    const b = booking([
      { name: "A", price: 16000, date: "2027-01-11" },
      { name: "A", price: 8000, date: "2027-01-12" },
      { name: "A", price: 16000, coupon: 1600, date: "2027-01-13" },
      { name: "A", price: 4500, date: "2027-01-16", program: "weekend" },
    ]);
    const plan = run(b, { [id(b, "A", "2027-01-13")]: "released", [id(b, "A", "2027-01-16")]: "released" });
    expect(plan.creditCents).toBe(18900);
    expect(owed(b)).toBe(24000);
  });
});

describe("Sibling discounts follow who is still coming", () => {
  const pair = () => booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 16000, sibling: 1600 }]);

  it("A: the discounted sibling cancels → $144", () => {
    const b = pair();
    const plan = run(b, { [id(b, "Mila")]: "released" });
    expect(plan.creditCents).toBe(14400);
    expect(finalOf(plan, id(b, "Leo"))).toBe(16000);
  });

  it("B: the full-price sibling cancels → $144, and Mila now pays full price", () => {
    const b = pair();
    const plan = run(b, { [id(b, "Leo")]: "released" });
    expect(plan.creditCents).toBe(14400);
    expect(finalOf(plan, id(b, "Mila"))).toBe(16000);
    expect(owed(b)).toBe(16000);
  });

  it("C: both cancel together → $304", () => {
    const b = pair();
    expect(run(b, { [id(b, "Leo")]: "released", [id(b, "Mila")]: "released" }).creditCents).toBe(30400);
  });

  it("D: both cancel one after the other → $304 in total, in either order", () => {
    for (const order of [["Leo", "Mila"], ["Mila", "Leo"]]) {
      const b = pair();
      const first = run(b, { [id(b, order[0])]: "released" }).creditCents;
      const second = run(b, { [id(b, order[1])]: "released" }).creditCents;
      expect(first).toBe(14400);
      expect(first + second).toBe(30400);
    }
  });

  it("a repeated request returns nothing more", () => {
    const b = pair();
    run(b, { [id(b, "Leo")]: "released" });
    expect(run(b, { [id(b, "Leo")]: "released" }).creditCents).toBe(0);
  });

  it("two shared days: Leo cancels Monday only → $144, Tuesday's discount stays", () => {
    const b = booking([
      { name: "Leo", price: 16000, date: "2027-01-11" },
      { name: "Mila", price: 16000, sibling: 1600, date: "2027-01-11" },
      { name: "Leo", price: 16000, date: "2027-01-12" },
      { name: "Mila", price: 16000, sibling: 1600, date: "2027-01-12" },
    ]);
    const plan = run(b, { [id(b, "Leo", "2027-01-11")]: "released" });
    expect(plan.creditCents).toBe(14400);
    expect(owed(b)).toBe(46400);
    expect(finalOf(plan, id(b, "Mila", "2027-01-12"))).toBe(14400);
    // Then Tuesday too: $288 in all, and both of Mila's days at full price.
    run(b, { [id(b, "Leo", "2027-01-12")]: "released" });
    expect(b.credited).toBe(28800);
    expect(owed(b)).toBe(32000);
  });

  it("different prices: full day $160 and half day $72 (of $80)", () => {
    const leoGoes = booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 8000, sibling: 800 }]);
    expect(run(leoGoes, { [id(leoGoes, "Leo")]: "released" }).creditCents).toBe(15200);
    const milaGoes = booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 8000, sibling: 800 }]);
    expect(run(milaGoes, { [id(milaGoes, "Mila")]: "released" }).creditCents).toBe(7200);
  });

  it("three siblings: one cancels → $144; two cancel → $288 and the last pays $160", () => {
    const b = booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 16000, sibling: 1600 }, { name: "Noah", price: 16000, sibling: 1600 }]);
    expect(run(b, { [id(b, "Leo")]: "released" }).creditCents).toBe(14400);
    expect(owed(b)).toBe(30400);
    run(b, { [id(b, "Mila")]: "released" });
    expect(b.credited).toBe(28800);
    expect(owed(b)).toBe(16000);
  });

  it("keeps an unrelated promotion when the sibling discount goes", () => {
    const b = booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 16000, sibling: 1600, coupon: 2000 }]);
    const plan = run(b, { [id(b, "Leo")]: "released" });
    expect(finalOf(plan, id(b, "Mila"))).toBe(14000);
    expect(plan.creditCents).toBe(16000 + 14400 - 2000 - 14000);
  });
});

describe("Late cancellations and no-shows", () => {
  const pair = () => booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 16000, sibling: 1600 }]);

  it("a no-show keeps the payment: Mila at $160, Leo's forfeit $144, nothing more charged", () => {
    const b = pair();
    const plan = run(b, { [id(b, "Leo")]: "forfeited" });
    expect(plan.creditCents).toBe(0);
    expect(finalOf(plan, id(b, "Mila"))).toBe(16000);
    expect(finalOf(plan, id(b, "Leo"))).toBe(14400);
    expect(owed(b)).toBe(30400);
  });

  it("an approved illness exception afterwards returns $144", () => {
    const b = pair();
    run(b, { [id(b, "Leo")]: "forfeited" });
    expect(run(b, { [id(b, "Leo")]: "released" }).creditCents).toBe(14400);
    expect(owed(b)).toBe(16000);
  });

  it("the pricier child no-shows: the family still pays the original total, never more", () => {
    const b = booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 8000, sibling: 800 }]);
    const plan = run(b, { [id(b, "Leo")]: "forfeited" });
    expect(plan.creditCents).toBe(0);
    expect(owed(b)).toBe(23200);
    expect(finalOf(plan, id(b, "Mila"))).toBe(8000);
  });

  it("mixed: one in time, one late, one attends", () => {
    const b = booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 16000, sibling: 1600 }, { name: "Noah", price: 16000, sibling: 1600 }]);
    run(b, { [id(b, "Leo")]: "released" });
    run(b, { [id(b, "Noah")]: "forfeited" });
    expect(b.credited).toBe(14400);
    expect(owed(b)).toBe(30400);
  });
});

describe("Partial payment", () => {
  it("never returns money that wasn't collected, and lowers what's still owed", () => {
    const b = booking([{ name: "Leo", price: 16000 }, { name: "Mila", price: 16000, sibling: 1600 }], { paid: 10000 });
    const plan = run(b, { [id(b, "Leo")]: "released" });
    expect(plan.creditCents).toBe(0);
    expect(owed(b)).toBe(16000);
  });
  it("an unpaid booking cancelled returns nothing", () => {
    const b = booking([{ name: "Solo", price: 16000 }], { paid: 0 });
    expect(run(b, { [b.items[0].id]: "released" }).creditCents).toBe(0);
  });
});

/* ── Randomized families: the invariants hold whatever the order ── */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe("Randomized families", () => {
  it("order never changes the outcome, credits never exceed what was paid, and the books always balance", () => {
    for (let trial = 0; trial < 300; trial++) {
      const r = rng(trial + 1);
      const days = ["2027-01-11", "2027-01-12", "2027-01-13"].slice(0, 1 + Math.floor(r() * 3));
      const names = ["Leo", "Mila", "Noah", "Ava"].slice(0, 1 + Math.floor(r() * 4));
      const prices = [8000, 12000, 16000];
      const kids: Kid[] = [];
      for (const d of days) {
        const present = names.filter(() => r() < 0.8);
        const priced = present.map((n) => ({ name: n, price: prices[Math.floor(r() * prices.length)], date: d, coupon: r() < 0.2 ? 1000 : undefined }));
        const top = [...priced].sort((a, b) => b.price - a.price)[0];
        for (const k of priced) kids.push({ ...k, sibling: k === top ? undefined : Math.round(k.price * 0.1) });
      }
      if (!kids.length) continue;
      const template = booking(kids);
      const paidFrac = r() < 0.2 ? Math.floor(r() * 10) / 10 : 1;
      const totalOwed = template.lines.reduce((s, l) => s + l.amountCents, 0);
      const paid = Math.round(totalOwed * paidFrac);
      // A final outcome for every item, then two different orders to get there.
      const finalOutcome = new Map(template.items.map((i) => [i.id, (["attending", "released", "forfeited"] as Outcome[])[Math.floor(r() * 3)]] as const));
      const steps = [...finalOutcome].filter(([, o]) => o !== "attending");
      const results: { credited: number; owed: number }[] = [];
      for (const order of [steps, [...steps].reverse(), [...steps].sort(() => r() - 0.5)]) {
        const b = { items: template.items.map((i) => ({ ...i })), lines: template.lines.map((l) => ({ ...l })), collected: paid, credited: 0 };
        // A late cancellation can later be approved as an exception: walk released items through forfeited sometimes.
        for (const [itemId, o] of order) {
          if (o === "released" && r() < 0.3) run(b, { [itemId]: "forfeited" });
          run(b, { [itemId]: o });
          // Repeating it never pays twice.
          expect(run(b, { [itemId]: o }).creditCents).toBe(0);
        }
        expect(b.credited).toBeLessThanOrEqual(paid);
        expect(b.collected).toBeGreaterThanOrEqual(0);
        // Invoice and wallet agree: what's owed now plus what came back is never more than was owed or paid.
        expect(owed(b)).toBeGreaterThanOrEqual(0);
        if (paid >= totalOwed) expect(b.collected).toBe(owed(b));
        results.push({ credited: b.credited, owed: owed(b) });
        // No sibling discount survives on a day where the child is the only one still coming.
        const plan = planReconciliation({ items: b.items, lines: b.lines, collectedCents: b.collected, changes: new Map() });
        for (const d of days) {
          const coming = plan.items.filter((x) => x.outcome === "attending" && b.items.find((i) => i.id === x.itemId)!.localDate === d);
          const others = plan.items.filter((x) => ["forfeited"].includes(x.outcome) && b.items.find((i) => i.id === x.itemId)!.localDate === d);
          if (coming.length === 1 && !others.length) expect(coming[0].finalCents).toBeGreaterThanOrEqual(b.items.find((i) => i.id === coming[0].itemId)!.priceCents! - 1000);
        }
      }
      expect(new Set(results.map((x) => `${x.credited}|${x.owed}`)).size).toBe(1);
    }
  });
});
