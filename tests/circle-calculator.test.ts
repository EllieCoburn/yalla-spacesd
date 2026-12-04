/** Yalla Circle month maths (landing page examples and calculator): pure functions, no database. */
import { describe, expect, it } from "vitest";
import { bonusOf, extraPower, monthOn, recommend, retailOf } from "@/lib/circle/calculator";
import { scenarioLines } from "@/lib/circle/scenarios";
import { SCENARIOS } from "@/content/circle";
import type { PriceBook } from "@/lib/circle/catalog";

const tiers = [
  { tier: "circle-250", name: "Circle 250", priceCents: 25000, allocationCents: 27000 },
  { tier: "circle-500", name: "Circle 500", priceCents: 50000, allocationCents: 55000 },
  { tier: "circle-900", name: "Circle 900", priceCents: 90000, allocationCents: 100000 },
];

const book: PriceBook = {
  flex: [
    { key: "seedlings", label: "Seedlings", ageLabel: "4 – 14 months", fullCents: 18000, halfCents: 9000 },
    { key: "saplings", label: "Saplings", ageLabel: "14 – 23 months", fullCents: 16000, halfCents: 8000 },
    { key: "sprouts", label: "Sprouts", ageLabel: "24 – 35 months", fullCents: 15000, halfCents: 7500 },
    { key: "wildflowers", label: "Wildflowers", ageLabel: "3 – 4 years", fullCents: 15000, halfCents: 7500 },
  ],
  services: [
    { slug: "yalla-weekends", name: "Weekend Play Sessions", kind: "happening", cents: 6000, perFamily: false, note: null, href: "" },
    { slug: "yalla-after-hours", name: "After Hours Evenings", kind: "parents_night", cents: 6500, perFamily: false, note: null, href: "" },
    { slug: "immersive-play", name: "Immersive Play Sessions", kind: "happening", cents: 4500, perFamily: false, note: null, href: "" },
    { slug: "camp-yalla", name: "Camp Yalla", kind: "camp", cents: 16000, perFamily: false, note: null, href: "" },
  ],
  afterHoursFamilyCents: 8500,
};

describe("membership figures", () => {
  it("match the advertised table", () => {
    expect(tiers.map(bonusOf)).toEqual([2000, 5000, 10000]);
    expect(tiers.map((t) => bonusOf(t) * 12)).toEqual([24000, 60000, 120000]);
    expect(tiers.map(extraPower)).toEqual(["8%", "10%", "11.1%"]);
  });
});

describe("a month on a membership", () => {
  it("the checkout example: $320 of care on Circle 250 → $270 covered, 5% off $50, $47.50 by card", () => {
    const m = monthOn(tiers[0], 32000, 5);
    expect(m.coveredCents).toBe(27000);
    expect(m.beyondCents).toBe(5000);
    expect(m.memberSavingCents).toBe(250);
    expect(m.extraCents).toBe(4750);
    expect(m.outOfPocketCents).toBe(25000 + 4750);
    expect(m.savingsCents).toBe(2000 + 250);
  });

  it("Circle 900: four full days and a half day ($720) plus two Weekend Play sessions at the real price", () => {
    const wp = scenarioLines(SCENARIOS.find((s) => s.key === "workweek")!, "circle-900", book);
    expect(wp.map((l) => [l.label, l.qty, l.unitCents])).toEqual([
      ["Weekday full day", 4, 16000],
      ["Weekday half day", 1, 8000],
      ["Weekend Play", 2, 6000],
    ]);
    const m = monthOn(tiers[2], retailOf(wp), 5);
    expect(m.retailCents).toBe(84000);
    expect(m.leftCents).toBe(16000);
    expect(m.extraCents).toBe(0);
    // Only Yalla's $100 that was actually used counts; the $160 left over is the family's, not a saving.
    expect(m.savingsCents).toBe(10000);
  });

  it("never counts unused complimentary credit as a saving", () => {
    expect(monthOn(tiers[2], 5000).savingsCents).toBe(5000);
    expect(monthOn(tiers[2], 0).savingsCents).toBe(0);
  });
});

describe("recommendation", () => {
  it("suggests booking as you go when a month is lighter than any membership", () => {
    expect(recommend(tiers, 20000).kind).toBe("payg");
    expect(recommend(tiers, 0).kind).toBe("payg");
  });
  it("never suggests contributing more than the month uses", () => {
    const r = recommend(tiers, 84000);
    expect(r.kind === "tier" && r.tier.tier).toBe("circle-500");
  });
  it("picks the largest realised saving", () => {
    const r = recommend(tiers, 100000);
    expect(r.kind === "tier" && r.tier.tier).toBe("circle-900");
  });
});

describe("example months", () => {
  it("every example prices only real services and leaves unavailable ones out", () => {
    for (const sc of SCENARIOS)
      for (const t of tiers) {
        const lines = scenarioLines(sc, t.tier, book);
        expect(lines.length).toBeGreaterThan(0);
        for (const l of lines) expect(l.unitCents).toBeGreaterThan(0);
      }
    const noWeekend = { ...book, services: book.services.filter((s) => s.slug !== "yalla-weekends") };
    expect(scenarioLines(SCENARIOS.find((s) => s.key === "weekend")!, "circle-250", noWeekend).some((l) => l.label === "Weekend Play")).toBe(false);
  });
});
