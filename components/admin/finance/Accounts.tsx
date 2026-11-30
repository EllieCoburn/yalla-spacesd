"use client";
import { useState } from "react";
import { fmtDay } from "@/lib/finance/dates";
import type { FinAccount } from "@/lib/finance/types";
import { EntityDot, Field, fieldCls, Modal, money, MoneyInput, SmallButton, Tag, useFin, useLookups } from "./kit";

const KINDS = [
  ["checking", "Checking"],
  ["savings", "Savings"],
  ["credit_card", "Credit card"],
  ["cash", "Cash"],
  ["other", "Other"],
] as const;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" });
const localInput = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function Accounts({ staffName }: { staffName: string }) {
  const { data, history, scope, whatIf, openItem, fc } = useFin();
  const L = useLookups();
  const [editAcct, setEditAcct] = useState<Partial<FinAccount> | null>(null);
  const [entity, setEntity] = useState<{ id: string; name: string; color: string } | null>(null);
  const entities = data.entities.filter((e) => scope.kind === "all" || (scope.kind === "entity" && scope.entityId === e.id));
  const transfers = fc.items.filter((i) => i.direction === "transfer" && i.status !== "cancelled" && (!i.date || i.date >= data.today) && (scope.kind === "all" || (scope.kind === "entity" && [L.account(i.accountId)?.entityId, L.account(i.toAccountId)?.entityId].includes(scope.entityId)))).slice(0, 12);

  return (
    <div className="space-y-6">
      {whatIf ? <p className="rounded-lg bg-[#e9e9fb] px-4 py-2.5 text-[0.84rem] text-[#3d40b8]">Balances and accounts can’t be changed during a what-if. Exit it to update them.</p> : null}
      {entities.map((e) => (
        <section key={e.id} className="rounded-xl border border-ink/10 bg-[#fffefb]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/8 px-5 py-3.5">
            <h2 className="flex items-center gap-2 text-[0.95rem] font-semibold text-ink">
              <EntityDot color={e.color} className="!h-2.5 !w-2.5" /> {e.name}
            </h2>
            <span className="flex gap-1.5">
              <SmallButton tone="ghost" disabled={!!whatIf} onClick={() => setEntity({ id: e.id, name: e.name, color: e.color })}>
                Rename / colour
              </SmallButton>
              <SmallButton disabled={!!whatIf} onClick={() => setEditAcct({ entityId: e.id, kind: "checking", reserveCents: 0 })}>
                + Account
              </SmallButton>
            </span>
          </div>
          <div className="divide-y divide-ink/6">
            {data.accounts
              .filter((a) => a.entityId === e.id)
              .map((a) => (
                <AccountRow key={a.id} a={a} onEdit={() => setEditAcct(a)} history={history.balances.filter((b) => b.accountId === a.id)} staffName={staffName} />
              ))}
            {!data.accounts.some((a) => a.entityId === e.id) ? <p className="px-5 py-4 text-[0.84rem] text-ink-soft">No accounts yet.</p> : null}
          </div>
        </section>
      ))}

      <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/8 px-5 py-3.5">
          <div>
            <h2 className="text-[0.95rem] font-semibold text-ink">Transfers &amp; owner contributions</h2>
            <p className="text-[0.75rem] text-ink-soft">Moving money between accounts or entities changes each account’s cash, but isn’t income or spending.</p>
          </div>
          <span className="flex gap-1.5">
            <SmallButton onClick={() => openItem({ direction: "transfer", transferKind: "account_transfer", date: data.today })}>+ Transfer</SmallButton>
            <SmallButton onClick={() => openItem({ direction: "transfer", transferKind: "owner_contribution", date: data.today, description: "Owner contribution", accountId: data.accounts.find((a) => data.entities.find((x) => x.id === a.entityId)?.key === "personal")?.id })}>+ Owner contribution</SmallButton>
          </span>
        </div>
        {transfers.length ? (
          <ul className="divide-y divide-ink/6">
            {transfers.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => openItem(t)} className="flex w-full flex-wrap items-center gap-3 px-5 py-2.5 text-left text-[0.84rem] hover:bg-mist/30">
                  <span className="w-24 text-ink-soft">{t.date ? fmtDay(t.date, "day") : "No date"}</span>
                  <span className="flex-1">
                    {t.description} <span className="text-ink-soft">· {L.account(t.accountId)?.name} → {L.account(t.toAccountId)?.name}</span> {t.transferKind === "owner_contribution" ? <Tag tone="transfer">Owner contribution</Tag> : t.transferKind === "intercompany" ? <Tag tone="transfer">Between entities</Tag> : null}
                  </span>
                  <span className="text-[#3d40b8] tabular-nums">{money(t.amountCents)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-[0.84rem] text-ink-soft">No upcoming transfers.</p>
        )}
      </section>

      {editAcct ? <AccountEditor draft={editAcct} onClose={() => setEditAcct(null)} /> : null}
      {entity ? <EntityEditor draft={entity} onClose={() => setEntity(null)} /> : null}
    </div>
  );
}

function AccountRow({ a, onEdit, history, staffName }: { a: FinAccount; onEdit: () => void; history: { id: string; balanceCents: number; asOf: string; note: string | null; createdBy: string }[]; staffName: string }) {
  const { edit, busy, whatIf } = useFin();
  const [form, setForm] = useState<{ cents: number | null; at: string; note: string } | null>(null);
  const [showHist, setShowHist] = useState(false);
  const save = async () => {
    if (!form || form.cents == null) return;
    const ok = await edit({ op: "balance.set", accountId: a.id, balanceCents: form.cents, asOf: new Date(form.at).toISOString(), note: form.note.trim() || null });
    if (ok) setForm(null);
  };
  return (
    <div className="px-5 py-3.5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">
            {a.name} <span className="text-[0.78rem] font-normal text-ink-soft">· {KINDS.find((k) => k[0] === a.kind)?.[1] ?? a.kind}{a.institution ? ` · ${a.institution}` : ""}</span>
          </p>
          <p className="text-[0.78rem] text-ink-soft">
            {a.anchor ? (
              <>
                Reconciled {when(a.anchor.asOf)}
                {history[0]?.createdBy ? ` by ${history[0].createdBy}` : ""}
                {a.anchor.note ? ` · “${a.anchor.note}”` : ""}
              </>
            ) : (
              <span className="text-[#8a5212]">No balance entered yet</span>
            )}
            {a.reserveCents ? ` · Reserve ${money(a.reserveCents, true)}` : ""}
          </p>
        </div>
        <div className="text-right">
          <p className={`font-serif text-[1.4rem] leading-none tabular-nums ${(a.anchor?.balanceCents ?? 0) < 0 ? "text-[#8a2333]" : "text-ink"}`}>{a.anchor ? money(a.anchor.balanceCents) : "—"}</p>
          <div className="mt-2 flex justify-end gap-1.5">
            <SmallButton tone="ghost" onClick={onEdit} disabled={!!whatIf}>
              Edit
            </SmallButton>
            {history.length ? (
              <SmallButton tone="ghost" onClick={() => setShowHist(!showHist)}>
                History
              </SmallButton>
            ) : null}
            <SmallButton tone="primary" disabled={!!whatIf} onClick={() => setForm({ cents: a.anchor?.balanceCents ?? null, at: localInput(), note: "" })}>
              Update balance
            </SmallButton>
          </div>
        </div>
      </div>
      {form ? (
        <div className="mt-3 grid gap-2 rounded-lg bg-ink/4 p-3 sm:grid-cols-[10rem_13rem_1fr_auto] sm:items-end">
          <Field label="Balance (from the bank)">
            <MoneyInput value={form.cents} onChange={(c) => setForm({ ...form, cents: c })} allowNegative onEnter={save} autoFocus label="Balance" />
          </Field>
          <Field label="As of">
            <input type="datetime-local" value={form.at} max={localInput()} onChange={(e) => setForm({ ...form, at: e.target.value })} className={fieldCls} />
          </Field>
          <Field label="Note (optional)">
            <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={fieldCls} maxLength={300} placeholder="e.g. after payroll cleared" />
          </Field>
          <span className="flex gap-1.5">
            <SmallButton tone="ghost" onClick={() => setForm(null)}>
              Cancel
            </SmallButton>
            <SmallButton tone="primary" disabled={busy || form.cents == null} onClick={save}>
              Save
            </SmallButton>
          </span>
          <p className="text-[0.74rem] text-ink-soft sm:col-span-4">
            The forecast starts from this balance. Anything already marked received or paid before this moment is treated as included in it, so it’s never counted twice. Saved as entered by {staffName}.
          </p>
        </div>
      ) : null}
      {showHist ? (
        <ul className="mt-3 space-y-1 text-[0.78rem]">
          {history.map((h) => (
            <li key={h.id} className="flex justify-between gap-3 border-b border-ink/5 pb-1 tabular-nums">
              <span className="text-ink-soft">
                {when(h.asOf)} · {h.createdBy}
                {h.note ? ` · ${h.note}` : ""}
              </span>
              <span>{money(h.balanceCents)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function AccountEditor({ draft, onClose }: { draft: Partial<FinAccount>; onClose: () => void }) {
  const { data, edit, busy } = useFin();
  const [f, setF] = useState({ name: draft.name ?? "", entityId: draft.entityId ?? data.entities[0]?.id ?? "", kind: draft.kind ?? "checking", institution: draft.institution ?? "", reserveCents: draft.reserveCents ?? 0 });
  const save = async () => {
    if (!f.name.trim()) return;
    if (await edit({ op: "account.save", id: draft.id, entityId: f.entityId, name: f.name.trim(), kind: f.kind, institution: f.institution.trim() || null, reserveCents: f.reserveCents })) onClose();
  };
  return (
    <Modal
      title={draft.id ? `Edit ${draft.name}` : "New account"}
      onClose={onClose}
      footer={
        <>
          {draft.id ? (
            <SmallButton
              tone="danger"
              disabled={busy}
              onClick={async () => {
                if (await edit({ op: "account.archive", id: draft.id })) onClose();
              }}
            >
              Archive
            </SmallButton>
          ) : null}
          <span className="flex-1" />
          <SmallButton tone="ghost" onClick={onClose}>
            Cancel
          </SmallButton>
          <SmallButton tone="primary" disabled={busy || !f.name.trim()} onClick={save}>
            Save
          </SmallButton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2">
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={fieldCls} maxLength={80} />
        </Field>
        <Field label="Belongs to">
          <select value={f.entityId} onChange={(e) => setF({ ...f, entityId: e.target.value })} className={fieldCls}>
            {data.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Kind">
          <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className={fieldCls}>
            {KINDS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Bank (optional)">
          <input value={f.institution} onChange={(e) => setF({ ...f, institution: e.target.value })} className={fieldCls} maxLength={80} />
        </Field>
        <Field label="Cash reserve" hint="A balance you want to stay above. Funding needed shows what it takes to keep it.">
          <MoneyInput value={f.reserveCents} onChange={(c) => setF({ ...f, reserveCents: c ?? 0 })} label="Cash reserve" />
        </Field>
      </div>
    </Modal>
  );
}

function EntityEditor({ draft, onClose }: { draft: { id: string; name: string; color: string }; onClose: () => void }) {
  const { edit, busy } = useFin();
  const [f, setF] = useState(draft);
  return (
    <Modal
      title="Rename / colour"
      onClose={onClose}
      footer={
        <>
          <SmallButton tone="ghost" onClick={onClose}>
            Cancel
          </SmallButton>
          <SmallButton
            tone="primary"
            disabled={busy || !f.name.trim()}
            onClick={async () => {
              if (await edit({ op: "entity.save", id: f.id, name: f.name.trim(), color: f.color })) onClose();
            }}
          >
            Save
          </SmallButton>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem]">
        <Field label="Name">
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={fieldCls} maxLength={80} />
        </Field>
        <Field label="Colour">
          <input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} className="h-10 w-full cursor-pointer rounded-lg border border-ink/15 bg-white p-1" />
        </Field>
      </div>
    </Modal>
  );
}
