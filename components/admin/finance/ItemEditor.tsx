"use client";
import { useState } from "react";
import { fmtDay } from "@/lib/finance/dates";
import type { Certainty, Direction } from "@/lib/finance/types";
import { DateInput, Field, fieldCls, Modal, MoneyInput, money, SmallButton, SourceTags, Tag, useFin, useLookups, type ItemDraft } from "./kit";

const KINDS = [
  { v: "account_transfer", label: "Between accounts" },
  { v: "owner_contribution", label: "Owner contribution" },
  { v: "intercompany", label: "Between entities (loan / repayment)" },
];

export function ItemEditor({ draft, onClose }: { draft: ItemDraft; onClose: () => void }) {
  const { data, edit, busy, go, whatIf } = useFin();
  const L = useLookups();
  const isNew = !draft.id;
  const firstAccount = data.accounts[0]?.id ?? "";
  const [f, setF] = useState({
    description: draft.description ?? "",
    direction: (draft.direction ?? "out") as Direction,
    amountCents: draft.amountCents ?? (null as number | null),
    date: draft.date === undefined ? data.today : draft.date,
    accountId: draft.accountId ?? firstAccount,
    toAccountId: draft.toAccountId ?? null,
    transferKind: draft.transferKind ?? "account_transfer",
    categoryId: draft.categoryId ?? null,
    certainty: (draft.certainty ?? "expected") as Certainty,
    notes: draft.notes ?? "",
    verified: draft.verified ?? false,
  });
  const [actual, setActual] = useState<{ cents: number | null; date: string | null } | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const line = draft.budgetLineId ? data.lines.find((l) => l.id === draft.budgetLineId) : null;
  const series = draft.seriesId ? data.series.find((s) => s.id === draft.seriesId) : null;
  const late = !isNew && draft.status === "planned" && draft.direction === "in" && draft.date && draft.date < data.today;
  const overdue = !isNew && draft.status === "planned" && draft.direction === "out" && draft.date && draft.date < data.today;
  const valid = f.description.trim() && f.amountCents != null && f.accountId && (f.direction !== "transfer" || (f.toAccountId && f.toAccountId !== f.accountId));

  async function save() {
    if (!valid) return;
    if (isNew) {
      const ok = await edit({
        op: "item.create",
        description: f.description.trim(),
        direction: f.direction,
        amountCents: f.amountCents,
        date: f.date,
        accountId: f.accountId,
        toAccountId: f.direction === "transfer" ? f.toAccountId : null,
        transferKind: f.direction === "transfer" ? f.transferKind : null,
        categoryId: f.categoryId,
        certainty: f.certainty,
        notes: f.notes.trim() || null,
        verified: f.verified,
      });
      if (ok) onClose();
      return;
    }
    const patch: Record<string, unknown> = {};
    if (f.description.trim() !== draft.description) patch.description = f.description.trim();
    if (f.amountCents !== draft.amountCents) patch.amountCents = f.amountCents;
    if (f.date !== draft.date) patch.date = f.date;
    if (f.accountId !== draft.accountId) patch.accountId = f.accountId;
    if (f.direction === "transfer" && f.toAccountId !== draft.toAccountId) patch.toAccountId = f.toAccountId;
    if (f.direction === "transfer" && f.transferKind !== draft.transferKind) patch.transferKind = f.transferKind;
    if (f.categoryId !== draft.categoryId) patch.categoryId = f.categoryId;
    if (f.certainty !== draft.certainty) patch.certainty = f.certainty;
    if ((f.notes.trim() || null) !== (draft.notes ?? null)) patch.notes = f.notes.trim() || null;
    if (f.verified !== draft.verified) patch.verified = f.verified;
    if (!Object.keys(patch).length) return onClose();
    if (await edit({ op: "item.update", id: draft.id, description: f.description.trim(), ...patch })) onClose();
  }

  async function markActual() {
    if (!actual || actual.cents == null || !actual.date) return;
    if (await edit({ op: "item.actual", id: draft.id, actualCents: actual.cents, actualDate: actual.date })) onClose();
  }

  const verb = f.direction === "in" ? "received" : f.direction === "out" ? "paid" : "transferred";
  const acctOptions = data.accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {L.entity(a.entityId)?.name} · {a.name}
    </option>
  ));

  return (
    <Modal
      title={isNew ? (whatIf ? "Add to the what-if" : "Add a transaction") : draft.virtual ? "Edit this occurrence" : "Edit transaction"}
      onClose={onClose}
      footer={
        <>
          {!isNew && draft.status !== "actual" ? (
            <SmallButton
              tone="danger"
              disabled={busy}
              onClick={async () => {
                if (await edit({ op: "item.delete", id: draft.id })) onClose();
              }}
            >
              {draft.seriesId ? "Skip this one" : "Remove"}
            </SmallButton>
          ) : null}
          <span className="flex-1" />
          <SmallButton tone="ghost" onClick={onClose}>
            Cancel
          </SmallButton>
          <SmallButton tone="primary" disabled={!valid || busy} onClick={save}>
            {isNew ? "Add" : "Save"}
          </SmallButton>
        </>
      }
    >
      {!isNew ? (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <SourceTags source={draft.source} verified={draft.verified} certainty={draft.certainty} status={draft.status} />
          {line ? (
            <button type="button" className="text-[0.78rem] text-blue hover:underline" onClick={() => (onClose(), go("budget", { line: line.id }))}>
              Part of {line.name} ({fmtDay(line.month, "month")}) →
            </button>
          ) : null}
        </div>
      ) : null}
      {series ? (
        <p className="mb-3 rounded-lg bg-ink/4 px-3 py-2 text-[0.8rem] text-ink-soft">
          One occurrence of <strong className="text-ink">{series.name}</strong>
          {draft.occurrenceDate ? ` (due ${fmtDay(draft.occurrenceDate)})` : ""}. Changes here affect only this date.{" "}
          <button type="button" className="text-blue hover:underline" onClick={() => (onClose(), go("recurring"))}>
            Change the whole series
          </button>
        </p>
      ) : null}
      {late ? (
        <p className="mb-3 rounded-lg bg-[#f8eedd] px-3 py-2 text-[0.8rem] text-[#8a5212]">
          Expected {fmtDay(draft.date!)} and not marked received, so it isn’t counted as cash. Move it to the date you now expect it, or mark it received.
        </p>
      ) : null}
      {overdue ? <p className="mb-3 rounded-lg bg-[#f6e3e5] px-3 py-2 text-[0.8rem] text-[#8a2333]">Due {fmtDay(draft.date!)} and not marked paid. It’s counted as still owed today.</p> : null}

      {draft.status === "actual" ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#e6f0ea] px-3 py-2 text-[0.83rem] text-[#2c6447]">
          <span>
            Actually {verb}: <strong>{money(draft.actualCents ?? draft.amountCents ?? 0)}</strong> on {fmtDay(draft.actualDate ?? draft.date ?? data.today)}
            {draft.actualCents != null && draft.actualCents !== draft.amountCents ? ` (forecast ${money(draft.amountCents!)})` : ""}
          </span>
          <SmallButton
            disabled={busy}
            onClick={async () => {
              if (await edit({ op: "item.unactual", id: draft.id })) onClose();
            }}
          >
            Not yet {verb}
          </SmallButton>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Description" className="sm:col-span-2">
          <input value={f.description} onChange={(e) => set("description", e.target.value)} className={fieldCls} maxLength={200} placeholder="e.g. PH Brightwheel deposit" />
        </Field>
        <Field label="Type">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-ink/5 p-1" role="radiogroup">
            {(
              [
                ["in", "Money in"],
                ["out", "Money out"],
                ["transfer", "Transfer"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={f.direction === v}
                disabled={!isNew && draft.direction !== v}
                onClick={() => set("direction", v)}
                className={`rounded-md px-2 py-1.5 text-[0.78rem] disabled:opacity-40 ${f.direction === v ? "bg-white font-medium text-ink shadow-sm" : "text-ink-soft"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Amount">
          <MoneyInput value={f.amountCents} onChange={(c) => set("amountCents", c)} onEnter={save} label="Amount" />
        </Field>
        <Field label={f.direction === "transfer" ? "From account" : "Account"}>
          <select value={f.accountId} onChange={(e) => set("accountId", e.target.value)} className={fieldCls}>
            {acctOptions}
          </select>
        </Field>
        {f.direction === "transfer" ? (
          <>
            <Field label="To account">
              <select value={f.toAccountId ?? ""} onChange={(e) => set("toAccountId", e.target.value || null)} className={fieldCls}>
                <option value="">Choose…</option>
                {acctOptions}
              </select>
            </Field>
            <Field label="Kind of transfer" hint="Transfers move cash; they’re never counted as income or spending." className="sm:col-span-2">
              <select value={f.transferKind} onChange={(e) => set("transferKind", e.target.value)} className={fieldCls}>
                {KINDS.map((k) => (
                  <option key={k.v} value={k.v}>
                    {k.label}
                  </option>
                ))}
              </select>
            </Field>
          </>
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
        <Field label="Date" hint={f.date ? undefined : "Not scheduled: it won’t affect daily balances until it has a date."}>
          <div className="flex gap-2">
            <DateInput value={f.date} onChange={(d) => set("date", d)} label="Date" />
            {f.date ? (
              <SmallButton tone="ghost" onClick={() => set("date", null)} title="Not scheduled yet">
                No date
              </SmallButton>
            ) : null}
          </div>
        </Field>
        <Field label="How sure">
          <select value={f.certainty} onChange={(e) => set("certainty", e.target.value as Certainty)} className={fieldCls}>
            <option value="confirmed">Confirmed</option>
            <option value="expected">Expected</option>
            <option value="uncertain">Uncertain</option>
          </select>
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} className={fieldCls} maxLength={2000} />
        </Field>
        <label className="flex items-center gap-2 text-[0.83rem] text-ink sm:col-span-2">
          <input type="checkbox" checked={f.verified} onChange={(e) => set("verified", e.target.checked)} className="h-4 w-4 rounded border-ink/30" />
          Verified (checked against a statement or invoice)
        </label>
      </div>

      {!isNew && draft.status !== "actual" && !whatIf ? (
        <div className="mt-4 rounded-lg border border-ink/10 p-3">
          {actual ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label={`Amount ${verb}`} className="w-36">
                <MoneyInput value={actual.cents} onChange={(c) => setActual({ ...actual, cents: c })} onEnter={markActual} label={`Amount ${verb}`} />
              </Field>
              <Field label="On">
                <DateInput value={actual.date} onChange={(d) => setActual({ ...actual, date: d })} max={data.today} label={`Date ${verb}`} />
              </Field>
              <SmallButton tone="primary" disabled={busy || actual.cents == null || !actual.date} onClick={markActual}>
                Save as {verb}
              </SmallButton>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[0.82rem] text-ink-soft">Did this happen? Record the actual figure; the forecast keeps it as history.</span>
              <SmallButton onClick={() => setActual({ cents: draft.amountCents ?? null, date: draft.date && draft.date <= data.today ? draft.date : data.today })}>Mark {verb}</SmallButton>
            </div>
          )}
        </div>
      ) : null}
      {isNew && whatIf ? (
        <p className="mt-3 text-[0.78rem] text-ink-soft">
          <Tag tone="transfer">What-if</Tag> This is added to “{whatIf.name}”, not saved to your real data.
        </p>
      ) : null}
    </Modal>
  );
}
