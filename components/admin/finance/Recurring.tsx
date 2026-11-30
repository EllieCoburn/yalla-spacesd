"use client";
import { useMemo, useState } from "react";
import { addDays, fmtDay } from "@/lib/finance/dates";
import { loanProgress, occurrences } from "@/lib/finance/engine";
import type { Certainty, Direction, FinLoan, FinSeries, Frequency } from "@/lib/finance/types";
import { amountClass, DateInput, EntityDot, Field, fieldCls, Modal, money, MoneyInput, SmallButton, SourceTags, Tag, useFin, useLookups } from "./kit";

const FREQ: { v: Frequency; label: string }[] = [
  { v: "weekly", label: "Weekly" },
  { v: "biweekly", label: "Every 2 weeks" },
  { v: "semimonthly", label: "Twice a month" },
  { v: "monthly", label: "Monthly" },
  { v: "quarterly", label: "Quarterly" },
  { v: "annually", label: "Yearly" },
  { v: "daily", label: "Daily" },
  { v: "every_n_days", label: "Every N days (custom)" },
];
export const freqLabel = (s: Pick<FinSeries, "frequency" | "intervalN" | "daysOfMonth">) => {
  if (s.frequency === "every_n_days") return `Every ${s.intervalN} days`;
  if (s.frequency === "semimonthly") return `Twice a month (${(s.daysOfMonth ?? [1, 15]).map(ord).join(" & ")})`;
  if (s.frequency === "monthly" && s.daysOfMonth?.length) return `Monthly on the ${ord(s.daysOfMonth[0])}`;
  return FREQ.find((f) => f.v === s.frequency)?.label ?? s.frequency;
};
const ord = (n: number) => (n >= 31 ? "last day" : `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`);

