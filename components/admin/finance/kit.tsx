"use client";
/** Shared pieces for the Finance dashboard: its context, money/date inputs, a modal, colour tags. */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { FinResult } from "@/app/admin/(app)/finance/actions";
import type { Forecast, Scope } from "@/lib/finance/engine";
import type { FinHistory } from "@/lib/finance/load";
import { centsToInput, fmtMoney, parseMoney } from "@/lib/finance/money";
import type { FinData, FinItem, FinScenario, ScenarioChange } from "@/lib/finance/types";

export const COLORS = { in: "#2c6447", out: "#8a2333", transfer: "#3d40b8", warn: "#8a5212", muted: "#6b6d80" };

export type ItemDraft = Partial<FinItem> & { id?: string };
export type WhatIf = { id?: string; name: string; notes: string | null; changes: ScenarioChange[] };

export type FinCtx = {
  /** The data on screen (with the what-if applied, if one is on). */
  data: FinData;
  /** The saved data. */
  base: FinData;
  history: FinHistory;
  scope: Scope;
  setScope: (s: Scope) => void;
  fc: Forecast;
  /** The forecast without the what-if (same as fc when none is on). */
  baseFc: Forecast;
  horizon: string;
  /** Run a saved edit; returns true when it saved. In a what-if, item edits become what-if changes instead. */
  edit: (op: Record<string, unknown>, opts?: { quiet?: boolean }) => Promise<boolean>;
  /** Merge the result of an action that returned fresh data (import, undo). */
  absorb: (r: FinResult<unknown>) => boolean;
  busy: boolean;
  openItem: (draft: ItemDraft | null) => void;
  whatIf: WhatIf | null;
  setWhatIf: (w: WhatIf | null) => void;
  go: (view: string, params?: Record<string, string>) => void;
  toast: (msg: string, tone?: "ok" | "error") => void;
  savedScenarios: FinScenario[];
};

export const Ctx = createContext<FinCtx | null>(null);
export function useFin() {
  const c = useContext(Ctx);
  if (!c) throw new Error("Finance context missing");
  return c;
}

export const money = (c: number, whole = false) => fmtMoney(c, { whole });
export const signed = (c: number) => fmtMoney(c, { sign: true });

export function useLookups() {
  const { data } = useFin();
  return {
    entity: (id: string | null | undefined) => data.entities.find((e) => e.id === id),
    account: (id: string | null | undefined) => data.accounts.find((a) => a.id === id),
    category: (id: string | null | undefined) => data.categories.find((c) => c.id === id),
    entityOfAccount: (id: string | null | undefined) => data.entities.find((e) => e.id === data.accounts.find((a) => a.id === id)?.entityId),
  };
}

/** A money box: type freely ("1,234.50", "$900"), saved as exact cents. */
export function MoneyInput({ value, onChange, className = "", autoFocus, onEnter, label, allowNegative, id }: { value: number | null; onChange: (c: number | null) => void; className?: string; autoFocus?: boolean; onEnter?: () => void; label?: string; allowNegative?: boolean; id?: string }) {
  const [text, setText] = useState(value == null ? "" : centsToInput(value));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value == null ? "" : centsToInput(value));
    }
  }, [value]);
  const bad = text.trim() !== "" && (parseMoney(text) == null || (!allowNegative && (parseMoney(text) ?? 0) < 0));
  return (
    <div className={`relative ${className}`}>
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[0.85rem] text-ink-soft">$</span>
      <input
        id={id}
        inputMode="decimal"
        aria-label={label}
        aria-invalid={bad || undefined}
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const c = parseMoney(e.target.value);
          last.current = c;
          onChange(c == null || (!allowNegative && c < 0) ? null : c);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        className={`w-full rounded-lg border bg-white py-2 pr-3 pl-6 text-right text-[0.88rem] text-ink tabular-nums focus:ring-2 focus:outline-none ${bad ? "border-[#8a2333] focus:ring-[#8a2333]/20" : "border-ink/15 focus:border-blue focus:ring-blue/20"}`}
      />
    </div>
  );
}

export const fieldCls = "w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-[0.88rem] text-ink focus:border-blue focus:ring-2 focus:ring-blue/20 focus:outline-none";

