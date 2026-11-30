"use client";
/**
 * Day-by-day balance: one line, a zero baseline, the reserve (dashed), shading where it goes below zero, and a
 * crosshair tooltip. With a what-if on, the saved forecast shows as a second, muted line (with a legend).
 */
import { useMemo, useRef, useState } from "react";
import type { Day } from "@/lib/finance/engine";
import { fmtDay } from "@/lib/finance/dates";
import { money } from "./kit";

const W = 1000;
const H = 260;
const PAD = { l: 64, r: 12, t: 14, b: 26 };

export function BalanceChart({ days, compare, reserveCents = 0, onPick, height = H }: { days: Day[]; compare?: Day[] | null; reserveCents?: number; onPick?: (date: string) => void; height?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const geo = useMemo(() => {
    const vals = days.flatMap((d) => [d.closing, Math.min(d.closing, d.intradayLow)]).concat(compare?.map((d) => d.closing) ?? [], [0, reserveCents]);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi === lo) hi = lo + 100000;
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    const step = niceStep((hi - lo) / 4);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;
    const x = (i: number) => PAD.l + (days.length <= 1 ? 0 : (i / (days.length - 1)) * (W - PAD.l - PAD.r));
    const y = (v: number) => PAD.t + ((hi - v) / (hi - lo)) * (height - PAD.t - PAD.b);
    const ticks: number[] = [];
    for (let v = lo; v <= hi + 1; v += step) ticks.push(v);
    const path = (ds: Day[]) => ds.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.closing).toFixed(1)}`).join("");
    // Shaded runs where the balance is below zero.
    const neg: string[] = [];
    let run: number[] = [];
    days.forEach((d, i) => {
      if (d.closing < 0) run.push(i);
      if ((d.closing >= 0 || i === days.length - 1) && run.length) {
        const a = run[0];
        const b = run[run.length - 1];
        neg.push(`M${x(a)},${y(0)}` + run.map((k) => `L${x(k)},${y(days[k].closing)}`).join("") + `L${x(b)},${y(0)}Z`);
        run = [];
      }
    });
    const months = days.map((d, i) => ({ d, i })).filter(({ d, i }) => d.date.endsWith("-01") || i === 0);
    return { x, y, ticks, line: path(days), cmp: compare ? path(compare) : null, neg, months };
  }, [days, compare, reserveCents, height]);

  if (!days.length) return null;
  const h = hover != null ? days[hover] : null;
  const pick = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (days.length - 1));
    return Math.max(0, Math.min(days.length - 1, i));
  };
  const everyNth = Math.ceil(geo.months.length / 8);

  return (
    <div className="relative">
      {compare ? (
        <div className="mb-2 flex gap-4 text-[0.75rem] text-ink-soft">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded bg-[#3d40b8]" /> With what-if
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded border-t-2 border-dashed border-[#9a9cab]" /> Saved forecast
          </span>
        </div>
      ) : null}
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        className="h-auto w-full touch-none select-none"
        role="img"
        aria-label={`Daily balance from ${fmtDay(days[0].date)} to ${fmtDay(days[days.length - 1].date)}. Lowest ${money(Math.min(...days.map((d) => d.closing)), true)}.`}
        onMouseMove={(e) => setHover(pick(e.clientX))}
        onMouseLeave={() => setHover(null)}
        onTouchMove={(e) => setHover(pick(e.touches[0].clientX))}
        onClick={(e) => onPick?.(days[pick(e.clientX)].date)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setHover((v) => Math.min(days.length - 1, (v ?? -1) + 1));
          if (e.key === "ArrowLeft") setHover((v) => Math.max(0, (v ?? 1) - 1));
          if (e.key === "Enter" && hover != null) onPick?.(days[hover].date);
        }}
      >
        {geo.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={geo.y(t)} y2={geo.y(t)} stroke={t === 0 ? "#292c45" : "#292c45"} strokeOpacity={t === 0 ? 0.45 : 0.07} strokeWidth={t === 0 ? 1.2 : 1} />
            <text x={PAD.l - 8} y={geo.y(t) + 4} textAnchor="end" className="fill-[#6b6d80] text-[11px] tabular-nums">
              {compact(t)}
            </text>
          </g>
        ))}
        {geo.months.map(({ d, i }, k) =>
          k % everyNth === 0 ? (
            <text key={d.date} x={geo.x(i)} y={height - 6} textAnchor={i === 0 ? "start" : "middle"} className="fill-[#6b6d80] text-[11px]">
              {new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}
              {d.date.slice(5, 7) === "01" || i === 0 ? ` ’${d.date.slice(2, 4)}` : ""}
            </text>
          ) : null,
        )}
        {geo.neg.map((p, i) => (
          <path key={i} d={p} fill="#8a2333" fillOpacity={0.14} />
        ))}
        {reserveCents > 0 ? <line x1={PAD.l} x2={W - PAD.r} y1={geo.y(reserveCents)} y2={geo.y(reserveCents)} stroke="#8a5212" strokeDasharray="5 4" strokeWidth={1.2} /> : null}
        {geo.cmp ? <path d={geo.cmp} fill="none" stroke="#9a9cab" strokeWidth={1.6} strokeDasharray="5 4" /> : null}
        <path d={geo.line} fill="none" stroke={compare ? "#3d40b8" : "#292c45"} strokeWidth={2} strokeLinejoin="round" />
        {h && hover != null ? (
          <g pointerEvents="none">
            <line x1={geo.x(hover)} x2={geo.x(hover)} y1={PAD.t} y2={height - PAD.b} stroke="#292c45" strokeOpacity={0.3} />
            <circle cx={geo.x(hover)} cy={geo.y(h.closing)} r={4.5} fill={h.closing < 0 ? "#8a2333" : "#292c45"} stroke="#fffefb" strokeWidth={2} />
          </g>
        ) : null}
      </svg>
      {reserveCents > 0 ? <p className="mt-1 text-[0.72rem] text-ink-soft">Dashed line: your cash reserve ({money(reserveCents, true)}).</p> : null}
      {h && hover != null ? (
        <div
          className="pointer-events-none absolute top-6 z-10 w-60 rounded-lg border border-ink/10 bg-white p-3 text-[0.78rem] shadow-lg"
          style={{ left: `clamp(0px, calc(${(geo.x(hover) / W) * 100}% - 7.5rem), calc(100% - 15rem))` }}
        >
          <p className="font-semibold text-ink">{fmtDay(h.date)}</p>
          <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums">
            <dt className="text-ink-soft">Opening</dt>
            <dd className="text-right">{money(h.opening)}</dd>
            <dt className="text-ink-soft">In</dt>
            <dd className="text-right text-[#2c6447]">+{money(h.inflow)}</dd>
            <dt className="text-ink-soft">Out</dt>
            <dd className="text-right text-[#8a2333]">−{money(h.outflow)}</dd>
            <dt className="font-medium text-ink">Closing</dt>
            <dd className={`text-right font-semibold ${h.closing < 0 ? "text-[#8a2333]" : "text-ink"}`}>{money(h.closing)}</dd>
            {compare?.[hover] ? (
              <>
                <dt className="text-ink-soft">Saved forecast</dt>
                <dd className="text-right text-ink-soft">{money(compare[hover].closing)}</dd>
              </>
            ) : null}
          </dl>
          {h.intradayLow < 0 && h.closing >= 0 ? <p className="mt-1.5 text-[#8a5212]">Could dip to {money(h.intradayLow, true)} during the day if payments clear before deposits.</p> : null}
          {h.entries.length ? (
            <ul className="mt-2 space-y-0.5 border-t border-ink/8 pt-1.5">
              {[...h.entries]
                .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
                .slice(0, 4)
                .map((e, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate text-ink-soft">{e.description}</span>
                    <span className={`tabular-nums ${e.transfer ? "text-[#3d40b8]" : e.cents < 0 ? "text-[#8a2333]" : "text-[#2c6447]"}`}>{money(e.cents, true)}</span>
                  </li>
                ))}
              {h.entries.length > 4 ? <li className="text-ink-soft">+{h.entries.length - 4} more · click to open</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
function compact(cents: number) {
  const d = cents / 100;
  const a = Math.abs(d);
  const s = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(a % 1_000_000 ? 1 : 0)}M` : a >= 1000 ? `${(a / 1000).toFixed(a % 1000 ? 1 : 0)}k` : `${a.toFixed(0)}`;
  return `${d < 0 ? "−" : ""}$${s}`;
}
