"use client";

/**
 * Build a hypothetical month and see what it costs as you go and on each membership, with today's prices. Recommends
 * the most economical option (including booking as you go). Unused balance carries over and is never counted as savings.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { AttendanceIcon } from "@/components/site/AttendanceTag";
import { ATTENDANCE_LABEL, type Attendance } from "@/lib/programs/attendance";
import type { PriceBook } from "@/lib/circle/catalog";
import { monthOn, recommend, type Tier } from "@/lib/circle/calculator";
import { FAMILY_RATE, familyRateTotal } from "@/lib/booking/family-rate";
/** The live programs the calculator prices (by slug). */
const SERVICE_SLUG = { weekend: "yalla-weekends", evening: "yalla-after-hours", immersive: "immersive-play", camp: "camp-yalla" } as const;

const usd2 = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

type Counts = { full: number; half: number; weekend: number; evening: number; immersive: number; camp: number };

/** Flex days (full or half) are coworking with onsite childcare. The rest are drop-off sessions. */
const ROW_ATTEND: Record<string, Attendance> = { full: "onsite", half: "onsite", weekend: "dropoff", evening: "dropoff", immersive: "dropoff", camp: "dropoff" };

export function CircleCalculator({ tiers, book, memberPercent }: { tiers: Tier[]; book: PriceBook; memberPercent: number }) {
  const [children, setChildren] = useState(1);
  const [group, setGroup] = useState(book.flex?.find((g) => g.key === "saplings")?.key ?? book.flex?.[0]?.key ?? "");
  const [c, setC] = useState<Counts>({ full: 2, half: 2, weekend: 1, evening: 0, immersive: 0, camp: 0 });
  const [choice, setChoice] = useState<string | null>(null);

  const flex = book.flex?.find((g) => g.key === group) ?? null;
  const svc = (k: keyof typeof SERVICE_SLUG) => book.services.find((s) => s.slug === SERVICE_SLUG[k]) ?? null;
  const weekend = svc("weekend");
  const evening = svc("evening");
  const immersive = svc("immersive");
  const camp = svc("camp");

  const rows = useMemo(() => {
    const r: { key: keyof Counts; label: string; help: string; unit: number; perChild: boolean; show: boolean; evening?: boolean }[] = [
      { key: "full", label: "Weekday full days", help: flex ? `Yalla Flex · ${usd(flex.fullCents)} (${flex.label})` : "", unit: flex?.fullCents ?? 0, perChild: true, show: !!flex },
      { key: "half", label: "Weekday half days", help: flex ? `Yalla Flex · ${usd(flex.halfCents)} (${flex.label})` : "", unit: flex?.halfCents ?? 0, perChild: true, show: !!flex },
      { key: "weekend", label: "Weekend sessions", help: weekend ? `${weekend.name} · ${usd(weekend.cents)}` : "", unit: weekend?.cents ?? 0, perChild: true, show: !!weekend },
      { key: "evening", label: "Evening sessions", help: evening ? `${evening.name} · ${usd(evening.cents)}${children > 1 ? `, family rate for siblings` : ""}` : "", unit: evening?.cents ?? 0, perChild: true, show: !!evening, evening: true },
      { key: "immersive", label: "Immersive Play", help: immersive ? `${immersive.name} · ${usd(immersive.cents)}` : "", unit: immersive?.cents ?? 0, perChild: true, show: !!immersive },
      { key: "camp", label: "Camp days", help: camp ? `${camp.name} · ${usd(camp.cents)} a day` : "", unit: camp?.cents ?? 0, perChild: true, show: !!camp },
    ];
    return r.filter((x) => x.show);
  }, [flex, weekend, evening, immersive, camp, children]);

  // Each child comes to everything chosen; siblings on the same After Hours evening pay the family rate.
  const retail = rows.reduce((sum, r) => {
    const n = c[r.key];
    if (!n) return sum;
    if (r.evening) return sum + n * familyRateTotal(Array<number>(children).fill(r.unit));
    return sum + n * r.unit * children;
  }, 0);
  const rec = recommend(tiers, retail, memberPercent);
  const selected = choice ?? (rec.kind === "tier" ? rec.tier.tier : "payg");
  const tier = tiers.find((t) => t.tier === selected) ?? null;
  const m = tier ? monthOn(tier, retail, memberPercent) : null;

  return (
    <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
      <form className="min-w-0 lg:col-span-6" onSubmit={(e) => e.preventDefault()} aria-label="Your month">
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="block">
            <span className="eyebrow block text-[0.58rem] text-ink-soft">Children</span>
            <Stepper value={children} min={1} max={4} onChange={setChildren} label="children" />
          </label>
          {book.flex ? (
            <label className="block">
              <span className="eyebrow text-[0.58rem] text-ink-soft">Age group for Flex rates</span>
              <select value={group} onChange={(e) => setGroup(e.target.value)} className="mt-2 h-11 w-full rounded-full border border-ink/20 bg-paper px-4 text-[0.92rem]">
                {book.flex.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.label} · {g.ageLabel}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <p className="mt-6 eyebrow text-[0.58rem] text-ink-soft">In a typical month{children > 1 ? ", for each child" : ""}</p>
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-4 py-3.5">
              <span>
                <span className="block text-[0.98rem]">{r.label}</span>
                <span className="block text-[0.76rem] text-ink-soft">{r.help}</span>
                <span className={`mt-1 flex items-center gap-1.5 text-[0.72rem] ${ROW_ATTEND[r.key] === "onsite" ? "text-ink" : "text-blue"}`}>
                  <AttendanceIcon type={ROW_ATTEND[r.key]} className="h-3 w-3" />
                  {ATTENDANCE_LABEL[ROW_ATTEND[r.key]]}
                </span>
              </span>
              <Stepper value={c[r.key]} min={0} max={20} onChange={(v) => setC({ ...c, [r.key]: v })} label={r.label.toLowerCase()} />
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[0.78rem] text-ink-soft">
          Today’s standard prices from our booking system.{children > 1 && evening ? ` Siblings on the same evening: ${usd(FAMILY_RATE.familyCents)} for up to ${FAMILY_RATE.childrenIncluded}.` : ""}
        </p>
      </form>

      <div className="min-w-0 lg:col-span-6" aria-live="polite">
        <div className="bg-ink px-6 py-7 text-chalk sm:px-8">
          <p className="eyebrow text-[0.58rem] text-chalk/70">Booking as you go</p>
          <p className="display mt-2 text-[2.4rem] tabular-nums">{usd2(retail)}</p>
          <p className="mt-4 border-t border-chalk/15 pt-4 text-[0.95rem]">
            {rec.kind === "tier" ? (
              <>
                <span className="eyebrow mr-2 text-[0.56rem] text-chalk/70">We’d suggest</span>
                <span className="font-serif text-[1.2rem]">{rec.tier.name}</span>
              </>
            ) : (
              <>
                <span className="eyebrow mr-2 text-[0.56rem] text-chalk/70">We’d suggest</span>
                <span className="font-serif text-[1.2rem]">Booking as you go</span>
              </>
            )}
            <span className="mt-1 block text-[0.85rem] text-chalk/75">{rec.reason}</span>
          </p>
        </div>

        <div role="radiogroup" aria-label="Compare options" className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[{ tier: "payg", name: "As you go" }, ...tiers].map((t) => (
            <button
              key={t.tier}
              type="button"
              role="radio"
              aria-checked={selected === t.tier}
              onClick={() => setChoice(t.tier)}
              className={`relative h-11 rounded-full border text-[0.84rem] transition-colors ${selected === t.tier ? "border-ink bg-ink text-chalk" : "border-ink/20 hover:border-ink"}`}
            >
              {t.name}
              {(rec.kind === "tier" ? rec.tier.tier : "payg") === t.tier ? <span aria-label="suggested" className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-blue ring-2 ring-chalk" /> : null}
            </button>
          ))}
        </div>

        <dl className="mt-6 space-y-2.5 text-[0.95rem]">
          {m && tier ? (
            <>
              <Line label="Monthly membership" value={usd2(tier.priceCents)} />
              <Line label="Monthly Yalla credit" value={usd2(tier.allocationCents)} note={`includes ${usd(tier.allocationCents - tier.priceCents)} from Yalla`} />
              <Line label="Covered by your balance" value={usd2(m.coveredCents)} tone="text-blue" />
              <Line label="Balance left" value={usd2(m.leftCents)} />
              <Line label="Beyond your balance" value={usd2(m.beyondCents)} />
              {m.memberSavingCents > 0 ? <Line label={`Member savings (${memberPercent}%)`} value={`−${usd2(m.memberSavingCents)}`} tone="text-blue" /> : null}
              <Line label="Additional card payment" value={usd2(m.extraCents)} />
              <div className="mt-3 grid grid-cols-2 gap-4 border-t border-line pt-4">
                <div>
                  <dt className="text-[0.8rem] text-ink-soft">Total for the month</dt>
                  <dd className="font-serif text-[1.7rem] tabular-nums">{usd2(m.outOfPocketCents)}</dd>
                </div>
                <div>
                  <dt className="text-[0.8rem] text-ink-soft">Savings vs. as you go</dt>
                  <dd className={`font-serif text-[1.7rem] tabular-nums ${m.savingsCents > 0 ? "text-blue" : ""}`}>{usd2(m.savingsCents)}</dd>
                </div>
              </div>
              {retail < tier.priceCents ? (
                <p className="bg-sand/70 px-4 py-3 text-[0.84rem]">
                  Your membership would cost more than you plan to book. Unused credit from your membership payment carries over to later months, but it isn’t a saving, and unused complimentary credit expires at month end, so booking as you go may suit you better.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <Line label="Pay as you go" value={usd2(retail)} />
              <Line label="Total for the month" value={usd2(retail)} strong />
              <p className="pt-2 text-[0.84rem] text-ink-soft">Standard pricing, booked one reservation at a time. No membership needed.</p>
            </>
          )}
        </dl>
        {tier ? (
          <Link href={`/circle/join?plan=${tier.tier}`} className="mt-7 inline-flex h-12 items-center gap-3 rounded-full bg-ink px-7 text-[0.9rem] text-chalk transition-colors hover:bg-blue">
            Join {tier.name}
          </Link>
        ) : (
          <Link href="/book" className="mt-7 inline-flex h-12 items-center gap-3 rounded-full border border-ink/25 px-7 text-[0.9rem] hover:border-ink">
            Book care as you go
          </Link>
        )}
        <p className="mt-4 text-[0.76rem] text-ink-soft">Savings count only Yalla’s complimentary credit you’d use and the member saving; unused balance isn’t counted. Estimates use today’s standard prices.</p>
      </div>
    </div>
  );
}

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  return (
    <span className="mt-2 inline-flex h-11 items-center rounded-full border border-ink/20 bg-paper">
      <button type="button" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className="h-11 w-11 rounded-full text-[1.1rem] disabled:opacity-30">
        −
      </button>
      <output aria-live="polite" aria-label={label} className="w-8 text-center tabular-nums">
        {value}
      </output>
      <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className="h-11 w-11 rounded-full text-[1.1rem] disabled:opacity-30">
        +
      </button>
    </span>
  );
}

function Line({ label, value, note, tone = "", strong = false }: { label: string; value: string; note?: string; tone?: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${tone} ${strong ? "font-medium" : ""}`}>
      <dt>
        {label}
        {note ? <span className="ml-2 text-[0.76rem] text-ink-soft">{note}</span> : null}
      </dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
