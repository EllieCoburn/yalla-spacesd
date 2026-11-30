"use client";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { financeEdit, financeUndo, type FinResult } from "@/app/admin/(app)/finance/actions";
import { addMonths, lastOfMonth } from "@/lib/finance/dates";
import { applyScenario, forecast, type Scope } from "@/lib/finance/engine";
import type { FinHistory } from "@/lib/finance/load";
import type { FinData, ScenarioChange } from "@/lib/finance/types";
import { Accounts } from "./Accounts";
import { BudgetGrid } from "./Budget";
import { CalendarView } from "./Calendar";
import { Compare } from "./Compare";
import { History } from "./History";
import { ImportView } from "./Import";
import { ItemEditor } from "./ItemEditor";
import { Ctx, EntityDot, SmallButton, type FinCtx, type ItemDraft, type WhatIf } from "./kit";
import { Overview } from "./Overview";
import { Recurring } from "./Recurring";
import { Scenarios } from "./Scenarios";
import { Timeline } from "./Timeline";

const VIEWS = [
  { key: "overview", label: "Overview" },
  { key: "calendar", label: "Calendar" },
  { key: "timeline", label: "Transactions" },
  { key: "budget", label: "Budget" },
  { key: "recurring", label: "Recurring & loans" },
  { key: "compare", label: "Budget vs actual" },
  { key: "scenarios", label: "What-ifs" },
  { key: "accounts", label: "Accounts & balances" },
  { key: "history", label: "History" },
  { key: "import", label: "Import" },
] as const;

/** Forecast through July 2027 by default; it can be extended. */
const HORIZONS = ["2027-07-31", "2027-12-31", "2028-07-31", "2028-12-31"];

