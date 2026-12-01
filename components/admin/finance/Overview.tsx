"use client";
import { useMemo, useState } from "react";
import { addDays, daysBetween, fmtDay, lastOfMonth, monthKey } from "@/lib/finance/dates";
import { flows, forecast, lineStatus, monthlyNeed, monthTotals } from "@/lib/finance/engine";
import { BalanceChart } from "./BalanceChart";
import { amountClass, DateInput, EntityDot, money, SmallButton, Tag, useFin, useLookups } from "./kit";

function Kpi({ label, value, sub, tone, onClick }: { label: string; value: string; sub?: React.ReactNode; tone?: "bad" | "warn" | "good"; onClick?: () => void }) {
  const Tagname = onClick ? "button" : "div";
  return (
    <Tagname type={onClick ? "button" : undefined} onClick={onClick} className={`rounded-xl border border-ink/10 bg-[#fffefb] p-4 text-left ${onClick ? "transition-colors hover:border-blue/50 hover:bg-white" : ""}`}>
      <p className="text-[0.72rem] font-medium tracking-[0.04em] text-ink-soft uppercase">{label}</p>
      <p className={`mt-1.5 font-serif text-[1.6rem] leading-none tabular-nums ${tone === "bad" ? "text-[#8a2333]" : tone === "warn" ? "text-[#8a5212]" : tone === "good" ? "text-[#2c6447]" : "text-ink"}`}>{value}</p>
      {sub ? <div className="mt-1.5 text-[0.76rem] text-ink-soft">{sub}</div> : null}
    </Tagname>
  );
}

