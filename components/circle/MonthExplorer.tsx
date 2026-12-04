"use client";

/**
 * "What could your month look like?": realistic months on each membership, priced with today's rates from the booking
 * system. Pick a membership and a kind of month; the calendar, the itemised receipt and the wallet update together.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import type { PriceBook } from "@/lib/circle/catalog";
import { monthOn, retailOf, type Line, type Tier } from "@/lib/circle/calculator";
import { scenarioLines } from "@/lib/circle/scenarios";
import { SCENARIOS } from "@/content/circle";
import { FlexibleMonth, type MonthTile } from "./graphics";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const usd2 = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const TILE_KIND: Record<Line["kind"], MonthTile["kind"]> = {
  "weekday-full": "full",
  "weekday-half": "half",
  weekend: "weekend",
  evening: "evening",
  immersive: "immersive",
  camp: "camp",
  other: "full",
};

/** Lay a month's reservations out across four weeks, the way a family with a changing schedule might (no set days). */
function layout(lines: Line[], names: string[]): MonthTile[] {
  const tiles: MonthTile[] = [];
  const count = new Map<string, number>();
  // Weekdays rotate through Monday–Friday so no two weeks look alike.
  const weekdayOrder = [1, 3, 0, 2, 4, 2, 0, 4, 1, 3];
  let wd = 0;
  let wk = 0;
  for (const l of lines)
    for (let i = 0; i < l.qty; i++) {
      const who = names.length > 1 ? names[l.child ?? 0] : undefined;
      const short = l.kind === "weekday-full" ? "Full day" : l.kind === "weekday-half" ? "Half day" : l.kind === "weekend" ? "Weekend Play" : l.kind === "evening" ? "Evening" : l.kind === "immersive" ? "Immersive" : "Camp";
      const day = l.kind === "evening" ? 4 : l.kind === "weekend" || l.kind === "immersive" ? 5 : weekdayOrder[wd++ % weekdayOrder.length];
      let week = wk++ % 4;
      for (let k = 0; k < 4; k++) {
        const w = (week + k) % 4;
        if ((count.get(`${w}-${day}`) ?? 0) < 2) {
          week = w;
          break;
        }
      }
      count.set(`${week}-${day}`, (count.get(`${week}-${day}`) ?? 0) + 1);
      tiles.push({ week, day, label: who ?? short, kind: TILE_KIND[l.kind], child: who });
    }
  return tiles;
}

