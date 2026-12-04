/** Yalla Circle maths for the landing page (week examples, calculator, cards): pure functions, no database. */
import { describe, expect, it } from "vitest";
import { bonusOf, extraPower, monthOn, recommend } from "@/lib/circle/calculator";
import { resolveWeeks, type ProgramHours } from "@/lib/circle/week";
import { WEEK_SCENARIOS } from "@/content/circle";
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
    { slug: "yalla-weekends", name: "Weekend Play Sessions", kind: "happening", cents: 6000, perFamily: false, note: null, href: "/w" },
    { slug: "yalla-after-hours", name: "After Hours Evenings", kind: "parents_night", cents: 6500, perFamily: false, note: null, href: "/a" },
    { slug: "immersive-play", name: "Immersive Play Sessions", kind: "happening", cents: 4500, perFamily: false, note: null, href: "/i" },
    { slug: "yalla-happenings", name: "Yalla Happenings", kind: "happening", cents: 3500, perFamily: true, note: null, href: "/h" },
    { slug: "camp-yalla", name: "Camp Yalla", kind: "camp", cents: 16000, perFamily: false, note: null, href: "/c" },
  ],
  afterHoursFamilyCents: 8500,
};

const hours: Record<string, ProgramHours> = {
  "yalla-flex": { slug: "yalla-flex", name: "Yalla Flex", start: "08:30", end: "16:30", halfEnd: "12:00", weekdays: [0, 1, 2, 3, 4] },
  "yalla-weekends": { slug: "yalla-weekends", name: "Weekend Play Sessions", start: "09:00", end: "12:00", halfEnd: null, weekdays: [5] },
  "yalla-after-hours": { slug: "yalla-after-hours", name: "After Hours Evenings", start: "17:00", end: "21:00", halfEnd: null, weekdays: [4] },
  "immersive-play": { slug: "immersive-play", name: "Immersive Play Sessions", start: "09:00", end: "12:00", halfEnd: null, weekdays: [5] },
  "yalla-happenings": { slug: "yalla-happenings", name: "Yalla Happenings", start: "10:00", end: "11:30", halfEnd: null, weekdays: [6] },
};

const total = (key: string, h = hours) => resolveWeeks(book, h).find((w) => w.key === key)?.blocks.reduce((s, b) => s + b.cents, 0);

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

  it("never counts unused balance as a saving", () => {
    const m = monthOn(tiers[2], 84000);
    expect(m.leftCents).toBe(16000);
    expect(m.savingsCents).toBe(10000);
    expect(monthOn(tiers[2], 5000).savingsCents).toBe(5000);
    expect(monthOn(tiers[2], 0).savingsCents).toBe(0);
  });
});

describe("recommendation", () => {
  it("suggests booking as you go when a month is lighter than any membership", () => {
    expect(recommend(tiers, 20000).kind).toBe("payg");
    expect(recommend(tiers, 0).kind).toBe("payg");
  });
  it("never suggests contributing more than the month uses, and otherwise the largest realised saving", () => {
    const a = recommend(tiers, 84000);
    expect(a.kind === "tier" && a.tier.tier).toBe("circle-500");
    const b = recommend(tiers, 100000);
    expect(b.kind === "tier" && b.tier.tier).toBe("circle-900");
  });
});

describe("example weeks", () => {
  it("are priced at real rates for a three-year-old and placed at real hours", () => {
    const weeks = resolveWeeks(book, hours);
    expect(weeks.map((w) => w.key)).toEqual(WEEK_SCENARIOS.map((s) => s.key));
    expect(weeks.find((w) => w.key === "busy")!.blocks.map((b) => [b.day, b.cents, b.time])).toEqual([
      [0, 15000, "8:30am – 4:30pm"],
      [1, 15000, "8:30am – 4:30pm"],
      [2, 7500, "8:30am – 12:00pm"],
      [3, 15000, "8:30am – 4:30pm"],
    ]);
    expect(total("busy")).toBe(52500);
    expect(total("breathing")).toBe(7500 + 7500 + 6500);
    expect(total("weekend")).toBe(6500 + 6000 + 3500);
    expect(total("everything")).toBe(15000 + 7500 + 6500 + 4500);
  });

  it("on Circle 500, the busy week leaves $25 of the month and the 5% applies only beyond it", () => {
    expect(monthOn(tiers[1], total("busy")!).leftCents).toBe(2500);
    const m = monthOn(tiers[0], total("everything")!);
    expect([m.beyondCents, m.memberSavingCents, m.extraCents]).toEqual([6500, 325, 6175]);
  });

  it("leave out anything not on the calendar that day, and a week with too little left isn't shown", () => {
    const noEvenings = { ...hours, "yalla-after-hours": { ...hours["yalla-after-hours"], weekdays: [] } };
    const weeks = resolveWeeks(book, noEvenings);
    expect(weeks.some((w) => w.blocks.some((b) => b.title === "After Hours"))).toBe(false);
    const onlyFlex = resolveWeeks(book, { "yalla-flex": hours["yalla-flex"] });
    // The weekend reset needs weekend and evening programs, so only the weeks with two Flex bookings remain.
    expect(onlyFlex.map((w) => w.key)).toEqual(["busy", "breathing", "everything"]);
  });
});

describe("joining near midnight", () => {
  it("starts today, except in the last half hour of the day, when it starts tomorrow", async () => {
    const { circleStartDate, proration } = await import("@/lib/circle/membership");
    // 8pm and 11:20pm Pacific on December 31 (UTC-8), then 11:40pm.
    expect(circleStartDate(new Date("2027-01-01T04:00:00Z"))).toBe("2026-12-31");
    expect(circleStartDate(new Date("2027-01-01T07:20:00Z"))).toBe("2026-12-31");
    expect(circleStartDate(new Date("2027-01-01T07:40:00Z"))).toBe("2027-01-01");
    // Starting on the 1st is a full month that renews on February 1.
    expect(proration(tiers[1], "2027-01-01")).toMatchObject({ full: true, chargeCents: 50000, allocationCents: 55000, nextRenewalOn: "2027-02-01" });
  });
});