export function Recurring() {
  const { data, scope, whatIf, horizon } = useFin();
  const L = useLookups();
  const [editing, setEditing] = useState<Partial<FinSeries> | null>(null);
  const [loan, setLoan] = useState<Partial<FinLoan> | null>(null);
  const inScope = (entityId: string) => scope.kind === "all" || (scope.kind === "entity" && scope.entityId === entityId);
  const series = data.series.filter((s) => inScope(s.entityId) && (!s.endDate || s.endDate >= data.today));
  const ended = data.series.filter((s) => inScope(s.entityId) && s.endDate && s.endDate < data.today);
  const loans = data.loans.filter((l) => inScope(l.entityId));
  const next = (s: FinSeries) => occurrences(s, data.today, addDays(data.today, 400))[0] ?? null;
  const perMonth = (s: FinSeries) => {
    const days = occurrences(s, data.today, horizon).length;
    const months = Math.max(1, (new Date(`${horizon}T12:00:00Z`).getTime() - new Date(`${data.today}T12:00:00Z`).getTime()) / (30.44 * 86400000));
    return Math.round((days * s.amountCents) / months);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
        <div className="flex items-center justify-between border-b border-ink/8 px-5 py-3.5">
          <h2 className="text-[0.95rem] font-semibold text-ink">Recurring transactions</h2>
          <SmallButton tone="primary" onClick={() => setEditing({})}>
            + Recurring
          </SmallButton>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[0.84rem]">
            <thead>
              <tr className="text-[0.7rem] tracking-[0.04em] text-ink-soft uppercase">
                <th className="px-5 py-2 text-left font-medium">Name</th>
                <th className="px-3 py-2 text-left font-medium">Schedule</th>
                <th className="px-3 py-2 text-left font-medium">Next</th>
                <th className="px-3 py-2 text-left font-medium">Account</th>
                <th className="px-3 py-2 text-right font-medium">≈ per month</th>
                <th className="px-5 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/6">
              {series.map((s) => {
                const n = next(s);
                const sign = s.direction === "in" ? 1 : -1;
                return (
                  <tr key={s.id} className="cursor-pointer hover:bg-mist/30" onClick={() => setEditing(s)}>
                    <td className="px-5 py-2">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <EntityDot color={L.entity(s.entityId)?.color} />
                        {s.name}
                        {s.loanId ? <Tag>Loan</Tag> : null}
                        {s.direction === "transfer" ? <Tag tone="transfer">Transfer</Tag> : null}
                        <SourceTags source={s.source} verified={s.verified} certainty={s.certainty} />
                      </span>
                    </td>
                    <td className="px-3 py-2 text-ink-soft">
                      {freqLabel(s)}
                      {s.endDate ? ` · until ${fmtDay(s.endDate, "day")}` : ""}
                    </td>
                    <td className="px-3 py-2">{n ? fmtDay(n) : "—"}</td>
                    <td className="px-3 py-2 text-ink-soft">{L.account(s.accountId)?.name}</td>
                    <td className="px-3 py-2 text-right text-ink-soft tabular-nums">{money(perMonth(s), true)}</td>
                    <td className={`px-5 py-2 text-right tabular-nums ${amountClass(sign * s.amountCents, s.direction === "transfer")}`}>{money(s.amountCents)}</td>
                  </tr>
                );
              })}
              {!series.length ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-ink-soft">
                    No recurring transactions yet. Add payroll, rent, loan payments or regular deposits here; each occurrence can still be moved or changed on its own.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {ended.length ? <p className="border-t border-ink/8 px-5 py-2 text-[0.75rem] text-ink-soft">Ended: {ended.map((s) => s.name).join(", ")}</p> : null}
      </section>

      <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
        <div className="flex items-center justify-between border-b border-ink/8 px-5 py-3.5">
          <div>
            <h2 className="text-[0.95rem] font-semibold text-ink">Loans</h2>
            <p className="text-[0.75rem] text-ink-soft">What’s owed is tracked here, never as cash. The balance goes down as each linked repayment comes due; update it from your lender’s dashboard any time.</p>
          </div>
          <span className="shrink-0">
            <SmallButton onClick={() => setLoan({})} disabled={!!whatIf}>
              + Loan
            </SmallButton>
          </span>
        </div>
        {loans.length ? (
          <ul className="divide-y divide-ink/6">
            {loans.map((l) => (
              <li key={l.id}>
                <LoanCard loan={l} onEdit={() => !whatIf && setLoan(l)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-[0.84rem] text-ink-soft">No loans recorded.</p>
        )}
      </section>

      {editing ? <SeriesEditor draft={editing} onClose={() => setEditing(null)} /> : null}
      {loan ? <LoanEditor draft={loan} onClose={() => setLoan(null)} /> : null}
    </div>
  );
}

function SeriesEditor({ draft, onClose }: { draft: Partial<FinSeries>; onClose: () => void }) {
  const { data, edit, busy, whatIf } = useFin();
  const L = useLookups();
  const isNew = !draft.id;
  const [f, setF] = useState({
    name: draft.name ?? "",
    direction: (draft.direction ?? "out") as Direction,
    accountId: draft.accountId ?? data.accounts[0]?.id ?? "",
    toAccountId: draft.toAccountId ?? null,
    transferKind: draft.transferKind ?? "account_transfer",
    amountCents: draft.amountCents ?? (null as number | null),
    frequency: (draft.frequency ?? "monthly") as Frequency,
    intervalN: draft.intervalN ?? 1,
    daysOfMonth: draft.daysOfMonth ?? null,
    startDate: draft.startDate ?? data.today,
    endDate: draft.endDate ?? null,
    certainty: (draft.certainty ?? "expected") as Certainty,
    categoryId: draft.categoryId ?? null,
    notes: draft.notes ?? "",
    verified: draft.verified ?? false,
  });
  const [applyFrom, setApplyFrom] = useState<string | null>(isNew ? null : data.today > (draft.startDate ?? "") ? data.today : (draft.startDate ?? null));
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const needsDays = f.frequency === "semimonthly" || f.frequency === "monthly" || f.frequency === "quarterly" || f.frequency === "annually";
  const days = f.daysOfMonth ?? (f.frequency === "semimonthly" ? [1, 15] : [Number(f.startDate.slice(8))]);
  const preview = useMemo(() => occurrences({ ...f, daysOfMonth: needsDays ? days : null }, applyFrom ?? f.startDate, addDays(applyFrom ?? f.startDate, 400)).slice(0, 5), [f, applyFrom, needsDays, days]);
  const valid = f.name.trim() && f.amountCents != null && f.accountId && (f.direction !== "transfer" || (f.toAccountId && f.toAccountId !== f.accountId));

  async function save() {
    if (!valid) return;
    const ok = await edit({
      op: "series.save",
      id: draft.id,
      applyFrom: isNew ? undefined : (applyFrom ?? undefined),
      name: f.name.trim(),
      direction: f.direction,
      accountId: f.accountId,
      toAccountId: f.direction === "transfer" ? f.toAccountId : null,
      transferKind: f.direction === "transfer" ? f.transferKind : null,
      amountCents: f.amountCents,
      frequency: f.frequency,
      intervalN: f.intervalN,
      daysOfMonth: needsDays ? days : null,
      startDate: f.startDate,
      endDate: f.endDate,
      certainty: f.certainty,
      categoryId: f.categoryId,
      notes: f.notes.trim() || null,
      verified: f.verified,
    });
    if (ok) onClose();
  }
  const acctOptions = data.accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {L.entity(a.entityId)?.name} · {a.name}
    </option>
  ));

  return (
    <Modal
      title={isNew ? "New recurring transaction" : draft.name!}
      onClose={onClose}
      footer={
        <>
          {!isNew && !whatIf ? (
            <SmallButton
              tone="danger"
              disabled={busy}
              onClick={async () => {
                if (await edit({ op: "series.end", id: draft.id, endDate: addDays(data.today, -1) })) onClose();
              }}
              title="Stops future occurrences; past ones stay"
            >
              End it now
            </SmallButton>
          ) : null}
          <span className="flex-1" />
          <SmallButton tone="ghost" onClick={onClose}>
            Cancel
          </SmallButton>
          <SmallButton tone="primary" disabled={!valid || busy} onClick={save}>
            Save
          </SmallButton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2">
          <input value={f.name} onChange={(e) => set("name", e.target.value)} className={fieldCls} maxLength={200} placeholder="e.g. Payroll" />
        </Field>
        <Field label="Type">
          <select value={f.direction} onChange={(e) => set("direction", e.target.value as Direction)} className={fieldCls} disabled={!isNew}>
            <option value="out">Money out</option>
            <option value="in">Money in</option>
            <option value="transfer">Transfer</option>
          </select>
        </Field>
        <Field label="Amount each time">
          <MoneyInput value={f.amountCents} onChange={(c) => set("amountCents", c)} label="Amount" />
        </Field>
        <Field label={f.direction === "transfer" ? "From account" : "Account"}>
          <select value={f.accountId} onChange={(e) => set("accountId", e.target.value)} className={fieldCls}>
            {acctOptions}
          </select>
        </Field>
        {f.direction === "transfer" ? (
          <Field label="To account">
            <select value={f.toAccountId ?? ""} onChange={(e) => set("toAccountId", e.target.value || null)} className={fieldCls}>
              <option value="">Choose…</option>
              {acctOptions}
            </select>
          </Field>
        ) : (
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
        )}
        <Field label="How often">
          <select value={f.frequency} onChange={(e) => (set("frequency", e.target.value as Frequency), set("daysOfMonth", null))} className={fieldCls}>
            {FREQ.map((x) => (
              <option key={x.v} value={x.v}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        {f.frequency === "every_n_days" ? (
          <Field label="Every how many days">
            <input type="number" min={1} max={366} value={f.intervalN} onChange={(e) => set("intervalN", Math.max(1, Math.min(366, Number(e.target.value) || 1)))} className={fieldCls} />
          </Field>
        ) : needsDays ? (
          <Field label={f.frequency === "semimonthly" ? "Days of the month" : "Day of the month"} hint="31 means the last day of each month.">
            <div className="flex gap-2">
              {(f.frequency === "semimonthly" ? [0, 1] : [0]).map((k) => (
                <input
                  key={k}
                  type="number"
                  min={1}
                  max={31}
                  value={days[k] ?? ""}
                  aria-label={`Day ${k + 1}`}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(31, Number(e.target.value) || 1));
                    const next = [...days];
                    next[k] = v;
                    set("daysOfMonth", next);
                  }}
                  className={fieldCls}
                />
              ))}
            </div>
          </Field>
        ) : (
          <span />
        )}
        <Field label="Starts">
          <DateInput value={f.startDate} onChange={(d) => d && set("startDate", d)} label="Starts" />
        </Field>
        <Field label="Ends (optional)">
          <DateInput value={f.endDate} onChange={(d) => set("endDate", d)} min={f.startDate} label="Ends" />
        </Field>
        <Field label="How sure">
          <select value={f.certainty} onChange={(e) => set("certainty", e.target.value as Certainty)} className={fieldCls}>
            <option value="confirmed">Confirmed</option>
            <option value="expected">Expected</option>
            <option value="uncertain">Uncertain</option>
          </select>
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-[0.83rem]">
          <input type="checkbox" checked={f.verified} onChange={(e) => set("verified", e.target.checked)} className="h-4 w-4" /> Verified
        </label>
        <Field label="Notes" className="sm:col-span-2">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className={fieldCls} maxLength={2000} />
        </Field>
        {!isNew ? (
          <Field label="Apply these changes from" className="sm:col-span-2" hint="Occurrences before this date keep their old amount and schedule, so history isn’t rewritten.">
            <DateInput value={applyFrom} onChange={setApplyFrom} label="Apply from" />
          </Field>
        ) : null}
      </div>
      <p className="mt-4 text-[0.78rem] text-ink-soft">Next: {preview.length ? preview.map((d) => fmtDay(d, "day")).join(" · ") : "none in the next year"}</p>
    </Modal>
  );
}

function LoanEditor({ draft, onClose }: { draft: Partial<FinLoan>; onClose: () => void }) {
  const { data, edit, busy } = useFin();
  const [f, setF] = useState({
    name: draft.name ?? "",
    entityId: draft.entityId ?? data.entities[0]?.id ?? "",
    lender: draft.lender ?? "",
    balanceCents: draft.balanceCents ?? null,
    balanceAsOf: draft.balanceAsOf ?? data.today,
    rate: draft.rateBps != null ? (draft.rateBps / 100).toString() : "",
    seriesId: draft.seriesId ?? null,
    payoffDate: draft.payoffDate ?? null,
    notes: draft.notes ?? "",
    totalCents: draft.totalCents ?? null,
    withhold: draft.withholdBps != null ? (draft.withholdBps / 100).toString() : "",
    minPaymentCents: draft.minPaymentCents ?? null,
    minPeriodDays: draft.minPeriodDays != null ? String(draft.minPeriodDays) : "",
    repaymentStart: draft.repaymentStart ?? null,
    periodRemainingCents: draft.periodRemainingCents ?? null,
    repaymentLine: (draft.id ? data.lines.find((x) => x.loanId === draft.id)?.name : null) ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const lineNames = [...new Set(data.lines.filter((x) => x.entityId === f.entityId && x.direction === "out").map((x) => x.name))].sort();
  const withholdBps = f.withhold.trim() === "" ? null : Math.round(Number(f.withhold) * 100);
  const periodDays = f.minPeriodDays.trim() === "" ? null : Math.round(Number(f.minPeriodDays));
  const rateBps = f.rate.trim() === "" ? null : Math.round(Number(f.rate) * 100);
  const valid =
    f.name.trim() &&
    f.entityId &&
    (rateBps == null || (Number.isFinite(rateBps) && rateBps >= 0 && rateBps <= 10000)) &&
    (withholdBps == null || (Number.isFinite(withholdBps) && withholdBps >= 0 && withholdBps <= 10000)) &&
    (periodDays == null || (Number.isFinite(periodDays) && periodDays >= 1 && periodDays <= 366));
  const save = async () => {
    if (!valid) return;
    const ok = await edit({
      op: "loan.save",
      id: draft.id,
      entityId: f.entityId,
      name: f.name.trim(),
      lender: f.lender.trim() || null,
      balanceCents: f.balanceCents,
      balanceAsOf: f.balanceCents != null ? f.balanceAsOf : null,
      rateBps,
      paymentCents: data.series.find((s) => s.id === f.seriesId)?.amountCents ?? null,
      seriesId: f.seriesId,
      payoffDate: f.payoffDate,
      notes: f.notes.trim() || null,
      totalCents: f.totalCents,
      withholdBps,
      minPaymentCents: f.minPaymentCents,
      minPeriodDays: periodDays,
      repaymentStart: f.repaymentStart,
      periodRemainingCents: f.periodRemainingCents,
      repaymentLine: f.repaymentLine || null,
    });
    if (ok) onClose();
  };
  return (
    <Modal
      title={draft.id ? draft.name! : "New loan"}
      onClose={onClose}
      footer={
        <>
          {draft.id ? (
            <SmallButton
              tone="danger"
              disabled={busy}
              onClick={async () => {
                if (await edit({ op: "loan.archive", id: draft.id })) onClose();
              }}
            >
              Archive
            </SmallButton>
          ) : null}
          <span className="flex-1" />
          <SmallButton tone="ghost" onClick={onClose}>
            Cancel
          </SmallButton>
          <SmallButton tone="primary" disabled={!valid || busy} onClick={save}>
            Save
          </SmallButton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input value={f.name} onChange={(e) => set("name", e.target.value)} className={fieldCls} maxLength={120} />
        </Field>
        <Field label="Borrower">
          <select value={f.entityId} onChange={(e) => set("entityId", e.target.value)} className={fieldCls}>
            {data.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Lender">
          <input value={f.lender} onChange={(e) => set("lender", e.target.value)} className={fieldCls} maxLength={120} />
        </Field>
        <Field label="Interest rate (% a year)" hint="Leave blank for a fixed-fee loan.">
          <input inputMode="decimal" value={f.rate} onChange={(e) => set("rate", e.target.value)} className={fieldCls} placeholder="e.g. 7.25" />
        </Field>
        <Field label="Outstanding balance" hint="From your lender’s dashboard. Repayments after this date bring it down.">
          <MoneyInput value={f.balanceCents} onChange={(c) => set("balanceCents", c)} label="Outstanding balance" />
        </Field>
        <Field label="As of">
          <DateInput value={f.balanceAsOf} onChange={(d) => d && set("balanceAsOf", d)} max={data.today} label="Balance as of" />
        </Field>
        <Field label="Total to repay" hint="Amount borrowed plus fees, for the “paid so far” bar.">
          <MoneyInput value={f.totalCents} onChange={(c) => set("totalCents", c)} label="Total to repay" />
        </Field>
        <Field label="Share of sales withheld (%)" hint="For loans repaid from each payout, e.g. 22.">
          <input inputMode="decimal" value={f.withhold} onChange={(e) => set("withhold", e.target.value)} className={fieldCls} placeholder="e.g. 22" />
        </Field>
        <Field label="Repaid by" hint="The budget lines that are this loan’s repayments.">
          <select value={f.repaymentLine} onChange={(e) => set("repaymentLine", e.target.value)} className={fieldCls}>
            <option value="">None</option>
            {lineNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Minimum payment" hint="Owed each period (if your loan has one).">
          <MoneyInput value={f.minPaymentCents} onChange={(c) => set("minPaymentCents", c)} label="Minimum payment" />
        </Field>
        <Field label="Every (days)">
          <input inputMode="numeric" value={f.minPeriodDays} onChange={(e) => set("minPeriodDays", e.target.value)} className={fieldCls} placeholder="e.g. 60" />
        </Field>
        <Field label="Repayment start date">
          <DateInput value={f.repaymentStart} onChange={(d) => set("repaymentStart", d)} label="Repayment start date" />
        </Field>
        <Field label="Left to meet this period’s minimum" hint="As of the balance date above.">
          <MoneyInput value={f.periodRemainingCents} onChange={(c) => set("periodRemainingCents", c)} label="Left to meet the minimum" />
        </Field>
        <Field label="Recurring payment (optional)" hint="For loans paid on a fixed schedule.">
          <select value={f.seriesId ?? ""} onChange={(e) => set("seriesId", e.target.value || null)} className={fieldCls}>
            <option value="">None</option>
            {data.series
              .filter((s) => s.direction === "out")
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({money(s.amountCents)} {freqLabel(s).toLowerCase()})
                </option>
              ))}
          </select>
        </Field>
        <Field label="Final repayment date (optional)">
          <DateInput value={f.payoffDate} onChange={(d) => set("payoffDate", d)} label="Payoff date" />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className={fieldCls} maxLength={2000} />
        </Field>
      </div>
    </Modal>
  );
}

function LoanCard({ loan, onEdit }: { loan: FinLoan; onEdit: () => void }) {
  const { data, fc, horizon } = useFin();
  const L = useLookups();
  const p = useMemo(() => loanProgress(loan, data, fc.items, horizon), [loan, data, fc.items, horizon]);
  const pct = p.paidShare != null ? Math.round(p.paidShare * 1000) / 10 : null;
  const upcoming = p.periods.filter((x) => x.end >= data.today).slice(0, 4);
  return (
    <div className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
            <EntityDot color={L.entity(loan.entityId)?.color} />
            {loan.name}
            {loan.lender ? <span className="font-normal text-ink-soft">· {loan.lender}</span> : null}
            {loan.withholdBps ? <Tag>{(loan.withholdBps / 100).toFixed(loan.withholdBps % 100 ? 2 : 0)}% of each payout</Tag> : null}
          </p>
          <p className="mt-0.5 text-[0.78rem] text-ink-soft">
            {p.anchorDate ? `Balance entered for ${fmtDay(p.anchorDate, "day")}` : "No balance entered yet"}
            {p.paidSinceAnchorCents ? ` · ${money(p.paidSinceAnchorCents)} repaid since` : ""}
            {loan.payoffDate ? ` · final repayment date ${fmtDay(loan.payoffDate, "day")}, ${loan.payoffDate.slice(0, 4)}` : ""}
          </p>
        </div>
        <SmallButton tone="ghost" onClick={onEdit}>
          Edit / update balance
        </SmallButton>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <p className="text-[0.72rem] font-medium tracking-[0.04em] text-ink-soft uppercase">Outstanding balance</p>
          <p className="font-serif text-[1.7rem] leading-tight tabular-nums text-ink">{p.outstandingNowCents != null ? money(p.outstandingNowCents) : "—"}</p>
          {pct != null ? (
            <>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink/8" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${pct}% repaid`}>
                <div className="h-full rounded-full bg-[#3d40b8] transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1 text-right text-[0.76rem] text-ink-soft tabular-nums">
                {pct}% of {money(p.totalCents!, true)} paid
              </p>
            </>
          ) : (
            <p className="mt-1 text-[0.76rem] text-ink-soft">Add the total to repay to see how much is paid.</p>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-1 text-[0.8rem] tabular-nums sm:grid-cols-1 sm:text-right">
          <div>
            <dt className="text-ink-soft">Scheduled repayments through {fmtDay(horizon, "day")}</dt>
            <dd className="font-medium">{money(p.scheduledAheadCents, true)}</dd>
          </div>
          <div>
            <dt className="text-ink-soft">{p.payoffDate ? "Paid off" : `Left on ${fmtDay(horizon, "day")}`}</dt>
            <dd className="font-medium">{p.payoffDate ? fmtDay(p.payoffDate) : p.outstandingAtEndCents != null ? money(p.outstandingAtEndCents, true) : "—"}</dd>
          </div>
        </dl>
      </div>
      {p.overScheduledCents > 0 ? <p className="mt-2 text-[0.78rem] text-[#8a5212]">Scheduled repayments exceed the balance by {money(p.overScheduledCents)}; they’d stop once it’s paid off.</p> : null}

      {upcoming.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[480px] text-[0.78rem] tabular-nums">
            <thead>
              <tr className="text-[0.68rem] tracking-[0.04em] text-ink-soft uppercase">
                <th className="py-1 text-left font-medium">Minimum due by</th>
                <th className="py-1 text-right font-medium">Still needed</th>
                <th className="py-1 text-right font-medium">Scheduled</th>
                <th className="py-1 text-right font-medium" />
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/6">
              {upcoming.map((x) => (
                <tr key={x.end}>
                  <td className="py-1.5">
                    {fmtDay(x.end)} {x.current ? <Tag tone="info">Current</Tag> : null}
                  </td>
                  <td className="py-1.5 text-right">{money(x.neededCents)}</td>
                  <td className="py-1.5 text-right">{money(x.scheduledCents)}</td>
                  <td className="py-1.5 pl-3 text-right">{x.shortCents ? <Tag tone="out">Short {money(x.shortCents, true)}</Tag> : <Tag tone="ok">On track</Tag>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
