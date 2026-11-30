"use client";
import { useMemo, useState } from "react";
import { addDays, fmtDay, monthKey } from "@/lib/finance/dates";
import type { ScenarioChange } from "@/lib/finance/types";
import { BalanceChart } from "./BalanceChart";
import { Field, fieldCls, money, MoneyInput, SmallButton, Tag, useFin, useLookups } from "./kit";

export function Scenarios() {
  const { whatIf, setWhatIf, savedScenarios, edit, busy, fc, baseFc, data, base, openItem, scope, toast } = useFin();
  const L = useLookups();
  const [applyPick, setApplyPick] = useState<{ id: string; picks: Set<number> } | null>(null);
  const [delay, setDelay] = useState({ id: "", days: 7 });
  const [adj, setAdj] = useState({ entityId: data.entities[0]?.id ?? "", direction: "in" as "in" | "out", month: monthKey(data.today), cents: null as number | null, pct: "", down: true });
  const [rec, setRec] = useState({ id: "", cents: null as number | null, from: data.today });

  const upcoming = useMemo(() => fc.items.filter((i) => i.status === "planned" && i.date && i.date >= data.today && i.date <= addDays(data.today, 90) && !i.id.startsWith("scn:")).sort((a, b) => a.date!.localeCompare(b.date!)), [fc.items, data.today]);
  const add = (c: ScenarioChange) => setWhatIf(whatIf ? { ...whatIf, changes: [...whatIf.changes, c] } : whatIf);
  const describe = (c: ScenarioChange) => {
    const it = (id: string) => base.items.find((i) => i.id === id)?.description ?? fc.items.find((i) => i.id === id)?.description ?? "a transaction";
    switch (c.type) {
      case "shift":
        return `${it(c.id)}: ${c.days > 0 ? `${c.days} days later` : `${-c.days} days earlier`}`;
      case "item":
        return `${it(c.id)}: ${[c.amountCents != null ? money(c.amountCents) : null, c.date ? `on ${fmtDay(c.date, "day")}` : null, c.status === "cancelled" ? "cancelled" : null].filter(Boolean).join(", ")}`;
      case "remove":
        return `Remove ${it(c.id)}`;
      case "add":
        return `Add ${c.item.description}: ${c.item.direction === "in" ? "+" : "−"}${money(c.item.amountCents)} on ${fmtDay(c.item.date, "day")}`;
      case "series":
        return `${base.series.find((s) => s.id === c.id)?.name ?? "Recurring"}: ${money(c.amountCents)} from ${fmtDay(c.fromDate, "day")}`;
      case "add_series":
        return `Add recurring ${c.series.name}: ${money(c.series.amountCents)} ${c.series.frequency}`;
      case "adjust":
        return `${L.entity(c.entityId)?.name} ${c.direction === "in" ? "income" : "expenses"} in ${fmtDay(`${c.month}-01`, "month")}: ${money(c.deltaCents).replace(/^\$/, "+$")}`;
    }
  };

  const adjustCents = () => {
    if (adj.pct.trim()) {
      const pct = Number(adj.pct);
      if (!Number.isFinite(pct)) return null;
      const items = fc.items.filter((i) => i.entityId === adj.entityId && i.direction === adj.direction && i.status === "planned" && i.date && monthKey(i.date) === adj.month);
      const total = items.reduce((s, i) => s + i.amountCents, 0);
      return Math.round((total * pct) / 100) * (adj.down ? -1 : 1);
    }
    return adj.cents == null ? null : adj.cents * (adj.down ? -1 : 1);
  };

  async function save() {
    if (!whatIf) return;
    if (await edit({ op: "scenario.save", id: whatIf.id, name: whatIf.name, notes: whatIf.notes, changes: whatIf.changes })) {
      const saved = base.scenarios.find((s) => s.name === whatIf.name);
      setWhatIf(null);
      if (saved) toast(`Saved “${whatIf.name}”. Open it again any time.`);
    }
  }

  const bm = baseFc.metrics;
  const wm = fc.metrics;
  const compareRows: [string, number | string | null, number | string | null, boolean?][] = [
    ["Lowest balance", bm.lowest.cents, wm.lowest.cents],
    ["Lowest on", fmtDay(bm.lowest.date, "day"), fmtDay(wm.lowest.date, "day")],
    ["First day below zero", bm.firstNegative ? fmtDay(bm.firstNegative, "day") : "Never", wm.firstNegative ? fmtDay(wm.firstNegative, "day") : "Never"],
    ["Days below zero", String(bm.negativeDays), String(wm.negativeDays)],
    ["Funding needed", Math.max(bm.fundingNeededCents, baseFc.fundingNeededByAccountCents), Math.max(wm.fundingNeededCents, fc.fundingNeededByAccountCents)],
    ["Ending balance", bm.endingCents, wm.endingCents],
  ];

  return (
    <div className="space-y-6">
      {whatIf ? (
        <>
          <section className="rounded-xl border-2 border-[#3d40b8]/40 bg-[#fffefb]">
            <div className="flex flex-wrap items-end gap-3 border-b border-ink/8 px-5 py-3.5">
              <Field label="What-if name" className="min-w-56 flex-1">
                <input value={whatIf.name} onChange={(e) => setWhatIf({ ...whatIf, name: e.target.value })} className={fieldCls} maxLength={120} />
              </Field>
              <SmallButton tone="primary" disabled={busy || !whatIf.name.trim()} onClick={save}>
                {whatIf.id ? "Save changes" : "Save what-if"}
              </SmallButton>
              <SmallButton tone="ghost" onClick={() => setWhatIf(null)}>
                Exit without saving
              </SmallButton>
            </div>
            <div className="grid gap-5 p-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-[0.85rem] font-semibold text-ink">Changes ({whatIf.changes.length})</h3>
                {whatIf.changes.length ? (
                  <ol className="space-y-1.5">
                    {whatIf.changes.map((c, k) => (
                      <li key={k} className="flex items-start gap-2 rounded-lg bg-ink/4 px-3 py-2 text-[0.82rem]">
                        <span className="text-ink-soft tabular-nums">{k + 1}.</span>
                        <span className="flex-1">{describe(c)}</span>
                        <button type="button" className="text-ink-soft hover:text-[#8a2333]" aria-label="Remove change" onClick={() => setWhatIf({ ...whatIf, changes: whatIf.changes.filter((_, j) => j !== k) })}>
                          ✕
                        </button>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-[0.82rem] text-ink-soft">No changes yet. Use the tools here, or edit anything in Calendar, Transactions or Recurring: while this what-if is on, edits go here instead of your real data.</p>
                )}
              </div>
              <div className="space-y-4">
                <div className="rounded-lg border border-ink/10 p-3">
                  <p className="mb-2 text-[0.8rem] font-medium text-ink">Delay (or bring forward) a transaction</p>
                  <div className="flex flex-wrap gap-2">
                    <select value={delay.id} onChange={(e) => setDelay({ ...delay, id: e.target.value })} className={`${fieldCls} min-w-0 flex-1`} aria-label="Transaction">
                      <option value="">Choose…</option>
                      {upcoming.map((i) => (
                        <option key={i.id} value={i.id}>
                          {fmtDay(i.date!, "day")} · {i.description} · {money(i.amountCents, true)}
                        </option>
                      ))}
                    </select>
                    <input type="number" value={delay.days} onChange={(e) => setDelay({ ...delay, days: Number(e.target.value) || 0 })} className={`${fieldCls} !w-20`} aria-label="Days" />
                    <SmallButton disabled={!delay.id || !delay.days} onClick={() => add({ type: "shift", id: delay.id, days: delay.days })}>
                      Add
                    </SmallButton>
                  </div>
                </div>
                <div className="rounded-lg border border-ink/10 p-3">
                  <p className="mb-2 text-[0.8rem] font-medium text-ink">Change a month’s income or expenses</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <select value={adj.entityId} onChange={(e) => setAdj({ ...adj, entityId: e.target.value })} className={fieldCls} aria-label="Entity">
                      {data.entities.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                    <select value={adj.direction} onChange={(e) => setAdj({ ...adj, direction: e.target.value as "in" | "out" })} className={fieldCls} aria-label="Income or expenses">
                      <option value="in">Income</option>
                      <option value="out">Expenses</option>
                    </select>
                    <input type="month" value={adj.month} onChange={(e) => setAdj({ ...adj, month: e.target.value })} className={fieldCls} aria-label="Month" />
                    <select value={adj.down ? "down" : "up"} onChange={(e) => setAdj({ ...adj, down: e.target.value === "down" })} className={fieldCls} aria-label="Up or down">
                      <option value="down">Lower by</option>
                      <option value="up">Higher by</option>
                    </select>
                    <MoneyInput value={adj.cents} onChange={(c) => setAdj({ ...adj, cents: c, pct: "" })} label="Amount" />
                    <div className="relative">
                      <input value={adj.pct} onChange={(e) => setAdj({ ...adj, pct: e.target.value, cents: null })} placeholder="or %" className={fieldCls} aria-label="Percent" inputMode="decimal" />
                    </div>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <SmallButton
                      disabled={!adjustCents()}
                      onClick={() => {
                        const d = adjustCents();
                        if (d) add({ type: "adjust", entityId: adj.entityId, direction: adj.direction, month: adj.month, deltaCents: d });
                      }}
                    >
                      Add
                    </SmallButton>
                  </div>
                  <p className="mt-1 text-[0.72rem] text-ink-soft">Spread across that month’s scheduled items, in proportion to their size.</p>
                </div>
                <div className="rounded-lg border border-ink/10 p-3">
                  <p className="mb-2 text-[0.8rem] font-medium text-ink">Change a recurring amount</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_8rem_9.5rem_auto]">
                    <select value={rec.id} onChange={(e) => setRec({ ...rec, id: e.target.value, cents: base.series.find((s) => s.id === e.target.value)?.amountCents ?? null })} className={`${fieldCls} col-span-2 sm:col-span-1`} aria-label="Recurring">
                      <option value="">Choose…</option>
                      {base.series.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({money(s.amountCents, true)})
                        </option>
                      ))}
                    </select>
                    <MoneyInput value={rec.cents} onChange={(c) => setRec({ ...rec, cents: c })} label="New amount" />
                    <input type="date" value={rec.from} onChange={(e) => setRec({ ...rec, from: e.target.value })} className={fieldCls} aria-label="From" />
                    <SmallButton disabled={!rec.id || rec.cents == null} onClick={() => add({ type: "series", id: rec.id, amountCents: rec.cents!, fromDate: rec.from })}>
                      Add
                    </SmallButton>
                  </div>
                </div>
                <SmallButton onClick={() => openItem({})}>+ Add a one-off transaction to the what-if</SmallButton>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-ink/10 bg-[#fffefb] p-5">
            <h3 className="mb-3 text-[0.95rem] font-semibold text-ink">Compared with the saved forecast{scope.kind === "entity" ? ` (${L.entity(scope.entityId)?.name})` : ""}</h3>
            <div className="mb-4 overflow-x-auto">
              <table className="w-full max-w-xl text-[0.84rem] tabular-nums">
                <thead>
                  <tr className="text-[0.7rem] tracking-[0.04em] text-ink-soft uppercase">
                    <th className="py-1.5 text-left font-medium" />
                    <th className="px-3 py-1.5 text-right font-medium">Saved</th>
                    <th className="px-3 py-1.5 text-right font-medium">What-if</th>
                    <th className="px-3 py-1.5 text-right font-medium">Difference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/6">
                  {compareRows.map(([label, a, b]) => (
                    <tr key={label}>
                      <td className="py-1.5 text-ink-soft">{label}</td>
                      <td className="px-3 py-1.5 text-right">{typeof a === "number" ? money(a, true) : a}</td>
                      <td className="px-3 py-1.5 text-right font-medium">{typeof b === "number" ? money(b, true) : b}</td>
                      <td className={`px-3 py-1.5 text-right ${typeof a === "number" && typeof b === "number" && b - a !== 0 ? ((label === "Funding needed" ? a - b : b - a) > 0 ? "text-[#2c6447]" : "text-[#8a2333]") : "text-ink-soft"}`}>
                        {typeof a === "number" && typeof b === "number" ? (b - a ? money(b - a, true).replace(/^\$/, "+$") : "—") : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <BalanceChart days={fc.days} compare={baseFc.days} />
          </section>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-ink/20 bg-[#fffefb] px-5 py-4">
          <p className="text-[0.85rem] text-ink-soft">Try changes without touching your real data: a late deposit, a lower month, a new loan payment. Then compare, save, or apply what works.</p>
          <SmallButton tone="primary" onClick={() => setWhatIf({ name: `What-if ${fmtDay(data.today, "day")}`, notes: null, changes: [] })}>
            Start a what-if
          </SmallButton>
        </div>
      )}

      <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
        <h2 className="border-b border-ink/8 px-5 py-3.5 text-[0.95rem] font-semibold text-ink">Saved what-ifs</h2>
        {savedScenarios.length ? (
          <ul className="divide-y divide-ink/6">
            {savedScenarios.map((s) => (
              <li key={s.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-ink">{s.name}</span>
                  <Tag>
                    {s.changes.length} change{s.changes.length === 1 ? "" : "s"}
                  </Tag>
                  {whatIf?.id === s.id ? <Tag tone="transfer">Open</Tag> : null}
                  <span className="ml-auto flex flex-wrap gap-1.5">
                    <SmallButton onClick={() => setWhatIf({ id: s.id, name: s.name, notes: s.notes, changes: s.changes })} disabled={!!whatIf}>
                      Open &amp; compare
                    </SmallButton>
                    <SmallButton onClick={() => setApplyPick(applyPick?.id === s.id ? null : { id: s.id, picks: new Set(s.changes.map((_, k) => k)) })} disabled={!!whatIf}>
                      Apply…
                    </SmallButton>
                    <SmallButton tone="ghost" disabled={busy || !!whatIf} onClick={() => edit({ op: "scenario.delete", id: s.id })}>
                      Delete
                    </SmallButton>
                  </span>
                </div>
                {applyPick?.id === s.id ? (
                  <div className="mt-3 rounded-lg bg-ink/4 p-3">
                    <p className="mb-2 text-[0.8rem] text-ink">Choose the changes to make real. This edits your saved data (and can be undone).</p>
                    <ul className="space-y-1">
                      {s.changes.map((c, k) => (
                        <li key={k}>
                          <label className="flex items-start gap-2 text-[0.82rem]">
                            <input
                              type="checkbox"
                              className="mt-0.5 h-4 w-4"
                              checked={applyPick.picks.has(k)}
                              onChange={(e) => {
                                const p = new Set(applyPick.picks);
                                if (e.target.checked) p.add(k);
                                else p.delete(k);
                                setApplyPick({ ...applyPick, picks: p });
                              }}
                            />
                            {describe(c)}
                          </label>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-2 flex justify-end">
                      <SmallButton
                        tone="primary"
                        disabled={busy || !applyPick.picks.size}
                        onClick={async () => {
                          if (await edit({ op: "scenario.apply", id: s.id, indexes: [...applyPick.picks] })) setApplyPick(null);
                        }}
                      >
                        Apply {applyPick.picks.size} change{applyPick.picks.size === 1 ? "" : "s"}
                      </SmallButton>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-[0.84rem] text-ink-soft">None saved yet.</p>
        )}
      </section>
    </div>
  );
}
