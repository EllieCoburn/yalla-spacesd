"use client";

/**
 * "Same membership. A different kind of week." A family planner showing real ways to use Yalla Circle: pick a kind of
 * week, see it laid out by day at the programs' real hours, and how much of a month's Circle balance it uses.
 */
import { useState } from "react";
import Link from "next/link";
import { monthOn, type Tier } from "@/lib/circle/calculator";
import { AttendanceIcon, AttendanceTag } from "@/components/site/AttendanceTag";
import { ATTENDANCE_LABEL, type Attendance } from "@/lib/programs/attendance";

export type WeekBlock = { day: number; title: string; time: string; start: number; end: number; cents: number; tone: "full" | "half" | "weekend" | "evening" | "immersive" | "happening"; attend: Attendance | null; href: string };
export type WeekExample = { key: string; title: string; story: string; blocks: WeekBlock[] };

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TONE: Record<WeekBlock["tone"], { block: string; dot: string; label: string }> = {
  full: { block: "bg-ink text-chalk", dot: "bg-ink", label: "Full day" },
  half: { block: "bg-[#4a4e7a] text-chalk", dot: "bg-[#4a4e7a]", label: "Half day" },
  weekend: { block: "bg-blue text-chalk", dot: "bg-blue", label: "Weekend" },
  evening: { block: "bg-oxblood text-chalk", dot: "bg-oxblood", label: "Evening" },
  immersive: { block: "bg-[#a9acf7] text-ink", dot: "bg-[#a9acf7]", label: "Play session" },
  happening: { block: "bg-stone text-ink", dot: "bg-stone", label: "Happening" },
};
const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** The planner's hours: 8am to 9pm. */
const FROM = 8 * 60;
const TO = 21 * 60;

