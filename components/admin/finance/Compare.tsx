"use client";
import { Fragment, useMemo, useState } from "react";
import { addMonths, fmtDay, monthKey } from "@/lib/finance/dates";
import { expandItems, monthlyRows } from "@/lib/finance/engine";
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

      <CohortRevenue months={months.filter((m) => m >= monthKey(data.today))} />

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

/** Income grouped by cohort: anything named "… · <Cohort>" (tuition lines and MCCYN), month by month and by year. */
function CohortRevenue({ months }: { months: string[] }) {
  const { data, scope } = useFin();
  const [open, setOpen] = useState<string | null>(null);
  const table = useMemo(() => {
    if (!months.length) return null;
    const cohortOf = (name: string) => (name.includes(" · ") ? name.slice(name.lastIndexOf(" · ") + 3).trim() : null);
    const inScope = (entityId: string) => scope.kind === "all" || (scope.kind === "entity" && scope.entityId === entityId);
    type Cell = { family: number; mccyn: number };
    const rows = new Map<string, Map<string, Cell>>();
    const add = (cohort: string, m: string, cents: number, mccyn: boolean) => {
      const r = rows.get(cohort) ?? new Map<string, Cell>();
      const c = r.get(m) ?? { family: 0, mccyn: 0 };
      if (mccyn) c.mccyn += cents;
      else c.family += cents;
      r.set(m, c);
      rows.set(cohort, r);
    };
    // Budget lines (tuition and December MCCYN), counted as the forecast counts them.
    const byMonth = monthlyRows(data, months);
    for (const m of months)
      for (const r of byMonth.get(m) ?? []) {
        if (r.direction !== "in" || r.source !== "line" || !inScope(r.entityId)) continue;
        const cohort = cohortOf(r.label);
        if (cohort) add(cohort, m, r.forecast, /MCCYN|July ·/i.test(r.label));
      }
    // Recurring income (monthly MCCYN), by its series' cohort.
    const first = `${months[0]}-01`;
    const last = lastOfMonthKey(months[months.length - 1]);
    for (const i of expandItems(data, first, last)) {
      if (!i.seriesId || i.direction !== "in" || i.status === "cancelled" || !inScope(i.entityId)) continue;
      const s = data.series.find((x) => x.id === i.seriesId);
      const cohort = s ? cohortOf(s.name) : null;
      const when = i.status === "actual" ? (i.actualDate ?? i.date) : i.date;
      if (!cohort || !when || !months.includes(monthKey(when))) continue;
      add(cohort, monthKey(when), i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents, /MCCYN/i.test(s!.name));
    }
    const order = ["Seedlings", "Saplings", "Sprouts", "Wildflowers", "The Nest", "Phoenix House"];
    const cohorts = [...rows.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
    const years = [...new Set(months.map((m) => m.slice(0, 4)))];
    return { rows, cohorts, years };
  }, [data, months, scope]);
  if (!table || !table.cohorts.length) return null;
  const { rows, cohorts, years } = table;
  const cell = (c: string, m: string) => rows.get(c)?.get(m) ?? { family: 0, mccyn: 0 };
  const sum = (c: string, ms: string[]) => ms.reduce((a, m) => a + cell(c, m).family + cell(c, m).mccyn, 0);
  const colTotal = (m: string) => cohorts.reduce((a, c) => a + cell(c, m).family + cell(c, m).mccyn, 0);
  return (
    <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
      <div className="border-b border-ink/8 px-5 py-3.5">
        <h2 className="text-[0.95rem] font-semibold text-ink">Revenue by cohort</h2>
        <p className="text-[0.75rem] text-ink-soft">Tuition (what families pay, before Brightwheel’s loan share) plus MCCYN, by cohort. Click a cohort to see the split.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-[0.8rem] tabular-nums">
          <thead>
            <tr className="text-[0.68rem] tracking-[0.04em] text-ink-soft uppercase">
              <th className="px-5 py-2 text-left font-medium">Cohort</th>
              {months.map((m) => (
                <th key={m} className="px-2 py-2 text-right font-medium">
                  {fmtDay(`${m}-01`, "month").replace(/ 20(\d\d)$/, " ’$1")}
                </th>
              ))}
              {years.map((y) => (
                <th key={y} className="border-l border-ink/8 px-3 py-2 text-right font-medium">
                  {y} total
                </th>
              ))}
              <th className="border-l border-ink/8 px-5 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/6">
            {cohorts.map((c) => (
              <Fragment key={c}>
                <tr className="cursor-pointer hover:bg-mist/30" onClick={() => setOpen(open === c ? null : c)} aria-expanded={open === c}>
                  <td className="px-5 py-1.5 font-medium">
                    {open === c ? "▾" : "▸"} {c}
                  </td>
                  {months.map((m) => (
                    <td key={m} className="px-2 py-1.5 text-right">
                      {money(cell(c, m).family + cell(c, m).mccyn, true)}
                    </td>
                  ))}
                  {years.map((y) => (
                    <td key={y} className="border-l border-ink/8 px-3 py-1.5 text-right">
                      {money(sum(c, months.filter((m) => m.startsWith(y))), true)}
                    </td>
                  ))}
                  <td className="border-l border-ink/8 px-5 py-1.5 text-right font-medium">{money(sum(c, months), true)}</td>
                </tr>
                {open === c
                  ? (["family", "mccyn"] as const).map((k) => (
                      <tr key={k} className="bg-ink/[0.02] text-[0.76rem] text-ink-soft">
                        <td className="py-1 pr-3 pl-9">{k === "family" ? "Families (Brightwheel / Zelle)" : "MCCYN"}</td>
                        {months.map((m) => (
                          <td key={m} className="px-2 py-1 text-right">
                            {cell(c, m)[k] ? money(cell(c, m)[k], true) : "—"}
                          </td>
                        ))}
                        {years.map((y) => (
                          <td key={y} className="border-l border-ink/8 px-3 py-1 text-right">
                            {money(months.filter((m) => m.startsWith(y)).reduce((a, m) => a + cell(c, m)[k], 0), true)}
                          </td>
                        ))}
                        <td className="border-l border-ink/8 px-5 py-1 text-right">{money(months.reduce((a, m) => a + cell(c, m)[k], 0), true)}</td>
                      </tr>
                    ))
                  : null}
              </Fragment>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-ink/15 font-medium">
            <tr>
              <td className="px-5 py-1.5">All cohorts</td>
              {months.map((m) => (
                <td key={m} className="px-2 py-1.5 text-right">
                  {money(colTotal(m), true)}
                </td>
              ))}
              {years.map((y) => (
                <td key={y} className="border-l border-ink/8 px-3 py-1.5 text-right">
                  {money(months.filter((m) => m.startsWith(y)).reduce((a, m) => a + colTotal(m), 0), true)}
                </td>
              ))}
              <td className="border-l border-ink/8 px-5 py-1.5 text-right">{money(months.reduce((a, m) => a + colTotal(m), 0), true)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

const lastOfMonthKey = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
};