export function MonthExplorer({ tiers, book, memberPercent, defaultTier = "circle-500" }: { tiers: Tier[]; book: PriceBook; memberPercent: number; defaultTier?: string }) {
  const [tierKey, setTierKey] = useState(tiers.find((t) => t.tier === defaultTier)?.tier ?? tiers[0]?.tier);
  const [scKey, setScKey] = useState(SCENARIOS[0].key);
  const tier = tiers.find((t) => t.tier === tierKey) ?? tiers[0];
  const sc = SCENARIOS.find((s) => s.key === scKey) ?? SCENARIOS[0];
  const lines = useMemo(() => (tier ? scenarioLines(sc, tier.tier, book) : []), [sc, tier, book]);
  const retail = retailOf(lines);
  const m = tier ? monthOn(tier, retail, memberPercent) : null;
  const tiles = useMemo(() => layout(lines, sc.children.map((c) => c.name)), [lines, sc]);
  if (!tier || !m) return null;
  const usedShare = Math.min(100, (m.coveredCents / tier.allocationCents) * 100);

  return (
    <div>
      {/* Choose the membership and the month */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div role="radiogroup" aria-label="Membership" className="inline-flex w-fit rounded-full border border-ink/15 bg-paper p-1">
          {tiers.map((t) => (
            <button
              key={t.tier}
              type="button"
              role="radio"
              aria-checked={t.tier === tier.tier}
              onClick={() => setTierKey(t.tier)}
              className={`rounded-full px-4 py-2 text-[0.85rem] whitespace-nowrap transition-colors duration-300 sm:px-5 ${t.tier === tier.tier ? "bg-ink text-chalk" : "text-ink-soft hover:text-ink"}`}
            >
              {t.name}
            </button>
          ))}
        </div>
        <div role="tablist" aria-label="Kind of month" className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          {SCENARIOS.map((s) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={s.key === sc.key}
              onClick={() => setScKey(s.key)}
              className={`shrink-0 border-b-2 px-1 pb-2 font-serif text-[1.02rem] transition-colors duration-300 ${s.key === sc.key ? "border-blue text-ink" : "border-transparent text-ink-soft hover:text-ink"}`}
            >
              {s.title}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-12 lg:gap-12">
        {/* The month */}
        <div className="min-w-0 lg:col-span-7">
          <p className="display text-[clamp(1.6rem,1.3rem+1vw,2.2rem)]">{sc.title}</p>
          <p className="mt-3 max-w-xl text-ink-soft">{sc.who}</p>
          <dl className="mt-6 grid grid-cols-3 gap-4 border-y border-line py-4 text-[0.85rem]">
            <div>
              <dt className="eyebrow text-[0.56rem] text-ink-soft">Membership</dt>
              <dd className="mt-1 font-serif text-[1.15rem]">{tier.name}</dd>
            </div>
            <div>
              <dt className="eyebrow text-[0.56rem] text-ink-soft">Starting balance</dt>
              <dd className="mt-1 font-serif text-[1.15rem] tabular-nums">{usd(tier.allocationCents)}</dd>
            </div>
            <div>
              <dt className="eyebrow text-[0.56rem] text-ink-soft">{sc.children.length === 1 ? "Child" : "Children"}</dt>
              <dd className="mt-1 font-serif text-[1.15rem]">{sc.children.map((c) => c.name).join(" & ")}</dd>
            </div>
          </dl>
          <div className="mt-8" key={`${sc.key}-${tier.tier}`}>
            <FlexibleMonth tiles={tiles} notes={[]} />
          </div>
          <p className="mt-4 text-[0.8rem] text-ink-soft">The days are illustrative: book whichever days and times suit you each week, subject to availability.</p>
        </div>

        {/* The receipt */}
        <div className="min-w-0 lg:col-span-5">
          <div className="relative bg-paper px-6 pt-7 pb-8 shadow-[0_1px_0_var(--color-line)] sm:px-8">
            <div aria-hidden className="absolute inset-x-0 -bottom-2 h-2 bg-[radial-gradient(circle_at_6px_0,var(--color-paper)_6px,transparent_6.5px)] bg-[length:12px_8px]" />
            <p className="eyebrow text-[0.58rem] text-ink-soft">Your month, itemised</p>
            <ul className="mt-5 space-y-3 text-[0.92rem]" aria-live="polite">
              {lines.map((l) => (
                <li key={l.key} className="grid grid-cols-[1fr_auto] gap-x-4">
                  <span>
                    <span className="text-ink">
                      {l.qty} × {l.label}
                    </span>
                    <span className="block text-[0.76rem] text-ink-soft">
                      {l.detail} · {usd(l.unitCents)} each
                    </span>
                  </span>
                  <span className="tabular-nums">{usd(l.unitCents * l.qty)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-6 space-y-2 border-t border-line pt-5 text-[0.92rem]">
              <Row label="Standard price" value={usd2(m.retailCents)} />
              <Row label="Paid from your Circle balance" value={`−${usd2(m.coveredCents)}`} tone="text-blue" />
              {m.beyondCents > 0 ? (
                <>
                  <Row label="Remaining amount" value={usd2(m.beyondCents)} />
                  <Row label={`Circle member savings (${memberPercent}%)`} value={`−${usd2(m.memberSavingCents)}`} tone="text-blue" />
                </>
              ) : null}
              <Row label="Paid by card" value={usd2(m.extraCents)} strong />
            </dl>
            <div className="mt-6">
              <div className="flex items-baseline justify-between text-[0.8rem] text-ink-soft">
                <span>Balance used</span>
                <span className="tabular-nums">
                  {usd(m.coveredCents)} of {usd(tier.allocationCents)}
                </span>
              </div>
              <div aria-hidden className="mt-2 h-2.5 overflow-hidden rounded-full bg-sand">
                <div className="h-full rounded-full bg-blue transition-[width] duration-700 ease-[var(--ease-soft)]" style={{ width: `${usedShare}%` }} />
              </div>
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-5">
              <div>
                <dt className="text-[0.76rem] text-ink-soft">This month, all in</dt>
                <dd className="font-serif text-[1.5rem] tabular-nums">{usd2(m.outOfPocketCents)}</dd>
                <dd className="text-[0.72rem] text-ink-soft">
                  {usd(tier.priceCents)} membership{m.extraCents ? ` + ${usd2(m.extraCents)} card` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-[0.76rem] text-ink-soft">You save</dt>
                <dd className="font-serif text-[1.5rem] text-blue tabular-nums">{usd2(m.savingsCents)}</dd>
                <dd className="text-[0.72rem] text-ink-soft">compared with standard pricing</dd>
              </div>
            </dl>
            {m.leftCents > 0 ? (
              <p className="mt-5 bg-mist/70 px-4 py-3 text-[0.84rem]">
                <span className="font-medium">{usd(m.leftCents)} stays in your balance</span> for next month. It’s yours, so it isn’t counted as a saving here.
              </p>
            ) : null}
          </div>
          <Link href={`/circle/join?plan=${tier.tier}`} className="mt-8 inline-flex h-12 items-center gap-3 rounded-full bg-ink px-7 text-[0.9rem] text-chalk transition-colors hover:bg-blue">
            Join {tier.name}
          </Link>
        </div>
      </div>
      <p className="mt-10 max-w-3xl text-[0.82rem] text-ink-soft">
        These are illustrative combinations using today’s standard prices (Yalla Flex is priced by age group). Your membership is yours to use however your month unfolds, and reservations are
        always subject to availability.
      </p>
    </div>
  );
}

function Row({ label, value, tone = "", strong = false }: { label: string; value: string; tone?: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${tone} ${strong ? "border-t border-line pt-2 font-medium" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