export function FinanceApp({ initialData, initialHistory, staffName }: { initialData: FinData; initialHistory: FinHistory; staffName: string }) {
  const [base, setBase] = useState(initialData);
  const [history, setHistory] = useState(initialHistory);
  const [scope, setScopeState] = useState<Scope>({ kind: "all" });
  const [view, setView] = useState<string>("overview");
  const [params, setParams] = useState<Record<string, string>>({});
  const [horizon, setHorizon] = useState(() => {
    const min = lastOfMonth(addMonths(initialData.today, 3, 1));
    return HORIZONS.find((h) => h >= min) ?? HORIZONS[HORIZONS.length - 1];
  });
  const [whatIf, setWhatIf] = useState<WhatIf | null>(null);
  const [itemDraft, setItemDraft] = useState<ItemDraft | null>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string; tone: "ok" | "error" }[]>([]);
  const [busy, startBusy] = useTransition();

  // Remember the view and entity in the address (shareable, survives refresh).
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const v = sp.get("view");
    if (v && VIEWS.some((x) => x.key === v)) setView(v);
    const e = sp.get("entity");
    if (e && initialData.entities.some((x) => x.id === e)) setScopeState({ kind: "entity", entityId: e });
  }, [initialData.entities]);
  const sync = (v: string, s: Scope) => {
    const sp = new URLSearchParams(window.location.search);
    sp.set("view", v);
    if (s.kind === "entity") sp.set("entity", s.entityId);
    else sp.delete("entity");
    window.history.replaceState(null, "", `${window.location.pathname}?${sp}`);
  };
  const go = useCallback(
    (v: string, p: Record<string, string> = {}) => {
      setView(v);
      setParams(p);
      sync(v, scope);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [scope],
  );
  const setScope = (s: Scope) => {
    setScopeState(s);
    sync(view, s);
  };

  const toast = useCallback((msg: string, tone: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 9000 : 5000);
  }, []);

  const absorb = useCallback(
    (r: FinResult<unknown>) => {
      if (!r.ok) {
        toast(r.error, "error");
        return false;
      }
      setBase(r.data);
      setHistory(r.history);
      toast(r.message);
      return true;
    },
    [toast],
  );

  const data = useMemo(() => (whatIf?.changes.length ? applyScenario(base, whatIf.changes) : base), [base, whatIf]);
  const fc = useMemo(() => forecast(data, scope, { to: horizon }), [data, scope, horizon]);
  const baseFc = useMemo(() => (whatIf?.changes.length ? forecast(base, scope, { to: horizon }) : fc), [base, scope, horizon, whatIf, fc]);

  /** In a what-if, item and recurring edits become what-if changes; everything else needs the what-if off. */
  const toChange = useCallback(
    (op: Record<string, unknown>): ScenarioChange | "blocked" | null => {
      // Saving, deleting or applying a what-if is always a real save.
      if (!whatIf || String(op.op).startsWith("scenario.")) return null;
      const id = op.id as string | undefined;
      if (id?.startsWith("scn:")) return "blocked";
      switch (op.op) {
        case "item.update":
          return { type: "item", id: id!, amountCents: op.amountCents as number | undefined, date: (op.date as string | null) ?? undefined, status: op.status as "planned" | "cancelled" | undefined, label: `Edit ${(op.description as string) ?? "transaction"}` };
        case "item.delete":
          return { type: "remove", id: id!, label: "Remove a transaction" };
        case "item.create": {
          const acct = base.accounts.find((a) => a.id === op.accountId);
          if (!acct || !op.date) return "blocked";
          return {
            type: "add",
            item: { entityId: acct.entityId, accountId: acct.id, toAccountId: (op.toAccountId as string | null) ?? null, direction: op.direction as "in" | "out" | "transfer", amountCents: op.amountCents as number, date: op.date as string, description: op.description as string, transferKind: (op.transferKind as string | null) ?? null },
            label: `Add ${op.description as string}`,
          };
        }
        case "series.save":
          if (id) return { type: "series", id, amountCents: op.amountCents as number, fromDate: (op.applyFrom as string) ?? base.today, label: `${op.name as string} amount change` };
          return {
            type: "add_series",
            series: {
              entityId: base.accounts.find((a) => a.id === op.accountId)?.entityId ?? "",
              accountId: op.accountId as string,
              toAccountId: (op.toAccountId as string | null) ?? null,
              name: op.name as string,
              direction: op.direction as "in" | "out" | "transfer",
              amountCents: op.amountCents as number,
              frequency: op.frequency as "monthly",
              intervalN: (op.intervalN as number) ?? 1,
              daysOfMonth: (op.daysOfMonth as number[] | null) ?? null,
              startDate: op.startDate as string,
              endDate: (op.endDate as string | null) ?? null,
            },
            label: `Add recurring ${op.name as string}`,
          };
        default:
          return "blocked";
      }
    },
    [whatIf, base],
  );

  const edit = useCallback(
    (op: Record<string, unknown>, opts: { quiet?: boolean } = {}) =>
      new Promise<boolean>((resolve) => {
        const change = toChange(op);
        if (change === "blocked") {
          toast("You’re in a what-if. Turn it off (or save it) to make real changes to this.", "error");
          return resolve(false);
        }
        if (change) {
          setWhatIf((w) => (w ? { ...w, changes: [...w.changes, change] } : w));
          if (!opts.quiet) toast(`Added to the what-if: ${change.label}`);
          return resolve(true);
        }
        startBusy(async () => {
          const r = await financeEdit(op);
          resolve(absorb(r));
        });
      }),
    [toChange, absorb, toast],
  );

  const undo = useCallback(() => {
    startBusy(async () => {
      absorb(await financeUndo());
    });
  }, [absorb]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input,textarea,select,[contenteditable]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey && !whatIf) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, whatIf]);

  const ctx: FinCtx = {
    data,
    base,
    history,
    scope,
    setScope,
    fc,
    baseFc,
    horizon,
    edit,
    absorb,
    busy,
    openItem: setItemDraft,
    whatIf,
    setWhatIf,
    go,
    toast,
    savedScenarios: base.scenarios,
  };
  const lastChange = history.changes.find((c) => !c.undoneAt);

  return (
    <Ctx.Provider value={ctx}>
      <header className="mb-5 flex flex-col gap-4 lg:mb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="font-serif text-[1.75rem] leading-tight tracking-[-0.015em] text-ink lg:text-[2rem]">Finance</h1>
          <p className="mt-1.5 text-[0.9rem] text-ink-soft">Cash flow for Personal, Phoenix House and Yalla, day by day. Only people you’ve turned Finance on for can see this.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[0.8rem] text-ink-soft">
            Forecast to
            <select value={horizon} onChange={(e) => setHorizon(e.target.value)} className="h-8 rounded-lg border border-ink/15 bg-white px-2 text-[0.8rem] text-ink">
              {HORIZONS.map((h) => (
                <option key={h} value={h}>
                  {new Date(`${h}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}
                </option>
              ))}
            </select>
          </label>
          <SmallButton onClick={undo} disabled={busy || !lastChange || !!whatIf} title={lastChange ? `Undo: ${lastChange.summary} (Ctrl/⌘+Z)` : "Nothing to undo"}>
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden>
              <path d="M5.5 4L2.5 7l3 3M3 7h6.5a3.5 3.5 0 010 7H8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Undo
          </SmallButton>
          <SmallButton tone="primary" onClick={() => setItemDraft({})} disabled={busy}>
            + Add transaction
          </SmallButton>
        </div>
      </header>

      <div className="mb-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="Whose finances">
        {[{ id: "all", name: "All entities", color: "" }, ...base.entities].map((e) => {
          const on = e.id === "all" ? scope.kind === "all" : scope.kind === "entity" && scope.entityId === e.id;
          return (
            <button
              key={e.id}
              type="button"
              aria-pressed={on}
              onClick={() => setScope(e.id === "all" ? { kind: "all" } : { kind: "entity", entityId: e.id })}
              className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[0.82rem] transition-colors ${on ? "border-ink bg-ink text-chalk" : "border-ink/15 bg-white text-ink hover:border-ink/40"}`}
            >
              {e.color ? <EntityDot color={e.color} /> : null}
              {e.name}
            </button>
          );
        })}
      </div>

      {whatIf ? (
        <div className="sticky top-2 z-30 mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-[#3d40b8] px-4 py-2.5 text-[0.85rem] text-white shadow-lg">
          <span className="font-semibold">What-if: {whatIf.name}</span>
          <span className="opacity-85">
            {whatIf.changes.length} change{whatIf.changes.length === 1 ? "" : "s"} · edits now go into this what-if, not your real data
          </span>
          <span className="ml-auto flex gap-2">
            <button type="button" className="rounded-md bg-white/15 px-2.5 py-1 hover:bg-white/25" onClick={() => go("scenarios")}>
              Review &amp; compare
            </button>
            <button type="button" className="rounded-md bg-white/15 px-2.5 py-1 hover:bg-white/25" onClick={() => setWhatIf(null)}>
              Exit what-if
            </button>
          </span>
        </div>
      ) : null}

      <nav className="no-scrollbar -mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-ink/10" aria-label="Finance sections">
        {VIEWS.map((v) => (
          <button
            key={v.key}
            type="button"
            onClick={() => go(v.key)}
            aria-current={view === v.key ? "page" : undefined}
            className={`relative shrink-0 px-3 pt-1 pb-2.5 text-[0.86rem] transition-colors ${view === v.key ? "font-medium text-ink" : "text-ink-soft hover:text-ink"}`}
          >
            {v.label}
            {view === v.key ? <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-blue" /> : null}
          </button>
        ))}
      </nav>

      <div aria-busy={busy}>
        {view === "overview" && <Overview />}
        {view === "calendar" && <CalendarView initialDate={params.date} />}
        {view === "timeline" && <Timeline initialFilter={params.filter} />}
        {view === "budget" && <BudgetGrid initialLine={params.line} />}
        {view === "recurring" && <Recurring />}
        {view === "compare" && <Compare />}
        {view === "scenarios" && <Scenarios />}
        {view === "accounts" && <Accounts staffName={staffName} />}
        {view === "history" && <History />}
        {view === "import" && <ImportView />}
      </div>

      {itemDraft ? <ItemEditor draft={itemDraft} onClose={() => setItemDraft(null)} /> : null}

      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} role={t.tone === "error" ? "alert" : "status"} className={`pointer-events-auto rounded-lg px-4 py-3 text-[0.85rem] shadow-lg ${t.tone === "error" ? "bg-[#8a2333] text-white" : "bg-ink text-chalk"}`}>
            {t.msg}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
