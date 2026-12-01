"use client";
import { useMemo, useState } from "react";
import { addDays, fmtDay, monthKey } from "@/lib/finance/dates";
import { lineStatus } from "@/lib/finance/engine";
import type { FinItem } from "@/lib/finance/types";
import { amountClass, DateInput, EntityDot, fieldCls, money, MoneyInput, SmallButton, SourceTags, Tag, useFin, useLookups } from "./kit";

type Filter = "upcoming" | "all" | "unscheduled" | "late" | "actual" | "uncertain";

export function Timeline({ initialFilter }: { initialFilter?: string }) {
  const { fc, data, scope, openItem, edit, busy, horizon } = useFin();
  const L = useLookups();
  const [filter, setFilter] = useState<Filter>((initialFilter as Filter) ?? "upcoming");
  const [dir, setDir] = useState<"" | "in" | "out" | "transfer">("");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  // Long lists show in pages so nothing is silently cut off.
  const [limit, setLimit] = useState(300);
  const [editing, setEditing] = useState<{ id: string; field: "amount" | "date" } | null>(null);
  const [val, setVal] = useState<{ cents: number | null; date: string | null }>({ cents: null, date: null });
  const [quick, setQuick] = useState({ description: "", cents: null as number | null, date: data.today as string | null, direction: "out" as "in" | "out", accountId: data.accounts[0]?.id ?? "" });

  const inScope = (i: FinItem) => scope.kind === "all" || (scope.kind === "entity" ? i.entityId === scope.entityId || data.accounts.find((a) => a.id === i.toAccountId)?.entityId === scope.entityId : i.accountId === scope.accountId || i.toAccountId === scope.accountId);
  const allRows = useMemo(() => {
    const t = data.today;
    const needle = q.trim().toLowerCase();
    return fc.items
      .filter((i) => i.status !== "cancelled" && inScope(i))
      .filter((i) => {
        const when = i.status === "actual" ? (i.actualDate ?? i.date) : i.date;
        if (filter === "upcoming") return i.status === "planned" && !!i.date && i.date >= t && i.date <= horizon;
        if (filter === "unscheduled") return i.status === "planned" && !i.date;
        if (filter === "late") return i.status === "planned" && !!i.date && i.date < t;
        if (filter === "actual") return i.status === "actual";
        if (filter === "uncertain") return i.status === "planned" && i.certainty === "uncertain";
        return !when || when >= addDays(t, -120);
      })
      .filter((i) => !dir || i.direction === dir)
      .filter((i) => !cat || i.categoryId === cat)
      .filter((i) => !needle || i.description.toLowerCase().includes(needle) || (i.notes ?? "").toLowerCase().includes(needle) || String(i.amountCents / 100).includes(needle))
      .sort((a, b) => ((a.status === "actual" ? a.actualDate : a.date) ?? "9999").localeCompare((b.status === "actual" ? b.actualDate : b.date) ?? "9999") || b.amountCents - a.amountCents);
  }, [fc.items, filter, dir, cat, q, scope, data.today, horizon]);
  const rows = allRows.slice(0, limit);

  const total = allRows.reduce((s, i) => s + (i.direction === "in" ? 1 : i.direction === "out" ? -1 : 0) * (i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents), 0);

  async function saveInline(i: FinItem) {
    if (!editing) return;
    const op: Record<string, unknown> = { op: "item.update", id: i.id, description: i.description };
    if (editing.field === "amount") {
      if (val.cents == null || val.cents === i.amountCents) return setEditing(null);
      op.amountCents = val.cents;
    } else {
      if (val.date === i.date) return setEditing(null);
      op.date = val.date;
    }
    if (await edit(op)) setEditing(null);
  }
  async function addQuick() {
    if (!quick.description.trim() || quick.cents == null || !quick.accountId) return;
    const ok = await edit({ op: "item.create", description: quick.description.trim(), amountCents: quick.cents, date: quick.date, direction: quick.direction, accountId: quick.accountId });
    if (ok) setQuick((x) => ({ ...x, description: "", cents: null }));
  }

  return (
    <div className="space-y-4">
      <form
        className="grid grid-cols-2 gap-2 rounded-xl border border-ink/10 bg-[#fffefb] p-3 sm:grid-cols-[1fr_8rem_9.5rem_7rem_12rem_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          addQuick();
        }}
        aria-label="Quick add"
      >
        <input value={quick.description} onChange={(e) => setQuick({ ...quick, description: e.target.value })} placeholder="Quick add: description" aria-label="Description" className={`${fieldCls} col-span-2 sm:col-span-1`} />
        <MoneyInput value={quick.cents} onChange={(c) => setQuick({ ...quick, cents: c })} label="Amount" />
        <DateInput value={quick.date} onChange={(d) => setQuick({ ...quick, date: d })} label="Date" />
        <select value={quick.direction} onChange={(e) => setQuick({ ...quick, direction: e.target.value as "in" | "out" })} className={fieldCls} aria-label="In or out">
          <option value="out">Money out</option>
          <option value="in">Money in</option>
        </select>
        <select value={quick.accountId} onChange={(e) => setQuick({ ...quick, accountId: e.target.value })} className={fieldCls} aria-label="Account">
          {data.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {L.entity(a.entityId)?.name} · {a.name}
            </option>
          ))}
        </select>
        <SmallButton type="submit" tone="primary" disabled={busy || !quick.description.trim() || quick.cents == null}>
          Add
        </SmallButton>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-lg bg-ink/5 p-1">
          {(
            [
              ["upcoming", "Upcoming"],
              ["unscheduled", "Not scheduled"],
              ["late", "Late / past due"],
              ["uncertain", "Uncertain"],
              ["actual", "Actual"],
              ["all", "All"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k} className={`shrink-0 rounded-md px-2.5 py-1 text-[0.78rem] ${filter === k ? "bg-white font-medium text-ink shadow-sm" : "text-ink-soft"}`}>
              {label}
            </button>
          ))}
        </div>
        <select value={dir} onChange={(e) => setDir(e.target.value as typeof dir)} className="h-8 rounded-lg border border-ink/15 bg-white px-2 text-[0.8rem]" aria-label="Direction">
          <option value="">In &amp; out</option>
          <option value="in">Money in</option>
          <option value="out">Money out</option>
          <option value="transfer">Transfers</option>
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-8 rounded-lg border border-ink/15 bg-white px-2 text-[0.8rem]" aria-label="Category">
          <option value="">All categories</option>
          {data.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search transactions" className="h-8 w-44 rounded-lg border border-ink/15 bg-white px-2.5 text-[0.8rem]" />
        <span className="ml-auto text-[0.78rem] text-ink-soft tabular-nums">
          {allRows.length > rows.length ? `${rows.length} of ${allRows.length}` : allRows.length} shown · net <span className={amountClass(total)}>{money(total)}</span>
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-ink/10 bg-[#fffefb]">
        <table className="w-full min-w-[760px] text-[0.84rem]">
          <thead>
            <tr className="border-b border-ink/10 text-[0.7rem] tracking-[0.04em] text-ink-soft uppercase">
              <th className="px-4 py-2 text-left font-medium">Date</th>
              <th className="px-3 py-2 text-left font-medium">Description</th>
              <th className="px-3 py-2 text-left font-medium">Account</th>
              <th className="px-3 py-2 text-left font-medium">Category</th>
              <th className="px-4 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/6">
            {rows.map((i) => {
              const signedCents = (i.direction === "in" ? 1 : -1) * (i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents);
              const late = i.status === "planned" && i.date && i.date < data.today;
              const isEd = (f: "amount" | "date") => editing?.id === i.id && editing.field === f;
              return (
                <tr key={i.id} className="hover:bg-mist/30">
                  <td className="px-4 py-2 whitespace-nowrap">
                    {isEd("date") ? (
                      <span className="flex gap-1">
                        <DateInput value={val.date} onChange={(d) => setVal({ ...val, date: d })} label="Date" className="!w-36 !py-1" />
                        <SmallButton onClick={() => saveInline(i)} tone="primary" disabled={busy}>
                          Save
                        </SmallButton>
                      </span>
                    ) : i.status === "actual" ? (
                      <span>{fmtDay(i.actualDate ?? i.date ?? data.today)}</span>
                    ) : (
                      <button type="button" title="Change date" onClick={() => (setEditing({ id: i.id, field: "date" }), setVal({ cents: null, date: i.date }))} className={`rounded px-1 hover:bg-ink/5 ${late ? "text-[#8a5212]" : i.date ? "" : "text-ink-soft italic"}`}>
                        {i.date ? fmtDay(i.date) : "Not scheduled"}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => openItem(i)} className="text-left hover:text-blue">
                      {i.description}
                    </button>
                    <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">
                      {late ? <Tag tone="warn">{i.direction === "in" ? "Late deposit" : "Past due"}</Tag> : null}
                      {i.budgetLineId && data.lines.find((x) => x.id === i.budgetLineId)?.optional ? <Tag title="Not counted anywhere until it has a date">Possible</Tag> : null}
                      {i.direction === "transfer" ? <Tag tone="transfer">{i.transferKind === "owner_contribution" ? "Owner contribution" : "Transfer"}</Tag> : null}
                      {i.seriesId ? <Tag>Recurring</Tag> : null}
                      <SourceTags source={i.source} verified={i.verified} certainty={i.certainty} status={i.status} />
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-soft">
                    <span className="flex items-center gap-1.5">
                      <EntityDot color={L.entityOfAccount(i.accountId)?.color} />
                      {L.account(i.accountId)?.name}
                      {i.toAccountId ? ` → ${L.account(i.toAccountId)?.name}` : ""}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-ink-soft">{L.category(i.categoryId)?.name ?? "—"}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    {isEd("amount") ? (
                      <span className="inline-flex gap-1">
                        <MoneyInput value={val.cents} onChange={(c) => setVal({ ...val, cents: c })} onEnter={() => saveInline(i)} autoFocus label="Amount" className="w-32" />
                        <SmallButton onClick={() => saveInline(i)} tone="primary" disabled={busy}>
                          Save
                        </SmallButton>
                      </span>
                    ) : i.status === "actual" ? (
                      <span className={`tabular-nums ${amountClass(signedCents, i.direction === "transfer")}`}>{money(signedCents)}</span>
                    ) : (
                      <button type="button" title="Change amount" onClick={() => (setEditing({ id: i.id, field: "amount" }), setVal({ cents: i.amountCents, date: null }))} className={`rounded px-1 tabular-nums hover:bg-ink/5 ${amountClass(signedCents, i.direction === "transfer")}`}>
                        {money(signedCents)}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-soft">
                  Nothing matches.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {allRows.length > rows.length ? (
        <div className="flex flex-wrap items-center justify-center gap-2 text-[0.8rem] text-ink-soft">
          Showing {rows.length} of {allRows.length}.
          <SmallButton onClick={() => setLimit(limit + 300)}>Show more</SmallButton>
          <SmallButton tone="ghost" onClick={() => setLimit(allRows.length)}>
            Show all
          </SmallButton>
        </div>
      ) : null}
      {filter === "unscheduled" ? <UnsplitLines /> : null}
      {editing ? (
        <p className="text-[0.75rem] text-ink-soft">
          Press Enter to save, or{" "}
          <button type="button" className="text-blue hover:underline" onClick={() => setEditing(null)}>
            cancel
          </button>
          .
        </p>
      ) : null}
    </div>
  );
}

/** Budget amounts with no payments in them yet (so they aren't in the list above). */
function UnsplitLines() {
  const { data, fc, scope, go } = useFin();
  const L = useLookups();
  const rows = useMemo(
    () =>
      data.lines
        .filter((l) => monthKey(l.month) >= monthKey(data.today) && (scope.kind === "all" || (scope.kind === "entity" && l.entityId === scope.entityId)))
        .map((l) => ({ l, st: lineStatus(l, fc.items) }))
        .filter(({ st }) => st.items.length === 0)
        .map(({ l, st }) => ({ l, cents: l.optional ? st.possibleCents : st.unscheduledCents }))
        .filter((r) => r.cents > 0)
        .sort((a, b) => a.l.month.localeCompare(b.l.month) || a.l.name.localeCompare(b.l.name)),
    [data.lines, data.today, fc.items, scope],
  );
  if (!rows.length) return null;
  return (
    <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
      <h3 className="border-b border-ink/8 px-5 py-3 text-[0.9rem] font-semibold text-ink">Budget amounts not yet split into payments</h3>
      <ul className="divide-y divide-ink/6">
        {rows.map(({ l, cents }) => (
          <li key={l.id}>
            <button type="button" onClick={() => go("budget", { line: l.id })} className="flex w-full flex-wrap items-center gap-3 px-5 py-2.5 text-left text-[0.84rem] hover:bg-mist/30">
              <span className="w-24 text-ink-soft">{fmtDay(l.month, "month").replace(/ 20(\d\d)$/, " ’$1")}</span>
              <EntityDot color={L.entity(l.entityId)?.color} />
              <span className="min-w-0 flex-1">
                {l.name} {l.optional ? <Tag title="Not counted anywhere until it has a date">Possible</Tag> : null}
              </span>
              <span className={`tabular-nums ${l.optional ? "text-ink/45 italic" : amountClass(l.direction === "in" ? cents : -cents)}`}>{money(l.direction === "in" ? cents : -cents)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