export function Field({ label, children, hint, className = "" }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[0.75rem] font-medium text-ink-soft">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[0.74rem] text-ink-soft">{hint}</span> : null}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input,select,textarea,button")?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} className={`flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-[#fffefb] shadow-xl sm:rounded-2xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="flex items-center justify-between gap-3 border-b border-ink/8 px-5 py-3.5">
          <h2 className="text-[1rem] font-semibold text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-ink-soft hover:bg-ink/5 hover:text-ink" aria-label="Close">
            <svg viewBox="0 0 12 12" className="h-3.5 w-3.5" aria-hidden>
              <path d="M3 3l6 6M9 3L3 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink/8 px-5 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

export function EntityDot({ color, className = "" }: { color?: string; className?: string }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${className}`} style={{ background: color ?? COLORS.muted }} />;
}

export function Tag({ children, tone = "neutral", title }: { children: ReactNode; tone?: "neutral" | "in" | "out" | "transfer" | "warn" | "info" | "ok"; title?: string }) {
  const cls = {
    neutral: "bg-ink/6 text-ink-soft",
    in: "bg-[#e6f0ea] text-[#2c6447]",
    out: "bg-[#f6e3e5] text-[#8a2333]",
    transfer: "bg-[#e9e9fb] text-[#3d40b8]",
    warn: "bg-[#f8eedd] text-[#8a5212]",
    info: "bg-[#e9e9fb] text-[#3d40b8]",
    ok: "bg-[#e6f0ea] text-[#2c6447]",
  }[tone];
  return (
    <span title={title} className={`inline-flex items-center rounded px-1.5 py-px text-[0.68rem] font-medium whitespace-nowrap ${cls}`}>
      {children}
    </span>
  );
}

/** Tags that say where a figure came from and how sure it is. */
export function SourceTags({ source, verified, estimate, certainty, status }: { source?: string; verified?: boolean; estimate?: boolean; certainty?: string; status?: string }) {
  return (
    <>
      {status === "actual" ? <Tag tone="ok">Actual</Tag> : null}
      {status === "cancelled" ? <Tag>Cancelled</Tag> : null}
      {verified ? <Tag tone="ok" title="Checked by you">Verified</Tag> : source === "imported" ? <Tag tone="info" title="From the imported budget; not yet checked">Imported</Tag> : null}
      {estimate ? <Tag tone="warn" title="An estimate, not a figure from a statement">Estimate</Tag> : null}
      {source === "scenario" ? <Tag tone="transfer">What-if</Tag> : null}
      {status !== "actual" && certainty === "uncertain" ? <Tag tone="warn" title="Date or amount not certain">Uncertain</Tag> : null}
      {status !== "actual" && certainty === "confirmed" ? <Tag tone="ok">Confirmed</Tag> : null}
    </>
  );
}

export const amountClass = (cents: number, transfer = false) => (transfer ? "text-[#3d40b8]" : cents < 0 ? "text-[#8a2333]" : "text-[#2c6447]");

export function SmallButton({ children, onClick, disabled, tone = "secondary", title, type = "button" }: { children: ReactNode; onClick?: () => void; disabled?: boolean; tone?: "secondary" | "primary" | "danger" | "ghost"; title?: string; type?: "button" | "submit" }) {
  const cls = {
    primary: "bg-ink text-chalk hover:bg-blue",
    secondary: "border border-ink/15 bg-white text-ink hover:border-ink/40",
    danger: "border border-[#8a2333]/30 bg-white text-[#8a2333] hover:bg-[#f6e3e5]",
    ghost: "text-ink-soft hover:bg-ink/5 hover:text-ink",
  }[tone];
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick} className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[0.8rem] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${cls}`}>
      {children}
    </button>
  );
}

/** "Mon, Dec 4" style label for a yyyy-mm-dd date input. */
export function DateInput({ value, onChange, min, max, label, className = "" }: { value: string | null; onChange: (d: string | null) => void; min?: string; max?: string; label?: string; className?: string }) {
  return <input type="date" aria-label={label} value={value ?? ""} min={min} max={max} onChange={(e) => onChange(e.target.value || null)} className={`${fieldCls} ${className}`} />;
}
