"use client";
import { useEffect, useMemo, useState } from "react";
import { addMonths, fmtDay, lastOfMonth, monthKey } from "@/lib/finance/dates";
import { lineStatus, monthlyRows } from "@/lib/finance/engine";
import { allocateProportionally } from "@/lib/finance/money";
import type { Certainty, FinLine } from "@/lib/finance/types";
import { DateInput, EntityDot, Field, fieldCls, Modal, money, MoneyInput, SmallButton, SourceTags, Tag, useFin, useLookups } from "./kit";

type LineDraft = Partial<FinLine> & { id?: string };

export function BudgetGrid({ initialLine }: { initialLine?: string }) {
  const { data, scope, fc, horizon, whatIf } = useFin();
  const L = useLookups();
  const [editing, setEditing] = useState<LineDraft | null>(null);
  useEffect(() => {
    if (initialLine) {
      const l = data.lines.find((x) => x.id === initialLine);
      if (l) setEditing(l);
    }
  }, [initialLine]);

  const months = useMemo(() => {
    const lineMonths = data.lines.map((l) => monthKey(l.month)).sort();
    const start = [monthKey(data.today), lineMonths.find((m) => m >= monthKey(data.today)) ?? monthKey(data.today)].sort()[0];
    const out: string[] = [];
    for (let m = `${start}-01`; monthKey(m) <= monthKey(horizon) && out.length < 24; m = addMonths(m, 1, 1)) out.push(monthKey(m));
    return out;
  }, [data.lines, data.today, horizon]);
  const [first, setFirst] = useState(0);
  const shown = months.slice(first, first + 8);

  const inScope = (entityId: string) => scope.kind === "all" || (scope.kind === "entity" && scope.entityId === entityId) || (scope.kind === "account" && data.accounts.find((a) => a.id === scope.accountId)?.entityId === entityId);
  const table = useMemo(() => {
    const rowsBy = monthlyRows(data, shown);
    type Row = { key: string; label: string; entityId: string; direction: "in" | "out"; kind: "line" | "series" | "item"; cells: Map<string, { forecast: number; budget: number; actual: number; lineId?: string; unscheduled?: number; possible?: number; flags?: FinLine }> };
    const rows = new Map<string, Row>();
    for (const m of shown) {
      for (const r of rowsBy.get(m) ?? []) {
        if (!inScope(r.entityId)) continue;
        let key: string;
        let label = r.label;
        let lineId: string | undefined;
        let line: FinLine | undefined;
        if (r.source === "line") {
          lineId = r.key.slice(5);
          line = data.lines.find((l) => l.id === lineId);
          key = `line|${r.entityId}|${r.direction}|${r.label.toLowerCase()}`;
        } else if (r.source === "series") {
          const it = fc.items.find((i) => `item:${i.id}` === r.key);
          key = `series|${it?.seriesId}`;
          label = data.series.find((s) => s.id === it?.seriesId)?.name ?? r.label;
        } else {
          key = `item|${r.entityId}|${r.direction}`;
          label = "One-off transactions";
        }
        const row = rows.get(key) ?? { key, label, entityId: r.entityId, direction: r.direction, kind: r.source, cells: new Map() };
        const c = row.cells.get(m) ?? { forecast: 0, budget: 0, actual: 0 };
        c.forecast += r.forecast;
        c.budget += r.budget;
        c.actual += r.actual;
        if (r.possible) c.possible = (c.possible ?? 0) + r.possible;
        if (line) {
          c.lineId = line.id;
          c.flags = line;
          c.unscheduled = (c.unscheduled ?? 0) + Math.max(0, lineStatus(line, fc.items).unscheduledCents) + lineStatus(line, fc.items).undatedItemsCents;
        }
        row.cells.set(m, c);
        rows.set(key, row);
      }
    }
    const list = [...rows.values()];
    const order = (r: Row) => `${data.entities.findIndex((e) => e.id === r.entityId)}|${r.direction === "in" ? 0 : 1}|${r.kind === "item" ? "z" : ""}${r.label.toLowerCase()}`;
    list.sort((a, b) => order(a).localeCompare(order(b)));
    return list;
  }, [data, fc.items, shown, scope]);

  const total = (dir: "in" | "out", m: string) => table.filter((r) => r.direction === dir).reduce((s, r) => s + (r.cells.get(m)?.forecast ?? 0), 0);
  const unsched = (m: string) => table.reduce((s, r) => s + (r.cells.get(m)?.unscheduled ?? 0), 0);

  const groups: { entityId: string; direction: "in" | "out"; rows: typeof table }[] = [];
  for (const r of table) {
    const g = groups[groups.length - 1];
    if (g && g.entityId === r.entityId && g.direction === r.direction) g.rows.push(r);
    else groups.push({ entityId: r.entityId, direction: r.direction, rows: [r] });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SmallButton tone="ghost" onClick={() => setFirst(Math.max(0, first - 1))} disabled={first === 0}>
          ←
        </SmallButton>
        <SmallButton tone="ghost" onClick={() => setFirst(Math.min(Math.max(0, months.length - 8), first + 1))} disabled={first + 8 >= months.length}>
          →
        </SmallButton>
        <span className="text-[0.85rem] text-ink-soft">
          {shown.length ? `${fmtDay(`${shown[0]}-01`, "month")} – ${fmtDay(`${shown[shown.length - 1]}-01`, "month")}` : ""}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2 text-[0.72rem] text-ink-soft">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#8a5212]" /> part not yet on a date
          </span>
          <Tag tone="info">Imported</Tag> unverified
          <Tag tone="warn">Estimate</Tag>
          <Tag tone="ok">Verified</Tag>
          {!whatIf ? (
            <SmallButton tone="primary" onClick={() => setEditing({ month: `${shown[0] ?? monthKey(data.today)}-01`, direction: "out", entityId: scope.kind === "entity" ? scope.entityId : data.entities[0]?.id })}>
              + Budget line
            </SmallButton>
          ) : null}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-ink/10 bg-[#fffefb]">
        <table className="w-full min-w-[900px] text-[0.8rem] tabular-nums">
          <thead className="sticky top-0 bg-[#fffefb]">
            <tr className="border-b border-ink/10 text-[0.7rem] tracking-[0.04em] text-ink-soft uppercase">
              <th className="sticky left-0 z-10 bg-[#fffefb] px-4 py-2 text-left font-medium">Line</th>
              {shown.map((m) => (
                <th key={m} className="px-2 py-2 text-right font-medium">
                  {fmtDay(`${m}-01`, "month").replace(/ (\d{2})(\d{2})$/, " ’$2")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <GroupRows key={`${g.entityId}|${g.direction}`} g={g} shown={shown} onEdit={setEditing} entityName={L.entity(g.entityId)?.name ?? ""} color={L.entity(g.entityId)?.color} />
            ))}
            {!table.length ? (
              <tr>
                <td colSpan={shown.length + 1} className="px-4 py-10 text-center text-ink-soft">
                  No budget yet. Import your budget (Import tab) or add a line.
                </td>
              </tr>
            ) : null}
          </tbody>
          <tfoot className="border-t-2 border-ink/15 font-medium">
            <tr>
              <td className="sticky left-0 bg-[#fffefb] px-4 py-1.5">Money in</td>
              {shown.map((m) => (
                <td key={m} className="px-2 py-1.5 text-right text-[#2c6447]">
                  {money(total("in", m), true)}
                </td>
              ))}
            </tr>
            <tr>
              <td className="sticky left-0 bg-[#fffefb] px-4 py-1.5">Money out</td>
              {shown.map((m) => (
                <td key={m} className="px-2 py-1.5 text-right text-[#8a2333]">
                  {money(total("out", m), true)}
                </td>
              ))}
            </tr>
            <tr className="border-t border-ink/10">
              <td className="sticky left-0 bg-[#fffefb] px-4 py-1.5">Net</td>
              {shown.map((m) => {
                const n = total("in", m) - total("out", m);
                return (
                  <td key={m} className={`px-2 py-1.5 text-right font-semibold ${n < 0 ? "text-[#8a2333]" : "text-ink"}`}>
                    {money(n, true)}
                  </td>
                );
              })}
            </tr>
            <tr className="text-[0.74rem] font-normal text-ink-soft">
              <td className="sticky left-0 bg-[#fffefb] px-4 py-1.5">Not yet on a date</td>
              {shown.map((m) => (
                <td key={m} className={`px-2 py-1.5 text-right ${unsched(m) ? "text-[#8a5212]" : ""}`}>
                  {unsched(m) ? money(unsched(m), true) : "—"}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-[0.75rem] text-ink-soft">
        Click a line to change it or split it into dated deposits or payments. Only dated parts change daily balances; a monthly total is never counted on top of its parts. Recurring rows come from Recurring &amp; loans.
      </p>
      {editing ? <LineEditor draft={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function GroupRows({
  g,
  shown,
  onEdit,
  entityName,
  color,
}: {
  g: { entityId: string; direction: "in" | "out"; rows: { key: string; label: string; kind: string; cells: Map<string, { forecast: number; budget: number; actual: number; lineId?: string; unscheduled?: number; possible?: number; flags?: FinLine }> }[] };
  shown: string[];
  onEdit: (d: LineDraft) => void;
  entityName: string;
  color?: string;
}) {
  const { go, whatIf } = useFin();
  return (
    <>
      <tr className="bg-ink/[0.03]">
        <td colSpan={shown.length + 1} className="sticky left-0 px-4 py-1.5 text-[0.72rem] font-semibold tracking-[0.04em] text-ink-soft uppercase">
          <span className="flex items-center gap-2">
            <EntityDot color={color} /> {entityName} · {g.direction === "in" ? "Money in" : "Money out"}
          </span>
        </td>
      </tr>
      {g.rows.map((r) => (
        <tr key={r.key} className="border-b border-ink/5 hover:bg-mist/20">
          <td className="sticky left-0 z-10 max-w-[16rem] truncate bg-[#fffefb] px-4 py-1.5" title={r.label}>
            {r.label} {r.kind === "series" ? <Tag>Recurring</Tag> : null}
          </td>
          {shown.map((m) => {
            const c = r.cells.get(m);
            const clickable = r.kind === "line" && !whatIf;
            const content = c ? (
              <span className="inline-flex items-center justify-end gap-1">
                {c.unscheduled ? <span className="h-1.5 w-1.5 rounded-full bg-[#8a5212]" title={`${money(c.unscheduled)} not yet on a date`} /> : null}
                {c.flags?.estimate ? <span className="text-[#8a5212]" title="Estimate">~</span> : null}
                {c.possible && !c.forecast ? (
                  <span className="text-ink/40 italic" title={`Possible cost: ${money(c.possible)} isn't counted anywhere until you give it a date`}>
                    {money(c.possible, true)} possible
                  </span>
                ) : (
                  <span className={c.flags && !c.flags.verified && c.flags.source === "imported" ? "text-[#3d40b8]" : c.flags?.verified ? "text-[#2c6447]" : ""}>{money(c.forecast, true)}</span>
                )}
              </span>
            ) : (
              <span className="text-ink/20">—</span>
            );
            return (
              <td key={m} className="px-1 py-0.5 text-right">
                {clickable || (r.kind !== "line" && c) ? (
                  <button
                    type="button"
                    onClick={() => (r.kind === "line" ? onEdit(c?.flags ?? { name: r.label, entityId: g.entityId, direction: g.direction, month: `${m}-01` }) : r.kind === "series" ? go("recurring") : go("timeline", { filter: "all" }))}
                    className="w-full rounded px-1.5 py-1 text-right hover:bg-blue/8 focus-visible:bg-blue/8"
                    title={c?.flags ? `${c.flags.name}: budgeted ${money(c.budget)}, forecast ${money(c.forecast)}${c.actual ? `, actual ${money(c.actual)}` : ""}` : `Add ${r.label} for ${fmtDay(`${m}-01`, "month")}`}
                  >
                    {content}
                  </button>
                ) : (
                  <span className="block px-1.5 py-1">{content}</span>
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

type Part = { id?: string; date: string | null; amountCents: number | null; accountId: string; certainty: Certainty; actual?: boolean; description?: string };

/** A monthly budget line and its parts (dated deposits or payments). */
export function LineEditor({ draft, onClose }: { draft: LineDraft; onClose: () => void }) {
  const { data, edit, busy, fc, openItem } = useFin();
  const L = useLookups();
  const isNew = !draft.id;
  const [f, setF] = useState({
    name: draft.name ?? "",
    entityId: draft.entityId ?? data.entities[0]?.id ?? "",
    accountId: draft.accountId ?? null,
    categoryId: draft.categoryId ?? null,
    direction: (draft.direction ?? "out") as "in" | "out",
    month: (draft.month ?? `${monthKey(data.today)}-01`).slice(0, 7),
    budgetCents: draft.budgetCents ?? null,
    forecastCents: draft.forecastCents ?? (null as number | null),
    verified: draft.verified ?? false,
    estimate: draft.estimate ?? false,
    optional: draft.optional ?? false,
    notes: draft.notes ?? "",
  });
  const existing = isNew ? [] : lineStatus(draft as FinLine, fc.items).items;
  const [parts, setParts] = useState<Part[]>(() =>
    existing.map((i) => ({ id: i.id, date: i.status === "actual" ? (i.actualDate ?? i.date) : i.date, amountCents: i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents, accountId: i.accountId, certainty: i.certainty, actual: i.status === "actual", description: i.description })),
  );
  const [confirmOver, setConfirmOver] = useState(false);
  const accounts = data.accounts.filter((a) => a.entityId === f.entityId);
  const defAccount = f.accountId ?? accounts[0]?.id ?? "";
  const allocated = parts.reduce((s, p) => s + (p.amountCents ?? 0), 0);
  const forecast = f.forecastCents ?? 0;
  const remaining = forecast - allocated;
  const monthStart = `${f.month}-01`;
  const monthEnd = lastOfMonth(monthStart);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const splitEvenly = (n: number) => {
    const fixed = parts.filter((p) => p.actual);
    const left = forecast - fixed.reduce((s, p) => s + (p.amountCents ?? 0), 0);
    if (left <= 0) return;
    const amounts = allocateProportionally(left, Array(n).fill(1));
    const days = Number(monthEnd.slice(8));
    setParts([...fixed, ...amounts.map((a, k) => ({ date: `${f.month}-${String(Math.min(days, 1 + Math.round((k * days) / n))).padStart(2, "0")}`, amountCents: a, accountId: defAccount, certainty: "expected" as Certainty }))]);
  };

  async function save(allowOver = false) {
    if (!f.name.trim() || f.forecastCents == null) return;
    if (allocated > forecast && !allowOver) return setConfirmOver(true);
    const lineOp = {
      op: "line.save",
      id: draft.id,
      entityId: f.entityId,
      accountId: f.accountId,
      categoryId: f.categoryId,
      name: f.name.trim(),
      direction: f.direction,
      month: f.month,
      forecastCents: f.forecastCents,
      ...(f.budgetCents != null ? { budgetCents: f.budgetCents } : {}),
      verified: f.verified,
      estimate: f.estimate,
      optional: f.optional,
      notes: f.notes.trim() || null,
    };
    const lineChanged =
      isNew ||
      (["name", "entityId", "accountId", "categoryId", "direction", "budgetCents", "forecastCents", "verified", "estimate", "optional"] as const).some((k) => ((draft as Record<string, unknown>)[k] ?? false) !== f[k]) ||
      monthKey(draft.month!) !== f.month ||
      (draft.notes ?? "") !== f.notes.trim();
    const lineId = draft.id;
    if (lineChanged) {
      const ok = await edit(lineOp, { quiet: !!parts.length });
      if (!ok) return;
      // A new line is split after it exists (open it again).
      if (isNew) return onClose();
    }
    const before = JSON.stringify(existing.filter((i) => i.status !== "actual").map((i) => [i.id, i.date, i.amountCents, i.accountId, i.certainty]));
    const after = JSON.stringify(parts.filter((p) => !p.actual).map((p) => [p.id, p.date, p.amountCents, p.accountId, p.certainty]));
    if (lineId && before !== after) {
      const ok = await edit({ op: "line.split", lineId, allowOver, parts: parts.filter((p) => !p.actual && (p.amountCents ?? 0) > 0).map((p) => ({ id: p.id, date: p.date, amountCents: p.amountCents, accountId: p.accountId, certainty: p.certainty, description: p.description })) });
      if (!ok) return;
    }
    onClose();
  }

  return (
    <Modal
      wide
      title={isNew ? "New budget line" : `${draft.name} · ${fmtDay(draft.month!, "month")}`}
      onClose={onClose}
      footer={
        <>
          {!isNew ? (
            <SmallButton
              tone="danger"
              disabled={busy}
              onClick={async () => {
                if (await edit({ op: "line.delete", id: draft.id })) onClose();
              }}
            >
              Delete line
            </SmallButton>
          ) : null}
          <span className="flex-1" />
          {confirmOver ? (
            <>
              <span className="text-[0.8rem] text-[#8a5212]">Parts are {money(allocated - forecast)} over the forecast.</span>
              <SmallButton tone="primary" disabled={busy} onClick={() => save(true)}>
                Save and raise forecast to {money(allocated, true)}
              </SmallButton>
            </>
          ) : (
            <>
              <SmallButton tone="ghost" onClick={onClose}>
                Cancel
              </SmallButton>
              <SmallButton tone="primary" disabled={busy || !f.name.trim() || f.forecastCents == null} onClick={() => save()}>
                Save
              </SmallButton>
            </>
          )}
        </>
      }
    >
      {!isNew ? (
        <div className="mb-3 flex flex-wrap gap-1.5">
          <SourceTags source={draft.source} verified={draft.verified} estimate={draft.estimate} />
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name" className="sm:col-span-2">
          <input value={f.name} onChange={(e) => set("name", e.target.value)} className={fieldCls} maxLength={200} />
        </Field>
        <Field label="Month">
          <input type="month" value={f.month} onChange={(e) => e.target.value && set("month", e.target.value)} className={fieldCls} disabled={!isNew && parts.some((p) => p.date)} />
        </Field>
        <Field label="Entity">
          <select value={f.entityId} onChange={(e) => (set("entityId", e.target.value), set("accountId", null))} className={fieldCls}>
            {data.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Account">
          <select value={f.accountId ?? ""} onChange={(e) => set("accountId", e.target.value || null)} className={fieldCls}>
            <option value="">{accounts[0] ? `Default (${accounts[0].name})` : "None"}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="In or out">
          <select value={f.direction} onChange={(e) => set("direction", e.target.value as "in" | "out")} className={fieldCls} disabled={!isNew}>
            <option value="in">Money in</option>
            <option value="out">Money out</option>
          </select>
        </Field>
        <Field label="Category">
          <select value={f.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value || null)} className={fieldCls}>
            <option value="">None</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Budgeted" hint={isNew ? "The original plan (defaults to the forecast)." : "The original plan; kept for comparison."}>
          <MoneyInput value={f.budgetCents} onChange={(c) => set("budgetCents", c)} label="Budgeted" />
        </Field>
        <Field label="Forecast (expected now)">
          <MoneyInput value={f.forecastCents} onChange={(c) => set("forecastCents", c)} label="Forecast" />
        </Field>
        <div className="flex flex-col justify-end gap-1.5 text-[0.82rem]">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={f.verified} onChange={(e) => set("verified", e.target.checked)} className="h-4 w-4" /> Verified
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={f.estimate} onChange={(e) => set("estimate", e.target.checked)} className="h-4 w-4" /> Estimate
          </label>
          <label className="flex items-center gap-2" title="It may or may not happen: it isn't counted in any total or the deficit until you give it a date.">
            <input type="checkbox" checked={f.optional} onChange={(e) => set("optional", e.target.checked)} className="h-4 w-4" /> Possible cost (not counted until dated)
          </label>
        </div>
        <Field label="Notes" className="sm:col-span-3">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className={fieldCls} maxLength={2000} />
        </Field>
      </div>

      {!isNew ? (
        <section className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[0.9rem] font-semibold text-ink">Dated parts</h3>
            <div className="flex flex-wrap gap-1.5">
              {[2, 4].map((n) => (
                <SmallButton key={n} tone="ghost" onClick={() => splitEvenly(n)}>
                  Split evenly ×{n}
                </SmallButton>
              ))}
              <SmallButton onClick={() => setParts([...parts, { date: null, amountCents: Math.max(0, remaining), accountId: defAccount, certainty: "expected" }])}>+ Part</SmallButton>
            </div>
          </div>
          <div className="mb-3">
            <div className="flex h-2 overflow-hidden rounded-full bg-ink/8" aria-hidden>
              <div className={`${allocated > forecast ? "bg-[#8a2333]" : "bg-[#2c6447]"}`} style={{ width: `${forecast ? Math.min(100, (allocated / forecast) * 100) : 0}%` }} />
            </div>
            <p className="mt-1 flex flex-wrap justify-between gap-2 text-[0.78rem] tabular-nums">
              <span>
                Allocated <strong>{money(allocated)}</strong> of {money(forecast)}
              </span>
              <span className={remaining < 0 ? "text-[#8a2333]" : remaining > 0 ? "text-[#8a5212]" : "text-[#2c6447]"}>
                {remaining < 0 ? `${money(-remaining)} over` : remaining > 0 ? `${money(remaining)} not yet scheduled` : "Fully scheduled"}
              </span>
            </p>
          </div>
          <ul className="space-y-2">
            {parts.map((p, k) => (
              <li key={p.id ?? `new-${k}`} className="grid grid-cols-[1fr_8rem_auto] items-center gap-2 sm:grid-cols-[10rem_8rem_1fr_7rem_auto]">
                {p.actual ? (
                  <>
                    <span className="text-[0.82rem]">{p.date ? fmtDay(p.date) : "—"}</span>
                    <span className="text-right text-[0.85rem] tabular-nums">{money(p.amountCents ?? 0)}</span>
                    <span className="hidden text-[0.8rem] text-ink-soft sm:block">{L.account(p.accountId)?.name}</span>
                    <Tag tone="ok">{f.direction === "in" ? "Received" : "Paid"}</Tag>
                    <SmallButton tone="ghost" onClick={() => p.id && (onClose(), openItem(fc.items.find((i) => i.id === p.id)!))}>
                      Open
                    </SmallButton>
                  </>
                ) : (
                  <>
                    <DateInput value={p.date} onChange={(d) => setParts(parts.map((x, j) => (j === k ? { ...x, date: d } : x)))} min={monthStart} max={monthEnd} label={`Part ${k + 1} date`} className="!py-1.5" />
                    <MoneyInput value={p.amountCents} onChange={(c) => setParts(parts.map((x, j) => (j === k ? { ...x, amountCents: c } : x)))} label={`Part ${k + 1} amount`} />
                    <select value={p.accountId} onChange={(e) => setParts(parts.map((x, j) => (j === k ? { ...x, accountId: e.target.value } : x)))} className={`${fieldCls} hidden !py-1.5 sm:block`} aria-label="Account">
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                    <select value={p.certainty} onChange={(e) => setParts(parts.map((x, j) => (j === k ? { ...x, certainty: e.target.value as Certainty } : x)))} className={`${fieldCls} hidden !py-1.5 sm:block`} aria-label="How sure">
                      <option value="confirmed">Confirmed</option>
                      <option value="expected">Expected</option>
                      <option value="uncertain">Uncertain</option>
                    </select>
                    <SmallButton tone="ghost" onClick={() => setParts(parts.filter((_, j) => j !== k))} title="Remove part">
                      ✕
                    </SmallButton>
                  </>
                )}
              </li>
            ))}
            {!parts.length ? <li className="rounded-lg border border-dashed border-ink/15 px-3 py-4 text-center text-[0.82rem] text-ink-soft">No parts yet: the whole amount is unscheduled and doesn’t affect daily balances. Add a part with a date.</li> : null}
          </ul>
          <p className="mt-2 text-[0.74rem] text-ink-soft">A part without a date stays unscheduled. Parts already received or paid are locked here; open them to change.</p>
        </section>
      ) : (
        <p className="mt-4 text-[0.78rem] text-ink-soft">After saving, open the line again to split it into dated parts.</p>
      )}
    </Modal>
  );
}