export function WeekPlanner({ weeks, tiers, memberPercent, childLabel }: { weeks: WeekExample[]; tiers: Tier[]; memberPercent: number; childLabel: string }) {
  const [key, setKey] = useState(weeks[0]?.key);
  const [tierKey, setTierKey] = useState(tiers.find((t) => t.tier === "circle-500")?.tier ?? tiers[0]?.tier);
  const week = weeks.find((w) => w.key === key) ?? weeks[0];
  const tier = tiers.find((t) => t.tier === tierKey) ?? tiers[0];
  if (!week || !tier) return null;
  const used = week.blocks.reduce((s, b) => s + b.cents, 0);
  const m = monthOn(tier, used, memberPercent);

  return (
    <div>
      {/* The kinds of week */}
      <div role="tablist" aria-label="Example weeks" className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
        {weeks.map((w) => (
          <button
            key={w.key}
            type="button"
            role="tab"
            aria-selected={w.key === week.key}
            aria-controls="week-planner"
            onClick={() => setKey(w.key)}
            className={`shrink-0 rounded-full px-5 py-2.5 text-[0.9rem] transition-colors duration-300 ${w.key === week.key ? "bg-ink text-chalk" : "bg-paper text-ink-soft hover:text-ink"}`}
          >
            {w.title}
          </button>
        ))}
      </div>

      <div id="week-planner" role="tabpanel" className="mt-10 grid gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="min-w-0 lg:col-span-8">
          <p className="max-w-xl font-serif text-[1.3rem] leading-snug text-ink" key={`story-${week.key}`}>
            {week.story}
          </p>
          <p className="mt-5 flex flex-wrap gap-2">
            {(["onsite", "dropoff"] as const)
              .filter((t) => week.blocks.some((b) => b.attend === t))
              .map((t) => (
                <AttendanceTag key={t} type={t} />
              ))}
          </p>

          {/* Planner: days across, hours down (wide screens) */}
          <div className="mt-8 hidden md:block" aria-hidden>
            <div className="grid grid-cols-[3rem_repeat(7,minmax(0,1fr))] gap-x-2">
              <span />
              {DAYS.map((d, i) => (
                <span key={d} className={`pb-3 text-center text-[0.7rem] tracking-[0.16em] uppercase ${i >= 5 ? "text-blue" : "text-ink-soft"}`}>
                  {d.slice(0, 3)}
                </span>
              ))}
              <div className="relative h-[22rem]">
                {[8, 12, 17, 21].map((h) => (
                  <span key={h} className="absolute right-2 -translate-y-1/2 text-[0.68rem] text-ink-soft/80" style={{ top: `${((h * 60 - FROM) / (TO - FROM)) * 100}%` }}>
                    {h === 12 ? "noon" : `${h > 12 ? h - 12 : h}${h >= 12 ? "pm" : "am"}`}
                  </span>
                ))}
              </div>
              {DAYS.map((d, i) => (
                <div key={d} className={`relative h-[22rem] rounded-2xl ${i >= 5 ? "bg-mist/60" : "bg-paper"}`}>
                  {week.blocks
                    .filter((b) => b.day === i)
                    .map((b, j) => (
                      <span
                        key={`${week.key}-${i}-${j}`}
                        className={`circle-pop absolute inset-x-1 flex flex-col overflow-hidden rounded-xl px-2 py-1.5 leading-tight ${TONE[b.tone].block}`}
                        title={`${b.title}, ${b.time}`}
                        style={{ top: `${((b.start - FROM) / (TO - FROM)) * 100}%`, height: `${(Math.max(b.end - b.start, 75) / (TO - FROM)) * 100}%`, ["--d" as string]: `${80 + j * 90}ms` }}
                      >
                        <span className="flex items-start gap-1 text-[0.74rem] font-medium">
                          {b.attend ? <AttendanceIcon type={b.attend} className="mt-[0.2rem] h-2.5 w-2.5 opacity-80" /> : null}
                          {b.title}
                        </span>
                        {b.end - b.start >= 150 ? <span className="text-[0.66rem] opacity-80">{b.time}</span> : null}
                      </span>
                    ))}
                </div>
              ))}
            </div>
          </div>

          {/* Planner: day by day (phones) */}
          <ol className="mt-8 space-y-2 md:hidden">
            {DAYS.map((d, i) => {
              const today = week.blocks.filter((b) => b.day === i);
              return (
                <li key={d} className={`flex gap-4 rounded-2xl px-4 py-3 ${i >= 5 ? "bg-mist/60" : "bg-paper"}`}>
                  <span className={`w-10 shrink-0 pt-0.5 text-[0.7rem] tracking-[0.14em] uppercase ${i >= 5 ? "text-blue" : "text-ink-soft"}`}>{d.slice(0, 3)}</span>
                  <span className="min-w-0 flex-1 space-y-1.5">
                    {today.length ? (
                      today.map((b, j) => (
                        <span key={j} className="flex items-center gap-2.5 text-[0.9rem]">
                          <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE[b.tone].dot}`} />
                          <span>
                            {b.title} <span className="text-ink-soft">· {b.time}</span>
                            {b.attend ? <span className="block text-[0.76rem] text-ink-soft">{ATTENDANCE_LABEL[b.attend]}</span> : null}
                          </span>
                        </span>
                      ))
                    ) : (
                      <span className="text-[0.85rem] text-ink-soft/70">Home together</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="sr-only">
            {week.title}: {week.blocks.map((b) => `${DAYS[b.day]}, ${b.title}${b.attend ? ` (${ATTENDANCE_LABEL[b.attend]})` : ""}, ${b.time}`).join(". ")}.
          </p>
        </div>

        {/* The week in dollars */}
        <aside className="min-w-0 lg:col-span-4" aria-live="polite">
          <div className="rounded-3xl bg-paper px-6 py-7 sm:px-7">
            <p className="eyebrow text-[0.58rem] text-ink-soft">This week</p>
            <ul className="mt-4 space-y-2.5 text-[0.92rem]">
              {week.blocks.map((b, j) => (
                <li key={j} className="flex items-baseline justify-between gap-4">
                  <span className="flex items-baseline gap-2.5">
                    <span aria-hidden className={`h-2 w-2 shrink-0 translate-y-[-1px] rounded-full ${TONE[b.tone].dot}`} />
                    <span>
                      <Link href={b.href} className="hover:text-blue">
                        {b.title}
                      </Link>
                      {b.attend ? <span className="block text-[0.74rem] text-ink-soft">{ATTENDANCE_LABEL[b.attend]}</span> : null}
                    </span>
                  </span>
                  <span className="tabular-nums">{usd(b.cents)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex items-baseline justify-between border-t border-line pt-4">
              <span>Yalla credit used</span>
              <span className="font-serif text-[1.5rem] tabular-nums">{usd(used)}</span>
            </div>

            <div className="mt-6 border-t border-line pt-5">
              <p className="text-[0.8rem] text-ink-soft">With</p>
              <div role="radiogroup" aria-label="Membership" className="mt-2 grid grid-cols-3 gap-1.5">
                {tiers.map((t) => (
                  <button
                    key={t.tier}
                    type="button"
                    role="radio"
                    aria-checked={t.tier === tier.tier}
                    onClick={() => setTierKey(t.tier)}
                    className={`rounded-full py-2 text-[0.8rem] whitespace-nowrap transition-colors ${t.tier === tier.tier ? "bg-ink text-chalk" : "bg-chalk text-ink-soft hover:text-ink"}`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
              <p className="mt-4 text-[0.85rem] text-ink-soft">
                You pay {usd(tier.priceCents)} a month and have {usd(tier.allocationCents)} to spend.
              </p>
              <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-sand">
                <div className="h-full rounded-full bg-blue transition-[width] duration-700 ease-[var(--ease-soft)]" style={{ width: `${Math.min(100, (m.coveredCents / tier.allocationCents) * 100)}%` }} />
              </div>
              {m.beyondCents > 0 ? (
                <p className="mt-3 text-[0.9rem]">
                  This week uses your full balance. The other {usd(m.beyondCents)} is {memberPercent}% less for members, so it’s <strong className="font-medium">{usd(m.extraCents)}</strong>.
                </p>
              ) : (
                <p className="mt-3 text-[0.9rem]">
                  <strong className="font-medium">{usd(m.leftCents)}</strong> left for the rest of the month.
                </p>
              )}
            </div>
          </div>
          <p className="mt-4 px-1 text-[0.78rem] text-ink-soft">
            Example schedules at today’s prices for {childLabel}. Sessions and times vary from week to week.
          </p>
        </aside>
      </div>
    </div>
  );
}
