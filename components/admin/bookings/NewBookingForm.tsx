"use client";

import { useState } from "react";
import { ActionForm, Checkbox, TextField } from "@/components/admin/forms";
import { Notice, Pill } from "@/components/admin/ui";
import type { ActionState } from "@/lib/admin/action";

export type SessionOption = {
  id: string;
  label: string;
  date: string;
  time: string;
  cohortName: string | null;
  remaining: number;
  hardRoom: number;
  state: string;
  stateLabel: string;
  prices: Record<string, number | null>;
  generalPrice: number | null;
  ages: { childId: string; months: number }[];
  /** Set when the session can be booked as a half day (Yalla Flex): the child's hours and each child's half-day price. */
  half: { time: string; prices: Record<string, number | null> } | null;
};

/** A two-option segmented switch. */
function Segmented<T extends string>({ label, value, options, onChange, size = "md" }: { label: string; value: T; options: { v: T; title: string; detail?: string }[]; onChange: (v: T) => void; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-ink/12 bg-mist/40 p-0.5">
      {options.map((o) => {
        const on = o.v === value;
        return (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.v)}
            className={`rounded-full text-left transition-all duration-200 ${size === "sm" ? "px-3 py-1 text-[0.76rem]" : "px-4 py-1.5 text-[0.82rem]"} ${on ? "bg-ink text-chalk shadow-sm" : "text-ink-soft hover:text-ink"}`}
          >
            <span className="font-medium">{o.title}</span>
            {o.detail ? <span className={on ? "text-chalk/70" : "text-ink-soft/80"}> · {o.detail}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function NewBookingForm({
  action,
  familyId,
  program,
  kids,
  sessions,
  halfDayKey,
  canOverride,
  blocking,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  familyId: string;
  program: { id: string; name: string; unit: string; min: number | null; max: number | null; status: string };
  kids: { id: string; name: string; age: string; cohort: string | null }[];
  sessions: SessionOption[];
  /** The program's half-day extra, when it offers one (Yalla Flex). */
  halfDayKey: string | null;
  canOverride: boolean;
  blocking: string[];
}) {
  const perChild = program.unit === "per_child";
  const [childIds, setChildIds] = useState<string[]>(perChild && kids.length === 1 ? [kids[0].id] : []);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [override, setOverride] = useState(false);
  // Day length: the default for newly picked days, plus the days booked as half days.
  const [defaultLength, setDefaultLength] = useState<"full" | "half">("full");
  const [halfIds, setHalfIds] = useState<string[]>([]);
  const offersHalf = !!halfDayKey && sessions.some((s) => s.half);
  const isHalf = (s: SessionOption) => !!s.half && halfIds.includes(s.id);
  const setLength = (s: SessionOption, len: "full" | "half") => setHalfIds((ids) => (len === "half" && s.half ? [...new Set([...ids, s.id])] : ids.filter((x) => x !== s.id)));
  const pickSession = (s: SessionOption) => {
    const on = sessionIds.includes(s.id);
    setSessionIds(on ? sessionIds.filter((x) => x !== s.id) : [...sessionIds, s.id]);
    setLength(s, !on && defaultLength === "half" ? "half" : "full");
  };
  const setAllLengths = (len: "full" | "half") => {
    setDefaultLength(len);
    setHalfIds(len === "half" ? sessions.filter((s) => s.half && sessionIds.includes(s.id)).map((s) => s.id) : []);
  };
  /** One child's price for a day at its chosen length (the first chosen child stands in when none is given). */
  const priceOf = (s: SessionOption, childId?: string) => {
    const c = childId ?? childIds[0];
    if (isHalf(s)) return c ? (s.half!.prices[c] ?? null) : (Object.values(s.half!.prices)[0] ?? null);
    return c ? (s.prices[c] ?? null) : s.generalPrice;
  };
  const halfCount = sessionIds.filter((id) => halfIds.includes(id)).length;

  const selected = sessions.filter((s) => sessionIds.includes(s.id));
  const needed = perChild ? childIds.length : 1;

  const { total, lines, unpriced } = (() => {
    const lines: { label: string; cents: number | null }[] = [];
    for (const s of selected) {
      const tag = isHalf(s) ? " · Half day" : offersHalf && s.half ? " · Full day" : "";
      if (perChild) for (const c of childIds) lines.push({ label: `${s.date} · ${kids.find((k) => k.id === c)?.name}${tag}`, cents: priceOf(s, c) });
      else lines.push({ label: `${s.date}${tag}`, cents: s.generalPrice });
    }
    return { lines, total: lines.reduce((sum, l) => sum + (l.cents ?? 0), 0), unpriced: lines.some((l) => l.cents == null) };
  })();

  const shortfalls = selected.filter((s) => needed > s.remaining);
  const beyondHard = shortfalls.filter((s) => needed - s.remaining > s.hardRoom);
  const ageProblems = selected.flatMap((s) =>
    s.ages
      .filter((a) => childIds.includes(a.childId) && ((program.min != null && a.months < program.min) || (program.max != null && a.months > program.max)))
      .map((a) => `${kids.find((k) => k.id === a.childId)?.name} will be ${a.months} months old on ${s.date}, outside the ${program.name} age range.`),
  );
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <ActionForm action={action} submit={{ label: "Create booking", pending: "Creating…" }} className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <input type="hidden" name="familyId" value={familyId} />
      {childIds.map((c) => (
        <input key={c} type="hidden" name="childIds" value={c} />
      ))}
      {sessionIds.map((s) => (
        <input key={s} type="hidden" name="sessionIds" value={s} />
      ))}
      {halfDayKey ? <input type="hidden" name="halfDayKey" value={halfDayKey} /> : null}
      {sessionIds
        .filter((id) => halfIds.includes(id))
        .map((s) => (
          <input key={s} type="hidden" name="halfSessionIds" value={s} />
        ))}

      <div className="space-y-5">
        {program.status !== "published" ? (
          <Notice tone="warning" title={`${program.name} is ${program.status}`}>
            Staff can still book it, but families won’t see it online.
          </Notice>
        ) : null}
        <fieldset className="rounded-xl border border-ink/10 bg-[#fffefb] p-5">
          <legend className="px-1 text-[0.95rem] font-semibold text-ink">Children</legend>
          {kids.length === 0 ? <p className="text-[0.85rem] text-ink-soft">No children on file.</p> : null}
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            {kids.map((k) => (
              <label key={k.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${childIds.includes(k.id) ? "border-ink bg-mist/40" : "border-ink/12 hover:border-ink/30"}`}>
                <input type="checkbox" checked={childIds.includes(k.id)} onChange={() => toggle(childIds, setChildIds, k.id)} className="mt-0.5 h-4 w-4 rounded border-ink/30" />
                <span>
                  <span className="block text-[0.88rem] font-medium text-ink">{k.name}</span>
                  <span className="text-[0.76rem] text-ink-soft">
                    {k.age} today{k.cohort ? ` · ${k.cohort}` : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {!perChild ? <p className="mt-3 text-[0.78rem] text-ink-soft">{program.name} is booked {program.unit.replace("_", " ")}; selected children are recorded on the booking.</p> : null}
        </fieldset>

        <fieldset className="rounded-xl border border-ink/10 bg-[#fffefb] p-5">
          <legend className="px-1 text-[0.95rem] font-semibold text-ink">Sessions · {program.name}</legend>
          {offersHalf ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-mist/30 px-3.5 py-3">
              <span>
                <span className="block text-[0.84rem] font-medium text-ink">Day length</span>
                <span className="text-[0.74rem] text-ink-soft">Applies to every day you pick. Fine-tune any day below.</span>
              </span>
              <Segmented
                label="Day length for all days"
                value={defaultLength}
                onChange={setAllLengths}
                options={[
                  { v: "full", title: "Full days" },
                  { v: "half", title: "Half days" },
                ]}
              />
            </div>
          ) : null}
          {sessions.length === 0 ? <p className="text-[0.85rem] text-ink-soft">No upcoming sessions in this range.</p> : null}
          <ul className="mt-1 divide-y divide-ink/6">
            {sessions.map((s) => {
              const disabled = s.state === "not_offered";
              const on = sessionIds.includes(s.id);
              // A picked day shows its own length; any other day previews the length it would get if picked.
              const half = !!s.half && (on ? isHalf(s) : defaultLength === "half");
              const fullPrice = s.half ? (childIds[0] ? s.prices[childIds[0]] : s.generalPrice) : null;
              const halfPrice = s.half ? (childIds[0] ? s.half.prices[childIds[0]] : Object.values(s.half.prices)[0]) : null;
              return (
                <li key={s.id}>
                  <label className={`flex items-center gap-3 py-2.5 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
                    <input type="checkbox" disabled={disabled} checked={on} onChange={() => pickSession(s)} className="h-4 w-4 rounded border-ink/30" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.86rem] text-ink">
                        {s.date} · {half ? s.half!.time : s.time}
                        {half ? <span className="ml-2 rounded-full bg-blue/10 px-2 py-0.5 text-[0.68rem] font-medium text-blue">Half day</span> : null}
                      </span>
                      <span className="text-[0.75rem] text-ink-soft">
                        {s.label}
                        {s.cohortName ? ` · ${s.cohortName}` : ""}
                      </span>
                    </span>
                    {s.state === "full" ? (
                      <Pill tone="critical" icon="x">
                        Fully booked
                      </Pill>
                    ) : s.state === "closed" ? (
                      <Pill tone="muted" icon="minus">
                        {s.stateLabel}
                      </Pill>
                    ) : s.state === "not_offered" ? (
                      <Pill tone="muted" icon="x">
                        Not offered
                      </Pill>
                    ) : s.state === "limited" ? (
                      <Pill tone="warning" icon="alert">
                        {s.remaining} left
                      </Pill>
                    ) : (
                      <Pill tone="neutral" icon="dot">
                        {s.remaining} left
                      </Pill>
                    )}
                  </label>
                  {on && s.half && offersHalf ? (
                    <div className="-mt-0.5 pb-3 pl-7">
                      <Segmented
                        size="sm"
                        label={`Day length on ${s.date}`}
                        value={half ? "half" : "full"}
                        onChange={(len) => setLength(s, len)}
                        options={[
                          { v: "full", title: "Full day", detail: `${s.time}${fullPrice != null ? ` · ${money(fullPrice)}` : ""}` },
                          { v: "half", title: "Half day", detail: `${s.half.time}${halfPrice != null ? ` · ${money(halfPrice)}` : ""}` },
                        ]}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </fieldset>
      </div>

      <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <section className="rounded-xl border border-ink/10 bg-[#fffefb] p-5" aria-live="polite">
          <h2 className="flex items-baseline justify-between gap-3 text-[0.95rem] font-semibold text-ink">
            Summary
            {offersHalf && sessionIds.length ? (
              <span className="text-[0.74rem] font-normal text-ink-soft">
                {sessionIds.length - halfCount} full · {halfCount} half
              </span>
            ) : null}
          </h2>
          {lines.length === 0 ? (
            <p className="mt-2 text-[0.85rem] text-ink-soft">Choose {perChild ? "children and " : ""}sessions to see pricing.</p>
          ) : (
            <ul className="mt-3 space-y-1.5 text-[0.84rem]">
              {lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="text-ink">{l.label}</span>
                  <span className="tabular-nums">{l.cents == null ? <span className="text-[#8a2333]">No price</span> : money(l.cents)}</span>
                </li>
              ))}
              <li className="mt-2 flex justify-between border-t border-ink/10 pt-2 font-semibold">
                <span>Total before discounts</span>
                <span className="tabular-nums">{money(total)}</span>
              </li>
            </ul>
          )}
          <p className="mt-2 text-[0.74rem] text-ink-soft">Sibling discounts and tax follow Settings → Policies and appear on the invoice.</p>
        </section>

        {shortfalls.length ? (
          <Notice tone="critical" title="Not enough spots">
            <ul className="list-disc pl-4">
              {shortfalls.map((s) => (
                <li key={s.id}>
                  {s.remaining === 0 ? `${s.date} is fully booked` : `Only ${s.remaining} ${s.remaining === 1 ? "spot remains" : "spots remain"} on ${s.date}`}, and this booking needs {needed}.
                </li>
              ))}
            </ul>
            {beyondHard.length ? <p className="mt-1">This would exceed the hard capacity on {beyondHard.map((s) => s.date).join(", ")}. No override can go past it.</p> : null}
          </Notice>
        ) : null}
        {ageProblems.length ? (
          <Notice tone="warning" title="Age range">
            <ul className="list-disc pl-4">
              {ageProblems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        {unpriced ? <Notice tone="warning">Some items have no price set. Set pricing on the program, or confirm without an invoice.</Notice> : null}

        {shortfalls.length && canOverride ? (
          <div className="rounded-xl border border-[#8a5212]/30 bg-[#f8eedd]/60 p-4">
            <label className="flex items-start gap-2.5 text-[0.85rem] text-ink">
              <input type="checkbox" name="override" checked={override} onChange={(e) => setOverride(e.target.checked)} className="mt-0.5 h-4 w-4" />
              <span>
                Authorize a capacity override
                <span className="block text-[0.75rem] text-ink-soft">Recorded with your name and reason. Never exceeds the session’s hard capacity.</span>
              </span>
            </label>
            {override ? (
              <div className="mt-3">
                <TextField name="overrideReason" label="Reason for override" required />
              </div>
            ) : null}
          </div>
        ) : null}

        {blocking.length ? (
          <div className="rounded-xl border border-[#8a2333]/25 bg-[#f6e3e5]/60 p-4">
            <p className="text-[0.85rem] font-medium text-[#8a2333]">Required before booking: {blocking.join(", ")}</p>
            <div className="mt-2">
              <Checkbox name="ackPaperwork" label="Book anyway — I’ll make sure the paperwork is completed" hint="Online families can’t book until these are done. Your acknowledgement is recorded." />
            </div>
          </div>
        ) : null}

        <fieldset className="rounded-xl border border-ink/10 bg-[#fffefb] p-5">
          <legend className="px-1 text-[0.95rem] font-semibold text-ink">After creating</legend>
          <div className="space-y-2 text-[0.85rem]">
            {[
              { v: "invoice", l: "Confirm now and invoice the family (pay later)" },
              { v: "noinvoice", l: "Confirm now without an invoice" },
              { v: "link", l: "Hold the spots and email a payment link (held up to 23 hours; confirms when paid)" },
            ].map((o, i) => (
              <label key={o.v} className="flex items-start gap-2.5">
                <input type="radio" name="mode" value={o.v} defaultChecked={i === 0} className="mt-0.5" />
                {o.l}
              </label>
            ))}
          </div>
          <div className="mt-3">
            <Checkbox name="notify" label="Email the family a confirmation" hint="In test mode it’s captured in Messages, not sent." defaultChecked />
          </div>
        </fieldset>
      </div>
    </ActionForm>
  );
}
