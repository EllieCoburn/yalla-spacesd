"use client";
import { useMemo, useState } from "react";
import { addDays, addMonths, eachDay, firstOfMonth, fmtDay, lastOfMonth, weekday } from "@/lib/finance/dates";
import type { Day, Entry } from "@/lib/finance/engine";
import { amountClass, EntityDot, money, SmallButton, Tag, useFin, useLookups } from "./kit";

type Mode = "month" | "week" | "day";

export function CalendarView({ initialDate }: { initialDate?: string }) {
  const { fc, data, openItem, edit, horizon } = useFin();
  const L = useLookups();
  const [mode, setMode] = useState<Mode>(initialDate ? "day" : "month");
  const [focus, setFocus] = useState(initialDate ?? data.today);
  const [open, setOpen] = useState<string | null>(initialDate ?? null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const byDate = useMemo(() => new Map(fc.days.map((d) => [d.date, d])), [fc.days]);
  // Before today: what actually happened (recorded actuals), shown without a balance.
  const pastByDate = useMemo(() => {
    const m = new Map<string, Entry[]>();
    for (const i of data.items) {
      if (i.status !== "actual" || !i.actualDate || i.actualDate >= data.today) continue;
      const cents = i.actualCents ?? i.amountCents;
      const e: Entry = { itemId: i.id, virtual: false, description: i.description, cents: i.direction === "in" ? cents : -cents, direction: i.direction === "in" ? "in" : "out", transfer: i.direction === "transfer", counterAccountId: i.toAccountId, status: "actual", certainty: i.certainty, categoryId: i.categoryId, entityId: i.entityId };
      m.set(i.actualDate, [...(m.get(i.actualDate) ?? []), e]);
    }
    return m;
  }, [data.items, data.today]);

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
  const entriesFor = (date: string) => (date < data.today ? (pastByDate.get(date) ?? []) : (byDate.get(date)?.entries ?? []));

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
        title={`${e.description}: ${money(e.cents)}${e.certainty === "uncertain" ? " (uncertain)" : ""}${e.status === "actual" ? " (actual)" : ""}`}
        className={`flex w-full items-center gap-1 rounded border px-1 py-px text-left text-[0.68rem] ${tone} ${e.status === "planned" ? "" : "border-solid font-medium"} ${e.certainty === "uncertain" && e.status === "planned" ? "border-dashed" : ""} ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
      >
        <EntityDot color={color} className="!h-1.5 !w-1.5" />
        <span className="min-w-0 flex-1 truncate">{e.description}</span>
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
        <ul className="divide-y divide-ink/6">
          {entries.map((e, k) => (
            <li key={`${e.itemId}:${k}`}>
              <button type="button" onClick={() => onOpen(e)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-left text-[0.85rem] hover:bg-mist/30">
                <EntityDot color={L.entity(e.entityId)?.color} />
                <span className="min-w-0 flex-1">
                  {e.description}{" "}
                  <span className="ml-1 inline-flex gap-1 align-middle">
                    {e.status === "actual" ? <Tag tone="ok">Actual</Tag> : null}
                    {e.transfer ? <Tag tone="transfer">Transfer</Tag> : null}
                    {e.overdue ? <Tag tone="warn">Past due</Tag> : null}
                    {e.certainty === "uncertain" && e.status === "planned" ? <Tag tone="warn">Uncertain</Tag> : null}
                    {e.virtual ? <Tag>Recurring</Tag> : null}
                  </span>
                </span>
                <span className="text-[0.75rem] text-ink-soft">{L.category(e.categoryId)?.name}</span>
                <span className={`w-28 text-right tabular-nums ${amountClass(e.cents, e.transfer)}`}>{money(e.cents)}</span>
              </button>
            </li>
          ))}
        </ul>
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