export function Overview() {
  const { fc, baseFc, data, whatIf, go, openItem, scope, history, horizon } = useFin();
  const L = useLookups();
  const t = data.today;
  const [pickDate, setPickDate] = useState<string | null>(addDays(t, 30));
  const m = fc.metrics;
  const day0 = fc.days[0];
  const flow = (a: string, b: string) => flows(fc.days, a, b);
  const fToday = flow(t, t);
  const fTomorrow = flow(addDays(t, 1), addDays(t, 1));
  const fWeek = flow(t, addDays(t, 6));
  const fMonth = flow(t, lastOfMonth(t));
  const picked = pickDate ? fc.days.find((d) => d.date === pickDate) : null;
  const reserve = fc.perAccount.reduce((s, p) => s + p.ledger.account.reserveCents, 0);
  const inScope = (entityId: string) => scope.kind === "all" || (scope.kind === "entity" && scope.entityId === entityId);

  const upcoming = useMemo(
    () =>
      fc.days
        .filter((d) => d.date <= addDays(t, 45))
        .flatMap((d) => d.entries.filter((e) => e.cents < 0 && !e.transfer && e.status === "planned").map((e) => ({ ...e, date: d.date })))
        .slice(0, 8),
    [fc.days, t],
  );
  // The next payment that's large compared with what's coming up (at least a quarter of the biggest, and $1,000+).
  const biggest = Math.max(0, ...upcoming.map((e) => -e.cents));
  const nextBig = upcoming.find((e) => -e.cents >= Math.max(100000, biggest / 4)) ?? upcoming[0];

  const monthEnds = useMemo(() => {
    const out: { month: string; closing: number; low: number }[] = [];
    let cur: string | null = null;
    for (const d of fc.days) {
      const mk = monthKey(d.date);
      if (mk !== cur) {
        out.push({ month: mk, closing: d.closing, low: d.closing });
        cur = mk;
      }
      const row = out[out.length - 1];
      row.closing = d.closing;
      row.low = Math.min(row.low, d.closing);
    }
    return out;
  }, [fc.days]);
  const scopeKey = scope.kind === "entity" ? scope.entityId : "all";
  const prevSnap = [...history.monthEnds].reverse().find((s) => s.scope === scopeKey && s.takenOn < t);

  const unscheduled = useMemo(() => {
    const rows = data.lines
      .filter((l) => inScope(l.entityId) && monthKey(l.month) >= monthKey(t) && l.month <= horizon)
      .map((l) => ({ l, st: lineStatus(l, fc.items) }))
      .filter((r) => r.st.unscheduledCents + r.st.undatedItemsCents > 0);
    const sum = (dir: "in" | "out") => rows.filter((r) => r.l.direction === dir).reduce((s, r) => s + Math.max(0, r.st.unscheduledCents), 0);
    const possible = data.lines
      .filter((l) => l.optional && inScope(l.entityId) && monthKey(l.month) >= monthKey(t) && l.month <= horizon)
      .reduce((s, l) => s + lineStatus(l, fc.items).possibleCents, 0);
    return { rows, in: sum("in"), out: sum("out"), possible };
  }, [data.lines, fc.items, scope, t, horizon]);

  const late = fc.excluded.filter((e) => e.reason === "late_deposit");
  const overdue = day0?.entries.filter((e) => e.overdue) ?? [];
  const noBalance = fc.perAccount.filter((p) => !p.ledger.hasBalance);
  const stale = fc.perAccount.filter((p) => p.ledger.hasBalance && p.ledger.account.anchor && daysBetween(p.ledger.account.anchor.localDate, t) > 3);
  const hiddenOverdraft = fc.perAccount.filter((p) => p.metrics.firstNegative && !m.firstNegative);
  // Overdrafts count per account: combined cash can hide one account going below zero.
  const acctNeg = fc.perAccount.filter((p) => p.metrics.firstNegative).sort((a, b) => a.metrics.firstNegative!.localeCompare(b.metrics.firstNegative!));
  const firstNeg = m.firstNegative ?? acctNeg[0]?.metrics.firstNegative ?? null;
  const negDates = new Set([...m.negativeDates, ...fc.perAccount.flatMap((p) => p.metrics.negativeDates)]);
  const openEntry = (id: string) => {
    const it = fc.items.find((i) => i.id === id);
    if (it) openItem(it);
  };

  if (!data.accounts.length) return <p className="text-ink-soft">Add an account in Accounts &amp; balances to start.</p>;

  return (
    <div className="space-y-5">
      {/* Alerts */}
      <div className="space-y-2">
        {noBalance.length ? (
          <Alert tone="warn" action={<SmallButton onClick={() => go("accounts")}>Enter balances</SmallButton>}>
            No balance entered yet for {noBalance.map((p) => p.ledger.account.name).join(", ")}. The forecast starts these at $0 until you enter today’s balance.
          </Alert>
        ) : null}
        {stale.length ? (
          <Alert tone="info" action={<SmallButton onClick={() => go("accounts")}>Update</SmallButton>}>
            Last balance for {stale.map((p) => `${p.ledger.account.name} (${fmtDay(p.ledger.account.anchor!.localDate, "day")})`).join(", ")} is more than 3 days old.
          </Alert>
        ) : null}
        {m.firstNegative ? (
          <Alert tone="bad">
            Cash runs out on <strong>{fmtDay(m.firstNegative)}</strong> ({m.daysUntilNegative === 0 ? "today" : `in ${m.daysUntilNegative} day${m.daysUntilNegative === 1 ? "" : "s"}`}). Lowest point {money(m.lowest.cents)} on {fmtDay(m.lowest.date, "day")}. To never go below zero you’d need{" "}
            <strong>{money(m.fundingNeededCents)}</strong> by then.
            {unscheduled.in > 0 ? (
              <>
                {" "}
                This doesn’t count <strong>{money(unscheduled.in, true)}</strong> of expected income that has no date yet; give those deposits dates in Budget to see the real picture.
              </>
            ) : null}
          </Alert>
        ) : null}
        {hiddenOverdraft.length ? (
          <Alert tone="bad">
            Combined cash stays positive, but {hiddenOverdraft.map((p) => `${p.ledger.account.name} goes below zero on ${fmtDay(p.metrics.firstNegative!, "day")}`).join("; ")}. Money doesn’t move between accounts on its own: plan a transfer.
          </Alert>
        ) : null}
        {late.length ? (
          <Alert tone="warn" action={<SmallButton onClick={() => openEntry(late[0].item.id)}>Review</SmallButton>}>
            {late.length} expected deposit{late.length === 1 ? "" : "s"} ({money(late.reduce((s, e) => s + e.item.amountCents, 0), true)}) {late.length === 1 ? "is" : "are"} late and not counted as cash: {late.slice(0, 3).map((e) => `${e.item.description} (${fmtDay(e.item.date!, "day")})`).join(", ")}
            {late.length > 3 ? "…" : ""}. Move {late.length === 1 ? "it" : "them"} to a new date or mark received.
          </Alert>
        ) : null}
        {overdue.length ? (
          <Alert tone="warn">
            {overdue.length} past-due payment{overdue.length === 1 ? "" : "s"} counted as owed today: {overdue.slice(0, 3).map((e) => e.description).join(", ")}.
          </Alert>
        ) : null}
        {m.intradayRiskDates.length ? (
          <Alert tone="info" action={<SmallButton onClick={() => go("calendar", { date: m.intradayRiskDates[0] })}>Show</SmallButton>}>
            On {m.intradayRiskDates.length} day{m.intradayRiskDates.length === 1 ? "" : "s"} the balance ends positive but could dip below zero during the day if payments clear before deposits (first: {fmtDay(m.intradayRiskDates[0], "day")}).
          </Alert>
        ) : null}
        {unscheduled.in + unscheduled.out > 0 ? (
          <Alert tone="info" action={<SmallButton onClick={() => go("budget")}>Schedule</SmallButton>}>
            Not yet on a date (so not in daily balances): {money(unscheduled.in, true)} of income and {money(unscheduled.out, true)} of expenses across {unscheduled.rows.length} budget line{unscheduled.rows.length === 1 ? "" : "s"}.
            {unscheduled.possible ? ` Possible costs (${money(unscheduled.possible, true)}) aren’t counted anywhere until you date them.` : ""}
          </Alert>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Available cash now"
          value={money(day0?.opening ?? 0, true)}
          tone={(day0?.opening ?? 0) < 0 ? "bad" : undefined}
          sub={whatIf ? "Saved balances" : `${fc.perAccount.filter((p) => p.ledger.hasBalance).length} of ${fc.perAccount.length} accounts with a balance`}
          onClick={() => go("accounts")}
        />
        <Kpi label="Lowest balance" value={money(m.lowest.cents, true)} tone={m.lowest.cents < 0 ? "bad" : m.lowest.cents < reserve ? "warn" : undefined} sub={`${fmtDay(m.lowest.date)}`} onClick={() => go("calendar", { date: m.lowest.date })} />
        <Kpi
          label={scope.kind === "all" ? "Funding needed (pooled)" : "Funding needed"}
          value={money(m.fundingNeededCents, true)}
          tone={m.fundingNeededCents ? "bad" : "good"}
          sub={
            scope.kind === "all" && fc.perAccount.length > 1 ? (
              <>
                All accounts as one pot. Separately: {fc.perAccount.map((p) => `${L.entity(p.ledger.account.entityId)?.name ?? p.ledger.account.name} ${money(p.metrics.fundingNeededCents, true)}`).join(" · ")}
              </>
            ) : reserve ? (
              <>To keep your reserve: {money(m.fundingToReserveCents, true)}</>
            ) : (
              "The deepest shortfall, to never go below zero"
            )
          }
        />
        <Kpi
          label={firstNeg ? "Days until negative" : "Overdraft days"}
          value={firstNeg ? String(Math.max(0, Math.round((Date.parse(firstNeg) - Date.parse(t)) / 86400000))) : "0"}
          tone={firstNeg ? "bad" : "good"}
          sub={
            firstNeg
              ? `${m.firstNegative ? "Combined cash" : acctNeg[0].ledger.account.name} goes below zero ${fmtDay(firstNeg, "day")}; ${negDates.size} day${negDates.size === 1 ? "" : "s"} with an account below zero`
              : `No account below zero through ${fmtDay(horizon, "day")}`
          }
          onClick={firstNeg ? () => go("calendar", { date: firstNeg }) : undefined}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ["Today", fToday],
            ["Tomorrow", fTomorrow],
            ["Next 7 days", fWeek],
            [`Rest of ${fmtDay(t, "month").split(" ")[0]}`, fMonth],
          ] as const
        ).map(([label, f]) => (
          <div key={label} className="rounded-xl border border-ink/10 bg-[#fffefb] p-4">
            <p className="text-[0.72rem] font-medium tracking-[0.04em] text-ink-soft uppercase">{label}</p>
            <p className="mt-1.5 flex items-baseline justify-between text-[0.9rem] tabular-nums">
              <span className="text-ink-soft">In</span>
              <span className="font-medium text-[#2c6447]">+{money(f.inflow, true)}</span>
            </p>
            <p className="flex items-baseline justify-between text-[0.9rem] tabular-nums">
              <span className="text-ink-soft">Out</span>
              <span className="font-medium text-[#8a2333]">−{money(f.outflow, true)}</span>
            </p>
          </div>
        ))}
      </div>

      {scope.kind === "all" ? <GapPlan /> : null}

      <section className="rounded-xl border border-ink/10 bg-[#fffefb] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[0.95rem] font-semibold text-ink">Daily balance{whatIf ? " — what-if vs saved" : ""}</h2>
          <div className="flex items-center gap-2 text-[0.82rem]">
            <span className="text-ink-soft">Balance on</span>
            <DateInput value={pickDate} onChange={setPickDate} min={t} max={horizon} label="Projected balance on" className="!w-40 !py-1" />
            {picked ? <strong className={`tabular-nums ${picked.closing < 0 ? "text-[#8a2333]" : "text-ink"}`}>{money(picked.closing)}</strong> : null}
          </div>
        </div>
        <BalanceChart days={fc.days} compare={whatIf?.changes.length ? baseFc.days : null} reserveCents={reserve} onPick={(d) => go("calendar", { date: d })} />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-ink/10 bg-[#fffefb]">
          <h2 className="border-b border-ink/8 px-5 py-3.5 text-[0.95rem] font-semibold text-ink">Next payments</h2>
          {upcoming.length ? (
            <ul className="divide-y divide-ink/6">
              {upcoming.map((e) => (
                <li key={`${e.itemId}:${e.date}`}>
                  <button type="button" onClick={() => openEntry(e.itemId)} className={`flex w-full items-center gap-3 px-5 py-2.5 text-left text-[0.85rem] hover:bg-mist/30 ${e === nextBig ? "bg-[#f8eedd]/50" : ""}`}>
                    <span className="w-20 shrink-0 text-ink-soft sm:w-24">{fmtDay(e.date)}</span>
                    <EntityDot color={L.entity(e.entityId)?.color} />
                    <span className="min-w-0 flex-1 truncate">
                      {e.description} {e === nextBig ? <Tag tone="warn">Next major</Tag> : null} {e.certainty === "uncertain" ? <Tag tone="warn">Uncertain</Tag> : null}
                    </span>
                    <span className={`tabular-nums ${amountClass(e.cents)}`}>{money(e.cents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-[0.85rem] text-ink-soft">No scheduled payments in the next 45 days.</p>
          )}
        </section>

        <section className="min-w-0 rounded-xl border border-ink/10 bg-[#fffefb]">
          <h2 className="border-b border-ink/8 px-5 py-3.5 text-[0.95rem] font-semibold text-ink">Month-end balances</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-[0.84rem] tabular-nums">
              <thead>
                <tr className="text-[0.7rem] tracking-[0.04em] text-ink-soft uppercase">
                  <th className="px-5 py-2 text-left font-medium">Month</th>
                  <th className="px-3 py-2 text-right font-medium">Lowest</th>
                  <th className="px-3 py-2 text-right font-medium">Month end</th>
                  {prevSnap ? <th className="px-5 py-2 text-right font-medium">Since {fmtDay(prevSnap.takenOn, "day")}</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/6">
                {monthEnds.map((r) => {
                  const before = prevSnap?.monthEnds[r.month];
                  return (
                    <tr key={r.month} className="cursor-pointer hover:bg-mist/30" onClick={() => go("calendar", { date: `${r.month}-01` })}>
                      <td className="px-5 py-2">{fmtDay(`${r.month}-01`, "month")}</td>
                      <td className={`px-3 py-2 text-right ${r.low < 0 ? "text-[#8a2333]" : "text-ink-soft"}`}>{money(r.low, true)}</td>
                      <td className={`px-3 py-2 text-right font-medium ${r.closing < 0 ? "text-[#8a2333]" : ""}`}>{money(r.closing, true)}</td>
                      {prevSnap ? <td className={`px-5 py-2 text-right ${before == null ? "text-ink-soft" : r.closing - before < 0 ? "text-[#8a2333]" : r.closing - before > 0 ? "text-[#2c6447]" : "text-ink-soft"}`}>{before == null ? "—" : money(r.closing - before, true)}</td> : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {fc.perAccount.length > 1 ? (
        <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
          <h2 className="border-b border-ink/8 px-5 py-3.5 text-[0.95rem] font-semibold text-ink">By account</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-[0.84rem] tabular-nums">
              <thead>
                <tr className="text-[0.7rem] tracking-[0.04em] text-ink-soft uppercase">
                  <th className="px-5 py-2 text-left font-medium">Account</th>
                  <th className="px-3 py-2 text-right font-medium">Now</th>
                  <th className="px-3 py-2 text-right font-medium">Lowest</th>
                  <th className="px-3 py-2 text-left font-medium">First below zero</th>
                  <th className="px-5 py-2 text-right font-medium">Funding needed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/6">
                {fc.perAccount.map((p) => (
                  <tr key={p.ledger.account.id}>
                    <td className="px-5 py-2">
                      <span className="flex items-center gap-2">
                        <EntityDot color={L.entity(p.ledger.account.entityId)?.color} />
                        {p.ledger.account.name}
                        {!p.ledger.hasBalance ? <Tag tone="warn">No balance</Tag> : null}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">{money(p.metrics.openingCents, true)}</td>
                    <td className={`px-3 py-2 text-right ${p.metrics.lowest.cents < 0 ? "text-[#8a2333]" : ""}`}>
                      {money(p.metrics.lowest.cents, true)} <span className="text-ink-soft">· {fmtDay(p.metrics.lowest.date, "day")}</span>
                    </td>
                    <td className={`px-3 py-2 ${p.metrics.firstNegative ? "text-[#8a2333]" : "text-ink-soft"}`}>{p.metrics.firstNegative ? fmtDay(p.metrics.firstNegative) : "—"}</td>
                    <td className="px-5 py-2 text-right">{p.metrics.fundingNeededCents ? money(p.metrics.fundingNeededCents, true) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Alert({ tone, children, action }: { tone: "bad" | "warn" | "info"; children: React.ReactNode; action?: React.ReactNode }) {
  const cls = tone === "bad" ? "bg-[#f6e3e5] text-[#8a2333] ring-[#8a2333]/20" : tone === "warn" ? "bg-[#f8eedd] text-[#8a5212] ring-[#8a5212]/20" : "bg-[#e9e9fb] text-[#3d40b8] ring-[#3d40b8]/15";
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`flex flex-wrap items-center gap-3 rounded-lg px-4 py-2.5 text-[0.84rem] ring-1 ring-inset ${cls}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

/** The pooled plan: what it takes to close the gap, and each month's in, out and net, pooled and by entity. */
function GapPlan() {
  const { data, fc, horizon } = useFin();
  const t = data.today;
  const plan = useMemo(() => {
    const pooled = { name: "All (pooled)", color: "", need: monthlyNeed(fc.days, t), months: monthTotals(fc.days), funding: fc.metrics.fundingNeededCents };
    const ents = data.entities.map((e) => {
      const f = forecast(data, { kind: "entity", entityId: e.id }, { to: horizon });
      return { name: e.name, color: e.color, need: monthlyNeed(f.days, t), months: monthTotals(f.days), funding: f.metrics.fundingNeededCents };
    });
    // Skip leading months with nothing in or out (e.g. the last day of a month).
    const keys = [...pooled.months.keys()];
    const first = keys.findIndex((k) => pooled.months.get(k)!.inflow || pooled.months.get(k)!.outflow);
    return { pooled, ents, monthKeys: first > 0 ? keys.slice(first) : keys };
  }, [data, fc, horizon, t]);
  const { pooled, ents, monthKeys } = plan;
  const net = (r?: { inflow: number; outflow: number }) => (r ? r.inflow - r.outflow : 0);
  const cls = (c: number) => (c < 0 ? "text-[#8a2333]" : c > 0 ? "text-[#2c6447]" : "text-ink-soft");
  return (
    <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
      <div className="border-b border-ink/8 px-5 py-3.5">
        <h2 className="text-[0.95rem] font-semibold text-ink">Closing the gap</h2>
        <p className="text-[0.75rem] text-ink-soft">Everything pooled into one plan, and each entity on its own. “Extra each month” is the smallest fixed amount, added at the start of every month from now through {fmtDay(horizon, "day")}, that keeps the balance from ever going below zero.</p>
      </div>
      <div className="grid gap-px bg-ink/6 sm:grid-cols-4">
        {[pooled, ...ents].map((x, k) => (
          <div key={x.name} className={`bg-[#fffefb] px-5 py-3 ${k === 0 ? "sm:bg-[#f6e3e5]/30" : ""}`}>
            <p className="flex items-center gap-1.5 text-[0.72rem] font-medium tracking-[0.04em] text-ink-soft uppercase">
              {x.color ? <EntityDot color={x.color} /> : null}
              {x.name}
            </p>
            <p className={`mt-1 font-serif leading-none tabular-nums ${k === 0 ? "text-[1.7rem]" : "text-[1.3rem]"} ${x.need.perMonthCents ? "text-[#8a2333]" : "text-[#2c6447]"}`}>
              {x.need.perMonthCents ? `${money(x.need.perMonthCents, true)}/mo` : "On track"}
            </p>
            <p className="mt-1 text-[0.74rem] text-ink-soft">
              {x.need.perMonthCents ? `extra each month · ${money(x.need.totalCents, true)} over ${x.need.months} months` : "no extra needed"}
              <br />
              Deepest shortfall: {money(x.funding, true)}
            </p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-[0.8rem] tabular-nums">
          <thead>
            <tr className="border-t border-b border-ink/8 text-[0.68rem] tracking-[0.04em] text-ink-soft uppercase">
              <th className="px-5 py-2 text-left font-medium">Month</th>
              <th className="px-3 py-2 text-right font-medium">In (pooled)</th>
              <th className="px-3 py-2 text-right font-medium">Out (pooled)</th>
              <th className="px-3 py-2 text-right font-medium">Net (pooled)</th>
              <th className="px-3 py-2 text-right font-medium">Pooled balance at month end</th>
              {ents.map((e) => (
                <th key={e.name} className="px-3 py-2 text-right font-medium">
                  <span className="inline-flex items-center gap-1">
                    <EntityDot color={e.color} /> {e.name} net
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/6">
            {monthKeys.map((mk) => {
              const r = pooled.months.get(mk)!;
              return (
                <tr key={mk}>
                  <td className="px-5 py-1.5">{fmtDay(`${mk}-01`, "month")}</td>
                  <td className="px-3 py-1.5 text-right text-[#2c6447]">{money(r.inflow, true)}</td>
                  <td className="px-3 py-1.5 text-right text-[#8a2333]">{money(r.outflow, true)}</td>
                  <td className={`px-3 py-1.5 text-right font-medium ${cls(net(r))}`}>{money(net(r), true)}</td>
                  <td className={`px-3 py-1.5 text-right ${r.closing < 0 ? "text-[#8a2333]" : ""}`}>{money(r.closing, true)}</td>
                  {ents.map((e) => (
                    <td key={e.name} className={`px-3 py-1.5 text-right ${cls(net(e.months.get(mk)))}`}>
                      {money(net(e.months.get(mk)), true)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t-2 border-ink/15 font-medium">
            <tr>
              <td className="px-5 py-1.5">Total</td>
              <td className="px-3 py-1.5 text-right text-[#2c6447]">{money([...pooled.months.values()].reduce((a, r) => a + r.inflow, 0), true)}</td>
              <td className="px-3 py-1.5 text-right text-[#8a2333]">{money([...pooled.months.values()].reduce((a, r) => a + r.outflow, 0), true)}</td>
              <td className={`px-3 py-1.5 text-right ${cls([...pooled.months.values()].reduce((a, r) => a + net(r), 0))}`}>{money([...pooled.months.values()].reduce((a, r) => a + net(r), 0), true)}</td>
              <td />
              {ents.map((e) => {
                const tot = [...e.months.values()].reduce((a, r) => a + net(r), 0);
                return (
                  <td key={e.name} className={`px-3 py-1.5 text-right ${cls(tot)}`}>
                    {money(tot, true)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="border-t border-ink/8 px-5 py-2 text-[0.74rem] text-ink-soft">
        Starts from the balances you’ve entered ({data.accounts.filter((a) => !a.anchor).length ? `${data.accounts.filter((a) => !a.anchor).map((a) => a.name).join(", ")} not entered yet, so counted as $0` : "all entered"}). Undated and possible costs aren’t included.
      </p>
    </section>
  );
}
