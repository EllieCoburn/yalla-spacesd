"use client";
import { useMemo, useState } from "react";
import { addDays, addMonths, eachDay, firstOfMonth, fmtDay, lastOfMonth, weekday } from "@/lib/finance/dates";
import type { Day, Entry } from "@/lib/finance/engine";
import type { FinItem } from "@/lib/finance/types";
import { amountClass, EntityDot, money, SmallButton, useFin, useLookups } from "./kit";

type Mode = "month" | "week" | "day";

export function CalendarView({ initialDate }: { initialDate?: string }) {
  const { fc, data, openItem, edit, horizon } = useFin();
  const L = useLookups();
  const [mode, setMode] = useState<Mode>(initialDate ? "day" : "month");
  const [focus, setFocus] = useState(initialDate ?? data.today);
  const [open, setOpen] = useState<string | null>(initialDate ?? null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const byDate = useMemo(() => new Map(fc.days.map((d) => [d.date, d])), [fc.days]);
  // Before today: what actually happened (recorded actuals), plus anything still unpaid on its original date
  // (late income and past-due payments), so it can be checked off. Shown without a balance.
  const notYet = useMemo(
    () =>
      fc.items
        .filter((i) => i.status === "planned" && i.date && i.date < data.today && i.date >= addDays(data.today, -62))
        .sort((a, b) => a.date!.localeCompare(b.date!) || b.amountCents - a.amountCents),
    [fc.items, data.today],
  );
  const pastByDate = useMemo(() => {
    const m = new Map<string, Entry[]>();
    const add = (date: string, e: Entry) => m.set(date, [...(m.get(date) ?? []), e]);
    for (const i of data.items) {
      if (i.status !== "actual" || !i.actualDate || i.actualDate >= data.today) continue;
      const cents = i.actualCents ?? i.amountCents;
      add(i.actualDate, { itemId: i.id, virtual: false, description: i.description, cents: i.direction === "in" ? cents : -cents, direction: i.direction === "in" ? "in" : "out", transfer: i.direction === "transfer", counterAccountId: i.toAccountId, status: "actual", certainty: i.certainty, categoryId: i.categoryId, entityId: i.entityId });
    }
    for (const i of notYet)
      add(i.date!, { itemId: i.id, virtual: !!i.virtual, description: i.description, cents: i.direction === "in" ? i.amountCents : -i.amountCents, direction: i.direction === "in" ? "in" : "out", transfer: i.direction === "transfer", counterAccountId: i.toAccountId, status: "planned", certainty: i.certainty, categoryId: i.categoryId, entityId: i.entityId, overdue: true });
    return m;
  }, [data.items, data.today, notYet]);

  const range = useMemo(() => {
    if (mode === "day") return [focus];
    if (mode === "week") {
      const start = addDays(focus, -weekday(focus));
      return eachDay(start, addDays(start, 6));
    }
    const first = firstOfMonth(focus);
    const start = addDays(first, -weekday(first));
    const end = addDays(lastOfMonth(focus), 6 - weekday(lastOfMonth(focus)));
    return eachDay(start, end);
  }, [mode, focus]);

  const move = (n: number) => setFocus((f) => (mode === "month" ? addMonths(firstOfMonth(f), n, 1) : addDays(f, n * (mode === "week" ? 7 : 1))));
  const title = mode === "month" ? fmtDay(focus, "month") : mode === "week" ? `${fmtDay(range[0], "day")} – ${fmtDay(range[6], "day")}` : fmtDay(focus);
  const openEntry = (e: Entry) => {
    const it = fc.items.find((i) => i.id === e.itemId) ?? data.items.find((i) => i.id === e.itemId);
    if (it) openItem(it);
  };
  const drop = async (date: string, id: string) => {
    setDragOver(null);
    const it = fc.items.find((i) => i.id === id);
    if (!it || it.date === date) return;
    await edit({ op: "item.update", id, date, description: it.description });
  };
  // Today and later: payments already marked received or paid before the latest bank balance was entered aren't in
  // the ledger (the balance already includes them), but they still happened on that day, so show them for the record.
  const inBalanceByDate = useMemo(() => {
    const m = new Map<string, Entry[]>();
    const seen = new Set<string>();
    for (const x of fc.excluded) {
      if (x.reason !== "before_balance") continue;
      const i = x.item;
      const date = i.actualDate ?? i.date;
      if (!date || date < data.today || seen.has(`${date}:${i.id}`)) continue;
      seen.add(`${date}:${i.id}`);
      const cents = i.actualCents ?? i.amountCents;
      const incoming = i.direction === "in" || (i.direction === "transfer" && x.accountId === i.toAccountId);
      const e: Entry = { itemId: i.id, virtual: !!i.virtual, description: i.description, cents: incoming ? cents : -cents, direction: incoming ? "in" : "out", transfer: i.direction === "transfer", counterAccountId: i.direction === "transfer" ? (incoming ? i.accountId : i.toAccountId) : null, status: "actual", certainty: i.certainty, categoryId: i.categoryId, entityId: i.entityId, inBalance: true };
      m.set(date, [...(m.get(date) ?? []), e]);
    }
    return m;
  }, [fc.excluded, data.today]);
  const entriesFor = (date: string): Entry[] => {
    if (date < data.today) return pastByDate.get(date) ?? [];
    const live = byDate.get(date)?.entries ?? [];
    const ids = new Set(live.map((e) => e.itemId));
    return [...live, ...(inBalanceByDate.get(date) ?? []).filter((e) => !ids.has(e.itemId))];
  };

  const dayInfo = open ? byDate.get(open) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <SmallButton tone="ghost" onClick={() => move(-1)} title="Previous">
            ←
          </SmallButton>
          <SmallButton tone="ghost" onClick={() => move(1)} title="Next">
            →
          </SmallButton>
        </div>
        <h2 className="min-w-44 text-[1.05rem] font-semibold text-ink">{title}</h2>
        <SmallButton onClick={() => setFocus(data.today)}>Today</SmallButton>
        <div className="ml-auto grid grid-cols-3 gap-1 rounded-lg bg-ink/5 p-1" role="radiogroup" aria-label="Calendar view">
          {(["month", "week", "day"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`rounded-md px-3 py-1 text-[0.8rem] capitalize ${mode === m ? "bg-white font-medium text-ink shadow-sm" : "text-ink-soft"}`}>
              {m}
            </button>
          ))}
        </div>
      </div>
      <Legend />
      {notYet.length ? <NotMarkedYet items={notYet} onOpen={(i) => openItem(i)} /> : null}

      {mode === "day" ? (
        <DayPanel date={focus} day={byDate.get(focus)} entries={entriesFor(focus)} onOpen={openEntry} today={data.today} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-ink/10 bg-[#fffefb]">
            <div className={`grid min-w-[760px] grid-cols-7`}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d} className="border-b border-ink/8 px-2 py-1.5 text-[0.7rem] font-medium tracking-[0.04em] text-ink-soft uppercase">
                  {d}
                </div>
              ))}
              {range.map((date) => {
                const d = byDate.get(date);
                const entries = entriesFor(date);
                const outside = mode === "month" && date.slice(0, 7) !== focus.slice(0, 7);
                const neg = d && d.closing < 0;
                const risk = d && d.closing >= 0 && d.intradayLow < 0;
                const shown = mode === "week" ? entries : entries.slice(0, 3);
                return (
                  <div
                    key={date}
                    onDragOver={(e) => {
                      if (date >= data.today && date <= horizon) {
                        e.preventDefault();
                        setDragOver(date);
                      }
                    }}
                    onDragLeave={() => setDragOver((x) => (x === date ? null : x))}
                    onDrop={(e) => drop(date, e.dataTransfer.getData("text/fin-item"))}
                    className={`group relative flex flex-col border-r border-b border-ink/6 p-1.5 text-[0.75rem] ${mode === "week" ? "min-h-64" : "min-h-28"} ${outside ? "bg-ink/[0.02] text-ink-soft" : ""} ${neg ? "bg-[#f6e3e5]/60" : ""} ${dragOver === date ? "ring-2 ring-blue ring-inset" : ""}`}
                  >
                    <button type="button" onClick={() => setOpen(open === date ? null : date)} className="flex items-center justify-between gap-1 rounded px-0.5 text-left hover:bg-ink/5" aria-expanded={open === date} aria-label={`${fmtDay(date)}: ${entries.length} transactions`}>
                      <span className={`tabular-nums ${date === data.today ? "rounded-full bg-ink px-1.5 text-chalk" : "font-medium"}`}>{Number(date.slice(8))}</span>
                      {d ? <span className={`tabular-nums ${neg ? "font-semibold text-[#8a2333]" : "text-ink-soft"}`}>{money(d.closing, true)}</span> : null}
                    </button>
                    {risk ? (
                      <span className="mt-0.5 text-[0.65rem] text-[#8a5212]" title="Could dip below zero during the day if payments clear before deposits">
                        ▲ intraday risk
                      </span>
                    ) : null}
                    <ul className="mt-1 space-y-0.5">
                      {shown.map((e, k) => (
                        <EntryChip key={`${e.itemId}:${k}`} e={e} color={L.entity(e.entityId)?.color} onOpen={() => openEntry(e)} draggable={e.status === "planned" && date >= data.today} />
                      ))}
                    </ul>
                    {entries.length > shown.length ? (
                      <button type="button" onClick={() => setOpen(date)} className="mt-0.5 text-left text-[0.68rem] text-blue hover:underline">
                        +{entries.length - shown.length} more
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          {open ? <DayPanel date={open} day={dayInfo ?? undefined} entries={entriesFor(open)} onOpen={openEntry} today={data.today} onClose={() => setOpen(null)} /> : null}
        </>
      )}
      <p className="text-[0.75rem] text-ink-soft">Drag a planned transaction to another day to move it. Recurring payments move just that occurrence.</p>
      {mode === "month" ? <MonthBreakdown month={focus.slice(0, 7)} /> : null}
    </div>
  );
}

/**
 * Money that was due before today and isn't marked received or paid yet. Each can be checked off in one click on
 * the day it was due or today, or opened to set another date or amount (e.g. it came in on the 2nd, not the 1st).
 */
function NotMarkedYet({ items, onOpen }: { items: FinItem[]; onOpen: (i: FinItem) => void }) {
  const { data, edit, busy } = useFin();
  const L = useLookups();
  const [open, setOpen] = useState(items.length <= 8);
  const mark = (i: FinItem, date: string) => edit({ op: "item.actual", id: i.id, actualCents: i.amountCents, actualDate: date });
  const income = items.filter((i) => i.direction === "in").length;
  return (
    <div className="rounded-xl border border-[#8a5212]/25 bg-[#f8eedd]/50">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left">
        <span className="text-[0.88rem] text-ink">
          <strong className="font-semibold">{items.length} not marked yet</strong> from before today
          <span className="text-ink-soft">
            {" "}
            · {income} money in{income ? " (not counted as cash until received)" : ""}, {items.length - income} money out
          </span>
        </span>
        <span className="text-[0.8rem] text-ink-soft">{open ? "Hide ▴" : "Show ▾"}</span>
      </button>
      {open ? (
        <ul className="divide-y divide-[#8a5212]/10 border-t border-[#8a5212]/15">
          {items.map((i) => {
            const verb = i.direction === "in" ? "received" : i.direction === "out" ? "paid" : "transferred";
            return (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 text-[0.83rem]">
                <span className="w-20 shrink-0 text-ink-soft">{fmtDay(i.date!, "day")}</span>
                <EntityDot color={L.entity(i.entityId)?.color} />
                <button type="button" onClick={() => onOpen(i)} className="min-w-0 flex-1 truncate text-left text-ink hover:text-blue">
                  {i.description}
                </button>
                <span className={`tabular-nums ${i.direction === "in" ? "text-[#2c6447]" : "text-[#8a2333]"}`}>{money(i.amountCents)}</span>
                <span className="flex gap-1">
                  <SmallButton disabled={busy} onClick={() => mark(i, i.date!)} title={`Mark ${verb} on ${fmtDay(i.date!, "day")}`}>
                    {verb[0].toUpperCase() + verb.slice(1)} {fmtDay(i.date!, "day")}
                  </SmallButton>
                  <SmallButton disabled={busy} onClick={() => mark(i, data.today)} title={`Mark ${verb} today`}>
                    Today
                  </SmallButton>
                  <SmallButton tone="ghost" onClick={() => onOpen(i)} title="Another date or amount, or move it">
                    Change…
                  </SmallButton>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function EntryChip({ e, color, onOpen, draggable }: { e: Entry; color?: string; onOpen: () => void; draggable: boolean }) {
  const tone = e.transfer ? "border-[#3d40b8]/30 bg-[#e9e9fb]/60" : e.cents < 0 ? "border-[#8a2333]/25 bg-[#f6e3e5]/50" : "border-[#2c6447]/25 bg-[#e6f0ea]/60";
  return (
    <li>
      <button
        type="button"
        draggable={draggable}
        onDragStart={(ev) => {
          ev.dataTransfer.setData("text/fin-item", e.itemId);
          ev.dataTransfer.effectAllowed = "move";
        }}
        onClick={onOpen}
        title={`${e.description}: ${money(e.cents)}${e.certainty === "uncertain" ? " (uncertain)" : ""}${e.status === "actual" ? " (actual)" : ""}${e.inBalance ? " (already in the bank balance)" : ""}${e.overdue ? (e.cents > 0 ? " (late: not marked received)" : " (past due: not marked paid)") : ""}`}
        className={`flex w-full items-center gap-1 rounded border px-1 py-px text-left text-[0.68rem] ${tone} ${e.overdue ? "!border-[#8a5212]/60 ring-1 ring-[#8a5212]/30" : ""} ${e.status === "planned" ? "" : "border-solid font-medium"} ${e.certainty === "uncertain" && e.status === "planned" ? "border-dashed" : ""} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        <EntityDot color={color} className="!h-1.5 !w-1.5" />
        <span className="min-w-0 flex-1 truncate">
          {e.status === "actual" ? "✓ " : ""}
          {e.description}
        </span>
        <span className={`tabular-nums ${amountClass(e.cents, e.transfer)}`}>{money(Math.abs(e.cents), true)}</span>
      </button>
    </li>
  );
}

function DayPanel({ date, day, entries, onOpen, today, onClose }: { date: string; day?: Day; entries: Entry[]; onOpen: (e: Entry) => void; today: string; onClose?: () => void }) {
  const { openItem, data } = useFin();
  const L = useLookups();
  return (
    <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/8 px-5 py-3">
        <h3 className="text-[0.95rem] font-semibold text-ink">{fmtDay(date)}</h3>
        <div className="flex gap-2">
          {date >= today ? (
            <SmallButton onClick={() => openItem({ date, accountId: data.accounts[0]?.id })} tone="secondary">
              + Add on this day
            </SmallButton>
          ) : null}
          {onClose ? (
            <SmallButton tone="ghost" onClick={onClose}>
              Close
            </SmallButton>
          ) : null}
        </div>
      </div>
      {day ? (
        <dl className="grid grid-cols-2 gap-px bg-ink/6 text-[0.82rem] tabular-nums sm:grid-cols-5">
          {(
            [
              ["Opening", money(day.opening), ""],
              ["Money in", `+${money(day.inflow)}`, "text-[#2c6447]"],
              ["Money out", `−${money(day.outflow)}`, "text-[#8a2333]"],
              ["Closing", money(day.closing), day.closing < 0 ? "text-[#8a2333] font-semibold" : "font-semibold"],
              ["Worst during day", money(day.intradayLow), day.intradayLow < 0 ? "text-[#8a5212]" : "text-ink-soft"],
            ] as const
          ).map(([k, v, c]) => (
            <div key={k} className="bg-[#fffefb] px-4 py-2">
              <dt className="text-[0.7rem] text-ink-soft uppercase">{k}</dt>
              <dd className={c}>{v}</dd>
            </div>
          ))}
        </dl>
      ) : date < today ? (
        <p className="px-5 pt-3 text-[0.8rem] text-ink-soft">Past day: showing what was recorded as received or paid.</p>
      ) : null}
      {entries.length ? (
        <GroupedEntries entries={entries} onOpen={onOpen} date={date} />
      ) : (
        <p className="px-5 py-4 text-[0.85rem] text-ink-soft">Nothing scheduled.</p>
      )}
    </section>
  );
}

function Legend() {
  const { data } = useFin();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.72rem] text-ink-soft">
      {data.entities.map((e) => (
        <span key={e.id} className="flex items-center gap-1.5">
          <EntityDot color={e.color} /> {e.name}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm border border-[#2c6447]/30 bg-[#e6f0ea]" /> Money in
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm border border-[#8a2333]/30 bg-[#f6e3e5]" /> Money out
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm border border-[#3d40b8]/30 bg-[#e9e9fb]" /> Transfer
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm border border-dashed border-ink/40" /> Uncertain
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm bg-[#f6e3e5]" /> Below zero
      </span>
    </div>
  );
}


/* ───────── Grouping: money in / money out → entity → category ───────── */

type Group = { key: string; label: string; total: number; entries: Entry[] };
type Side = { entities: { id: string; name: string; color?: string; total: number; cats: Group[] }[]; total: number };

/** Split entries into money in, money out and transfers; each by entity, then category, with subtotals. */
function useGrouped(entries: Entry[]) {
  const { data } = useFin();
  const L = useLookups();
  return useMemo(() => {
    const side = (pick: (e: Entry) => boolean): Side => {
      const list = entries.filter(pick);
      const entities = data.entities
        .map((ent) => {
          const mine = list.filter((e) => e.entityId === ent.id);
          const cats = new Map<string, Group>();
          for (const e of mine) {
            const key = e.categoryId ?? "none";
            const g = cats.get(key) ?? { key, label: L.category(e.categoryId)?.name ?? "Uncategorized", total: 0, entries: [] };
            g.total += Math.abs(e.cents);
            g.entries.push(e);
            cats.set(key, g);
          }
          return { id: ent.id, name: ent.name, color: ent.color, total: mine.reduce((s, e) => s + Math.abs(e.cents), 0), cats: [...cats.values()].sort((a, b) => b.total - a.total) };
        })
        .filter((x) => x.total > 0);
      return { entities, total: entities.reduce((s, x) => s + x.total, 0) };
    };
    return {
      in: side((e) => !e.transfer && e.cents > 0),
      out: side((e) => !e.transfer && e.cents < 0),
      transfers: entries.filter((e) => e.transfer),
    };
  }, [entries, data.entities, data.categories]);
}

function GroupedEntries({ entries, onOpen, date }: { entries: Entry[]; onOpen: (e: Entry) => void; date: string }) {
  const g = useGrouped(entries);
  const L = useLookups();
  return (
    <div className="grid gap-px bg-ink/6 lg:grid-cols-2">
      {(
        [
          ["Money in", g.in, "in"],
          ["Money out", g.out, "out"],
        ] as const
      ).map(([title, side, dir]) => (
        <div key={title} className="bg-[#fffefb]">
          <div className={`flex items-center justify-between px-5 py-2 text-[0.78rem] font-semibold tracking-[0.04em] uppercase ${dir === "in" ? "bg-[#e6f0ea]/60 text-[#2c6447]" : "bg-[#f6e3e5]/60 text-[#8a2333]"}`}>
            <span>{title}</span>
            <span className="tabular-nums">{dir === "in" ? "+" : "−"}{money(side.total)}</span>
          </div>
          {side.entities.length ? (
            side.entities.map((ent) => (
              <div key={ent.id} className="border-t border-ink/6">
                <div className="flex items-center justify-between px-5 pt-2 pb-1 text-[0.82rem] font-semibold text-ink">
                  <span className="flex items-center gap-2">
                    <EntityDot color={ent.color} /> {ent.name}
                  </span>
                  <span className="tabular-nums">{money(ent.total)}</span>
                </div>
                {ent.cats.map((c) => (
                  <CategoryGroup key={c.key} group={c} dir={dir} onOpen={onOpen} date={date} />
                ))}
              </div>
            ))
          ) : (
            <p className="px-5 py-3 text-[0.82rem] text-ink-soft">Nothing.</p>
          )}
        </div>
      ))}
      {g.transfers.length ? (
        <div className="bg-[#fffefb] lg:col-span-2">
          <div className="bg-[#e9e9fb]/60 px-5 py-2 text-[0.78rem] font-semibold tracking-[0.04em] text-[#3d40b8] uppercase">Transfers between accounts</div>
          {g.transfers.map((e, k) => (
            <button key={`${e.itemId}:${k}`} type="button" onClick={() => onOpen(e)} className="flex w-full items-center gap-3 px-5 py-1.5 text-left text-[0.82rem] hover:bg-mist/30">
              <EntityDot color={L.entity(e.entityId)?.color} />
              <span className="flex-1">{e.description}</span>
              <span className="tabular-nums text-[#3d40b8]">{money(e.cents)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CategoryGroup({ group, dir, onOpen, date }: { group: Group; dir: "in" | "out"; onOpen: (e: Entry) => void; date: string }) {
  const [open, setOpen] = useState(group.entries.length <= 4);
  const { data, edit, busy } = useFin();
  return (
    <div className="pb-1">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between px-5 py-1 pl-9 text-left text-[0.8rem] text-ink-soft hover:bg-mist/30">
        <span>
          {open ? "▾" : "▸"} {group.label} <span className="text-ink/40">· {group.entries.length}</span>
        </span>
        <span className={`tabular-nums font-medium ${dir === "in" ? "text-[#2c6447]" : "text-[#8a2333]"}`}>{money(group.total)}</span>
      </button>
      {open ? (
        <ul>
          {group.entries
            .slice()
            .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
            .map((e, k) => (
              <li key={`${e.itemId}:${k}`}>
                <PaidRow e={e} date={date} today={data.today} busy={busy} onOpen={() => onOpen(e)} edit={edit} />
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The month at a glance: for each entity, money in and out by category, and net. */
function MonthBreakdown({ month }: { month: string }) {
  const { fc, data } = useFin();
  const entries = useMemo(() => fc.days.filter((d) => d.date.startsWith(month)).flatMap((d) => d.entries), [fc.days, month]);
  const g = useGrouped(entries);
  const ids = [...new Set([...g.in.entities.map((e) => e.id), ...g.out.entities.map((e) => e.id)])];
  const ents = data.entities.filter((e) => ids.includes(e.id));
  if (!ents.length) return null;
  return (
    <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink/8 px-5 py-3.5">
        <h3 className="text-[0.95rem] font-semibold text-ink">{fmtDay(`${month}-01`, "month")} at a glance</h3>
        <p className="text-[0.75rem] text-ink-soft tabular-nums">
          In <span className="text-[#2c6447]">{money(g.in.total, true)}</span> · Out <span className="text-[#8a2333]">{money(g.out.total, true)}</span> · Net{" "}
          <span className={g.in.total - g.out.total < 0 ? "text-[#8a2333]" : "text-[#2c6447]"}>{money(g.in.total - g.out.total, true)}</span>
          {fc.from > `${month}-01` ? ` (from ${fmtDay(fc.from, "day")})` : ""}
        </p>
      </div>
      <div className={`grid gap-px bg-ink/6 ${ents.length === 3 ? "lg:grid-cols-3" : ents.length === 2 ? "lg:grid-cols-2" : ""}`}>
        {ents.map((ent) => {
          const inn = g.in.entities.find((x) => x.id === ent.id);
          const out = g.out.entities.find((x) => x.id === ent.id);
          const net = (inn?.total ?? 0) - (out?.total ?? 0);
          return (
            <div key={ent.id} className="bg-[#fffefb] px-5 py-3">
              <p className="flex items-center justify-between text-[0.88rem] font-semibold text-ink">
                <span className="flex items-center gap-2">
                  <EntityDot color={ent.color} /> {ent.name}
                </span>
                <span className={`tabular-nums ${net < 0 ? "text-[#8a2333]" : "text-[#2c6447]"}`}>{money(net, true)}</span>
              </p>
              {(
                [
                  ["Money in", inn, "text-[#2c6447]"],
                  ["Money out", out, "text-[#8a2333]"],
                ] as const
              ).map(([title, side, cls]) => (
                <div key={title} className="mt-2">
                  <p className={`flex justify-between text-[0.72rem] font-semibold tracking-[0.04em] uppercase ${cls}`}>
                    <span>{title}</span>
                    <span className="tabular-nums">{money(side?.total ?? 0, true)}</span>
                  </p>
                  <ul className="mt-0.5 space-y-0.5 text-[0.8rem]">
                    {(side?.cats ?? []).map((c) => (
                      <li key={c.key} className="flex justify-between gap-2">
                        <span className="text-ink-soft">{c.label}</span>
                        <span className="tabular-nums">{money(c.total, true)}</span>
                      </li>
                    ))}
                    {!side ? <li className="text-ink-soft">—</li> : null}
                  </ul>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * One transaction in a day's list: a checkbox shows whether it's been paid (or received). Ticking it marks it paid
 * on that day (today for today and later); unticking asks first, then marks it unpaid again.
 */
function PaidRow({ e, date, today, busy, onOpen, edit }: { e: Entry; date: string; today: string; busy: boolean; onOpen: () => void; edit: ReturnType<typeof useFin>["edit"] }) {
  const done = e.status === "actual";
  const verb = e.transfer ? "transferred" : e.cents > 0 ? "received" : "paid";
  const toggle = async () => {
    if (busy) return;
    if (done) {
      if (!window.confirm(`Mark "${e.description}" as not ${verb}?`)) return;
      await edit({ op: "item.unactual", id: e.itemId });
    } else {
      await edit({ op: "item.actual", id: e.itemId, actualCents: Math.abs(e.cents), actualDate: date < today ? date : today });
    }
  };
  return (
    <div className="flex w-full items-center gap-2 py-1 pr-5 pl-12 text-[0.8rem] hover:bg-mist/30">
      <input
        type="checkbox"
        checked={done}
        disabled={busy}
        onChange={toggle}
        aria-label={done ? `${e.description}: ${verb}` : `Mark ${e.description} ${verb}`}
        title={done ? `${verb[0].toUpperCase() + verb.slice(1)}. Untick to mark not ${verb}.` : `Tick when ${verb}`}
        className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#2c6447]"
      />
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <span className="min-w-0 flex-1 truncate text-ink">
          {e.description}
          {!done ? <span className={`ml-2 text-[0.72rem] ${e.overdue ? "text-[#8a5212]" : "text-ink-soft"}`}>{e.overdue ? `past due · not ${verb}` : `not ${verb}`}</span> : null}
          {!done && e.certainty === "uncertain" ? <span className="ml-1 text-[0.72rem] text-ink-soft">· uncertain</span> : null}
        </span>
        <span className="tabular-nums text-ink">{money(Math.abs(e.cents))}</span>
      </button>
    </div>
  );
}
