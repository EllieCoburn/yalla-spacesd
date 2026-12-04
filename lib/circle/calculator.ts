/**
 * Yalla Circle month maths, shared by the landing page's examples, the calculator and the tier cards (pure: safe in
 * the browser). It mirrors checkout: Yalla's complimentary credit is spent first, then the family's contribution;
 * anything beyond the balance gets the member saving.
 *
 * Savings are only what's actually realised: complimentary credit that gets spent, plus the member saving. Balance
 * left over carries forward (it's the family's) and is never counted as a saving.
 */

export type Tier = { tier: string; name: string; priceCents: number; allocationCents: number; badge?: string | null };

export type Line = { key: string; label: string; detail?: string; unitCents: number; qty: number; kind: CareKind; child?: number };

export type CareKind = "weekday-full" | "weekday-half" | "weekend" | "evening" | "immersive" | "camp" | "other";

/** cents × percent ÷ 100, rounded half up (as the invoice does). */
export const pct = (cents: number, percent: number) => Math.floor((cents * percent * 100 + 5000) / 10000);

export const bonusOf = (t: Pick<Tier, "priceCents" | "allocationCents">) => t.allocationCents - t.priceCents;

/** "8%", "10%", "11.1%": how much more there is to spend than is paid. */
export const extraPower = (t: Pick<Tier, "priceCents" | "allocationCents">) => {
  const v = Math.round((bonusOf(t) / t.priceCents) * 1000) / 10;
  return `${Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)}%`;
};

export type MonthResult = {
  retailCents: number;
  /** Paid from the Circle balance this month. */
  coveredCents: number;
  /** Balance left at the end of the month (carries forward). */
  leftCents: number;
  /** Eligible cost beyond the balance, before and after the member saving. */
  beyondCents: number;
  memberSavingCents: number;
  extraCents: number;
  /** The membership payment plus anything paid by card. */
  outOfPocketCents: number;
  /** Complimentary credit actually used (spent first). */
  complimentaryUsedCents: number;
  /** Realised savings: complimentary used + member saving. */
  savingsCents: number;
};

/** One month on a tier, starting from that month's balance (no carry-over from earlier months, to stay conservative). */
export function monthOn(t: Pick<Tier, "priceCents" | "allocationCents">, retailCents: number, memberPercent = 5): MonthResult {
  const covered = Math.min(retailCents, t.allocationCents);
  const beyond = retailCents - covered;
  const memberSaving = pct(beyond, memberPercent);
  const extra = beyond - memberSaving;
  const complimentaryUsed = Math.min(covered, bonusOf(t));
  return {
    retailCents,
    coveredCents: covered,
    leftCents: t.allocationCents - covered,
    beyondCents: beyond,
    memberSavingCents: memberSaving,
    extraCents: extra,
    outOfPocketCents: t.priceCents + extra,
    complimentaryUsedCents: complimentaryUsed,
    savingsCents: complimentaryUsed + memberSaving,
  };
}

export const retailOf = (lines: Line[]) => lines.reduce((s, l) => s + l.unitCents * l.qty, 0);

export type Recommendation = { kind: "payg"; reason: string } | { kind: "tier"; tier: Tier; reason: string };

/**
 * The most economical way to cover a typical month. A tier is only suggested when the family would use at least what
 * it contributes (otherwise they'd be prepaying for care they don't book), and only if it actually saves money;
 * among those, the one with the largest realised saving (the lower price wins a tie).
 */
export function recommend(tiers: Tier[], retailCents: number, memberPercent = 5): Recommendation {
  const options = tiers
    .filter((t) => retailCents >= t.priceCents)
    .map((t) => ({ t, m: monthOn(t, retailCents, memberPercent) }))
    .filter((o) => o.m.savingsCents > 0)
    .sort((a, b) => b.m.savingsCents - a.m.savingsCents || a.t.priceCents - b.t.priceCents);
  if (!options.length)
    return {
      kind: "payg",
      reason: retailCents === 0 ? "Add the care you expect to book in a typical month." : "For a month like this, booking as you go costs less than any membership. You can join anytime your needs grow.",
    };
  const best = options[0];
  return {
    kind: "tier",
    tier: best.t,
    reason:
      best.m.beyondCents > 0
        ? `Your month uses all of ${best.t.name}’s balance, and the rest is ${memberPercent}% less.`
        : `${best.t.name} covers your month, with Yalla’s complimentary credit fully used.`,
  };
}
