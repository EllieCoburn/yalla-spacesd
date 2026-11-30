"use client";
import { useMemo, useState } from "react";
import { addDays, fmtDay } from "@/lib/finance/dates";
import { occurrences } from "@/lib/finance/engine";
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
            <p className="text-[0.75rem] text-ink-soft">What’s owed is tracked here, never as cash. Payments come from the linked recurring payment.</p>
          </div>
          <SmallButton onClick={() => setLoan({})} disabled={!!whatIf}>
            + Loan
          </SmallButton>
        </div>
        {loans.length ? (
          <ul className="divide-y divide-ink/6">
            {loans.map((l) => {
              const s = data.series.find((x) => x.id === l.seriesId);
              const paid = s ? occurrences(s, data.today, horizon).length * s.amountCents : 0;
              return (
                <li key={l.id}>
                  <button type="button" onClick={() => !whatIf && setLoan(l)} className="grid w-full gap-1 px-5 py-3 text-left text-[0.84rem] hover:bg-mist/30 sm:grid-cols-[1fr_auto]">
                    <span>
                      <span className="flex items-center gap-2 font-medium">
                        <EntityDot color={L.entity(l.entityId)?.color} />
                        {l.name}
                        {l.lender ? <span className="font-normal text-ink-soft">· {l.lender}</span> : null}
                      </span>
                      <span className="text-[0.78rem] text-ink-soft">
                        {l.rateBps != null ? `${(l.rateBps / 100).toFixed(2)}% · ` : ""}
                        {s ? `${money(s.amountCents)} ${freqLabel(s).toLowerCase()} · ${money(paid, true)} in payments through ${fmtDay(horizon, "day")}` : "No payment schedule linked"}
                        {l.payoffDate ? ` · payoff ${fmtDay(l.payoffDate, "day")}` : ""}
                      </span>
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="block font-medium">{l.balanceCents != null ? money(l.balanceCents) : "—"}</span>
                      <span className="text-[0.72rem] text-ink-soft">{l.balanceAsOf ? `owed as of ${fmtDay(l.balanceAsOf, "day")}` : "balance owed"}</span>
                    </span>
                  </button>
                </li>
              );
            })}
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
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const rateBps = f.rate.trim() === "" ? null : Math.round(Number(f.rate) * 100);
  const valid = f.name.trim() && f.entityId && (rateBps == null || (Number.isFinite(rateBps) && rateBps >= 0 && rateBps <= 10000));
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
        <Field label="Interest rate (% a year)">
          <input inputMode="decimal" value={f.rate} onChange={(e) => set("rate", e.target.value)} className={fieldCls} placeholder="e.g. 7.25" />
        </Field>
        <Field label="Balance owed (principal)">
          <MoneyInput value={f.balanceCents} onChange={(c) => set("balanceCents", c)} label="Balance owed" />
        </Field>
        <Field label="As of">
          <DateInput value={f.balanceAsOf} onChange={(d) => d && set("balanceAsOf", d)} max={data.today} label="Balance as of" />
        </Field>
        <Field label="Payments" hint="The recurring payment that pays this loan.">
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
        <Field label="Payoff date (optional)">
          <DateInput value={f.payoffDate} onChange={(d) => set("payoffDate", d)} label="Payoff date" />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className={fieldCls} maxLength={2000} />
        </Field>
      </div>
    </Modal>
  );
}
