"use client";
import { Fragment, useMemo, useState } from "react";
import { addMonths, fmtDay, monthKey } from "@/lib/finance/dates";
import { monthlyRows } from "@/lib/finance/engine";
import { EntityDot, money, useFin, useLookups } from "./kit";

export function Compare() {
  const { data, scope, horizon, history } = useFin();
  const L = useLookups();
  const [open, setOpen] = useState<string | null>(null);
  const months = useMemo(() => {
    const starts = data.lines.map((l) => monthKey(l.month)).sort();
    const start = starts[0] && starts[0] < monthKey(data.today) ? starts[0] : monthKey(data.today);
    const out: string[] = [];
    for (let m = `${start}-01`; monthKey(m) <= monthKey(horizon) && out.length < 30; m = addMonths(m, 1, 1)) out.push(monthKey(m));
    return out;
  }, [data.lines, data.today, horizon]);
  const rows = useMemo(() => monthlyRows(data, months), [data, months]);
  const inScope = (entityId: string) => scope.kind === "all" || (scope.kind === "entity" && scope.entityId === entityId);
  const sum = (m: string, dir: "in" | "out", k: "budget" | "forecast" | "actual") => (rows.get(m) ?? []).filter((r) => inScope(r.entityId) && r.direction === dir).reduce((s, r) => s + r[k], 0);
  const scopeKey = scope.kind === "entity" ? scope.entityId : "all";
  const snaps = history.monthEnds.filter((s) => s.scope === scopeKey);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
        <div className="border-b border-ink/8 px-5 py-3.5">
          <h2 className="text-[0.95rem] font-semibold text-ink">Budgeted, forecast and actual</h2>
          <p className="text-[0.75rem] text-ink-soft">Budgeted is the original plan; forecast is what’s expected now; actual is what’s been recorded as received or paid. Transfers aren’t income or spending. Click a month for its lines.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-[0.82rem] tabular-nums">
            <thead>
              <tr className="text-[0.68rem] tracking-[0.04em] text-ink-soft uppercase">
                <th className="px-5 py-2 text-left font-medium" rowSpan={2}>
                  Month
                </th>
                <th className="border-l border-ink/8 px-3 pt-2 text-center font-medium" colSpan={3}>
                  Money in
                </th>
                <th className="border-l border-ink/8 px-3 pt-2 text-center font-medium" colSpan={3}>
                  Money out
                </th>
                <th className="border-l border-ink/8 px-3 pt-2 text-center font-medium" colSpan={2}>
                  Net
                </th>
              </tr>
              <tr className="border-b border-ink/10 text-[0.68rem] tracking-[0.04em] text-ink-soft uppercase">
                {["Budgeted", "Forecast", "Actual", "Budgeted", "Forecast", "Actual", "Budgeted", "Forecast"].map((h, i) => (
                  <th key={i} className={`px-3 py-1.5 text-right font-medium ${i % 3 === 0 && i < 7 ? "border-l border-ink/8" : i === 6 ? "border-l border-ink/8" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/6">
              {months.map((m) => {
                const bi = sum(m, "in", "budget");
                const fi = sum(m, "in", "forecast");
                const ai = sum(m, "in", "actual");
                const bo = sum(m, "out", "budget");
                const fo = sum(m, "out", "forecast");
                const ao = sum(m, "out", "actual");
                const lines = (rows.get(m) ?? []).filter((r) => inScope(r.entityId));
                const past = m < monthKey(data.today);
                return (
                  <Fragment key={m}>
                    <tr className="cursor-pointer hover:bg-mist/30" onClick={() => setOpen(open === m ? null : m)} aria-expanded={open === m}>
                      <td className="px-5 py-2 font-medium">
                        {open === m ? "▾" : "▸"} {fmtDay(`${m}-01`, "month")}
                      </td>
                      <td className="border-l border-ink/8 px-3 py-2 text-right text-ink-soft">{money(bi, true)}</td>
                      <td className="px-3 py-2 text-right">
                        {money(fi, true)} <Delta a={fi} b={bi} good="up" />
                      </td>
                      <td className={`px-3 py-2 text-right ${past || ai ? "" : "text-ink-soft"}`}>{ai || past ? money(ai, true) : "—"}</td>
                      <td className="border-l border-ink/8 px-3 py-2 text-right text-ink-soft">{money(bo, true)}</td>
                      <td className="px-3 py-2 text-right">
                        {money(fo, true)} <Delta a={fo} b={bo} good="down" />
                      </td>
                      <td className={`px-3 py-2 text-right ${past || ao ? "" : "text-ink-soft"}`}>{ao || past ? money(ao, true) : "—"}</td>
                      <td className={`border-l border-ink/8 px-3 py-2 text-right ${bi - bo < 0 ? "text-[#8a2333]" : "text-ink-soft"}`}>{money(bi - bo, true)}</td>
                      <td className={`px-3 py-2 text-right font-medium ${fi - fo < 0 ? "text-[#8a2333]" : ""}`}>{money(fi - fo, true)}</td>
                    </tr>
                    {open === m
                      ? lines
                          .sort((a, b) => a.direction.localeCompare(b.direction) || b.forecast - a.forecast)
                          .map((r) => (
                            <tr key={r.key} className="bg-ink/[0.02] text-[0.78rem]">
                              <td className="py-1.5 pr-3 pl-9">
                                <span className="flex items-center gap-1.5">
                                  <EntityDot color={L.entity(r.entityId)?.color} />
                                  {r.label}
                                </span>
                              </td>
                              {r.direction === "in" ? (
                                <>
                                  <td className="border-l border-ink/8 px-3 py-1.5 text-right text-ink-soft">{money(r.budget, true)}</td>
                                  <td className="px-3 py-1.5 text-right">
                                    {money(r.forecast, true)} <Delta a={r.forecast} b={r.budget} good="up" />
                                  </td>
                                  <td className="px-3 py-1.5 text-right">{r.actual ? money(r.actual, true) : "—"}</td>
                                  <td className="border-l border-ink/8" colSpan={3} />
                                </>
                              ) : (
                                <>
                                  <td className="border-l border-ink/8" colSpan={3} />
                                  <td className="border-l border-ink/8 px-3 py-1.5 text-right text-ink-soft">{money(r.budget, true)}</td>
                                  <td className="px-3 py-1.5 text-right">
                                    {money(r.forecast, true)} <Delta a={r.forecast} b={r.budget} good="down" />
                                  </td>
                                  <td className="px-3 py-1.5 text-right">{r.actual ? money(r.actual, true) : "—"}</td>
                                </>
                              )}
                              <td className="border-l border-ink/8" colSpan={2} />
                            </tr>
                          ))
                      : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
        <div className="border-b border-ink/8 px-5 py-3.5">
          <h2 className="text-[0.95rem] font-semibold text-ink">How projected month-end cash has moved</h2>
          <p className="text-[0.75rem] text-ink-soft">Recorded once a day when Finance is opened. Each row is the forecast as it stood that day.</p>
        </div>
        {snaps.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[0.8rem] tabular-nums">
              <thead>
                <tr className="text-[0.68rem] tracking-[0.04em] text-ink-soft uppercase">
                  <th className="px-5 py-2 text-left font-medium">Forecast as of</th>
                  {months
                    .filter((m) => m >= monthKey(data.today))
                    .slice(0, 8)
                    .map((m) => (
                      <th key={m} className="px-3 py-2 text-right font-medium">
                        {fmtDay(`${m}-01`, "month").replace(/ 20(\d\d)$/, " ’$1")}
                      </th>
                    ))}
                  <th className="px-5 py-2 text-right font-medium">Lowest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/6">
                {[...snaps].reverse().map((s) => (
                  <tr key={s.takenOn}>
                    <td className="px-5 py-1.5">{fmtDay(s.takenOn)}</td>
                    {months
                      .filter((m) => m >= monthKey(data.today))
                      .slice(0, 8)
                      .map((m) => (
                        <td key={m} className={`px-3 py-1.5 text-right ${(s.monthEnds[m] ?? 0) < 0 ? "text-[#8a2333]" : ""}`}>
                          {s.monthEnds[m] != null ? money(s.monthEnds[m], true) : "—"}
                        </td>
                      ))}
                    <td className={`px-5 py-1.5 text-right ${(s.lowestCents ?? 0) < 0 ? "text-[#8a2333]" : ""}`}>{s.lowestCents != null ? `${money(s.lowestCents, true)} · ${fmtDay(s.lowestDate!, "day")}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-5 py-5 text-[0.84rem] text-ink-soft">Nothing recorded yet. This fills in after balances are entered.</p>
        )}
      </section>
    </div>
  );
}

function Delta({ a, b, good }: { a: number; b: number; good: "up" | "down" }) {
  const d = a - b;
  if (!d || !b) return null;
  const better = good === "up" ? d > 0 : d < 0;
  return <span className={`ml-1 text-[0.7rem] ${better ? "text-[#2c6447]" : "text-[#8a2333]"}`}>{money(d, true).replace(/^\$/, "+$")}</span>;
}
