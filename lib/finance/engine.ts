/**
 * The cash flow forecast. Pure functions over plain data (no database), so the server and the browser compute
 * exactly the same thing and every edit recalculates instantly.
 *
 * Per account, from its latest entered balance (the anchor):
 *   closing(day) = opening(day) + money in − money out, and closing(day) = opening(next day).
 *
 * What counts, and when:
 * - Actual items recorded before the anchor's moment are already in the balance: never counted again. Actual items
 *   recorded after it count on their actual date (or the anchor date, if earlier).
 * - Planned items count on their date. A planned payment that is past due (before the anchor date, or before today)
 *   still counts (on the anchor date or its own date): it hasn't been paid. A planned deposit that's late is NOT
 *   counted until it's marked received or moved: money that may not come isn't treated as cash.
 * - Items without a date are unscheduled: shown, never in daily balances. A budget line's total is only ever
 *   represented by its dated items, so a total and its split deposits can't both count.
 * - Transfers move money between two accounts; they are never income or spending in a combined view.
 * - Cancelled items never count.
 * Money is integer cents throughout.
 */
import { addDays, addMonths, daysBetween, eachDay, firstOfMonth, lastOfMonth, monthKey, weekday } from "./dates";
import { allocateProportionally } from "./money";
import type { FinAccount, FinData, FinItem, FinSeries, ScenarioChange } from "./types";

/* ───────── Recurring occurrences ───────── */

const dayIn = (month: string, day: number) => {
  const last = Number(lastOfMonth(month).slice(8, 10));
  return `${month.slice(0, 7)}-${String(Math.min(day, last)).padStart(2, "0")}`;
};

/** The dates a series falls on between `from` and `to` (inclusive). */
export function occurrences(s: Pick<FinSeries, "frequency" | "intervalN" | "daysOfMonth" | "startDate" | "endDate">, from: string, to: string): string[] {
  const start = s.startDate;
  const end = s.endDate && s.endDate < to ? s.endDate : to;
  if (end < start || end < from) return [];
  const out: string[] = [];
  const n = Math.max(1, s.intervalN || 1);
  const push = (d: string) => {
    if (d >= start && d >= from && d <= end) out.push(d);
  };
  const stepDays = s.frequency === "daily" ? n : s.frequency === "every_n_days" ? n : s.frequency === "weekly" ? 7 * n : s.frequency === "biweekly" ? 14 : 0;
  if (stepDays) {
    // Jump close to `from` without walking every step.
    let d = start;
    if (from > start) d = addDays(start, Math.floor(daysBetween(start, from) / stepDays) * stepDays);
    for (; d <= end; d = addDays(d, stepDays)) push(d);
    return out;
  }
  if (s.frequency === "semimonthly") {
    const days = (s.daysOfMonth?.length ? s.daysOfMonth : [1, 15]).slice().sort((a, b) => a - b);
    for (let m = firstOfMonth(start > from ? start : from); m <= end; m = addMonths(m, 1, 1)) for (const d of days) push(dayIn(m, d));
    return out;
  }
  const months = s.frequency === "quarterly" ? 3 * n : s.frequency === "annually" ? 12 * n : n;
  const day = s.daysOfMonth?.[0] ?? Number(start.slice(8, 10));
  for (let i = 0; ; i++) {
    const m = addMonths(firstOfMonth(start), i * months, 1);
    if (m > end) break;
    push(dayIn(m, day));
  }
  return out;
}

/**
 * Every item between `from` and `to`, with recurring occurrences worked out. An occurrence that has been edited
 * (moved, re-amounted, skipped or marked actual) is stored as an item with the series id and its original date; it
 * replaces the worked-out one, so nothing is counted twice.
 */
export function expandItems(data: Pick<FinData, "items" | "series">, from: string, to: string): FinItem[] {
  const overridden = new Set(data.items.filter((i) => i.seriesId && i.occurrenceDate).map((i) => `${i.seriesId}|${i.occurrenceDate}`));
  const out = [...data.items];
  for (const s of data.series) {
    for (const d of occurrences(s, from, to)) {
      if (overridden.has(`${s.id}|${d}`)) continue;
      out.push({
        id: `s:${s.id}:${d}`,
        entityId: s.entityId,
        accountId: s.accountId,
        toAccountId: s.toAccountId,
        direction: s.direction,
        amountCents: s.amountCents,
        date: d,
        status: "planned",
        actualCents: null,
        actualDate: null,
        actualRecordedAt: null,
        description: s.name,
        categoryId: s.categoryId,
        budgetLineId: null,
        seriesId: s.id,
        occurrenceDate: d,
        budgetCents: s.amountCents,
        certainty: s.certainty,
        transferKind: s.transferKind,
        source: s.source,
        verified: s.verified,
        notes: null,
        virtual: true,
      });
    }
  }
  return out;
}

/* ───────── Per-account daily ledger ───────── */

export type Entry = {
  itemId: string;
  virtual: boolean;
  description: string;
  /** Signed: + money in to this account, − money out. */
  cents: number;
  direction: "in" | "out";
  transfer: boolean;
  /** For a transfer: the other account. */
  counterAccountId: string | null;
  status: "planned" | "actual";
  certainty: FinItem["certainty"];
  /** A past-due planned payment counted on the anchor date. */
  overdue?: boolean;
  /** Received or paid before the account's balance was entered: already inside that balance, shown for the record only. */
  inBalance?: boolean;
  categoryId: string | null;
  entityId: string;
};

export type Day = {
  date: string;
  opening: number;
  inflow: number;
  outflow: number;
  closing: number;
  /** The worst the balance could get during the day if every payment cleared before any deposit. */
  intradayLow: number;
  entries: Entry[];
};

export type Excluded = { item: FinItem; accountId: string; reason: "late_deposit" | "unscheduled" | "before_balance" };

export type AccountLedger = {
  account: FinAccount;
  /** First date with a known balance (the anchor date, or the forecast start if no balance was entered). */
  start: string;
  hasBalance: boolean;
  days: Day[];
  excluded: Excluded[];
};

type Movement = { account: string; cents: number; counter: string | null; transfer: boolean };

function movements(i: FinItem): Movement[] {
  const cents = i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents;
  if (i.direction === "in") return [{ account: i.accountId, cents, counter: null, transfer: false }];
  if (i.direction === "out") return [{ account: i.accountId, cents: -cents, counter: null, transfer: false }];
  const out: Movement[] = [{ account: i.accountId, cents: -cents, counter: i.toAccountId, transfer: true }];
  if (i.toAccountId) out.push({ account: i.toAccountId, cents, counter: i.accountId, transfer: true });
  return out;
}

/**
 * Build each account's ledger from its anchor (or `today`) through `to`. Items should already include recurring
 * occurrences (see expandItems).
 */
export function ledgers(data: Pick<FinData, "accounts" | "today">, items: FinItem[], to: string): Map<string, AccountLedger> {
  const out = new Map<string, AccountLedger>();
  const today = data.today;
  for (const a of data.accounts) {
    const start = a.anchor?.localDate ?? today;
    out.set(a.id, { account: a, start, hasBalance: !!a.anchor, days: [], excluded: [] });
  }
  const byDay = new Map<string, Map<string, Entry[]>>(); // account -> date -> entries
  for (const i of items) {
    if (i.status === "cancelled") continue;
    for (const m of movements(i)) {
      const led = out.get(m.account);
      if (!led) continue;
      const anchor = led.account.anchor;
      let date: string | null;
      let overdue = false;
      if (i.status === "actual") {
        const recorded = i.actualRecordedAt ? Date.parse(i.actualRecordedAt) : 0;
        if (anchor && recorded <= Date.parse(anchor.asOf)) {
          led.excluded.push({ item: i, accountId: m.account, reason: "before_balance" });
          continue;
        }
        const d = i.actualDate ?? i.date ?? led.start;
        date = d < led.start ? led.start : d;
      } else {
        if (!i.date) {
          led.excluded.push({ item: i, accountId: m.account, reason: "unscheduled" });
          continue;
        }
        date = i.date;
        const lateCutoff = led.start > today ? led.start : today;
        if (m.cents > 0 && date < lateCutoff) {
          // A deposit that should have arrived but isn't marked received: not counted.
          led.excluded.push({ item: i, accountId: m.account, reason: "late_deposit" });
          continue;
        }
        if (date < led.start) {
          // A payment still due from before the balance was entered: counted on the anchor date.
          date = led.start;
          overdue = true;
        } else if (m.cents < 0 && date < today) overdue = true;
      }
      if (date > to) continue;
      const accDays = byDay.get(m.account) ?? new Map<string, Entry[]>();
      byDay.set(m.account, accDays);
      const list = accDays.get(date) ?? [];
      list.push({
        itemId: i.id,
        virtual: !!i.virtual,
        description: i.description,
        cents: m.cents,
        direction: m.cents >= 0 ? "in" : "out",
        transfer: m.transfer,
        counterAccountId: m.counter,
        status: i.status === "actual" ? "actual" : "planned",
        certainty: i.certainty,
        overdue,
        categoryId: i.categoryId,
        entityId: i.entityId,
      });
      accDays.set(date, list);
    }
  }
  for (const led of out.values()) {
    let bal = led.account.anchor?.balanceCents ?? 0;
    const accDays = byDay.get(led.account.id);
    for (const date of eachDay(led.start, to)) {
      const entries = (accDays?.get(date) ?? []).sort((x, y) => y.cents - x.cents);
      const inflow = entries.filter((e) => e.cents > 0).reduce((s, e) => s + e.cents, 0);
      const outflow = -entries.filter((e) => e.cents < 0).reduce((s, e) => s + e.cents, 0);
      const opening = bal;
      bal = opening + inflow - outflow;
      led.days.push({ date, opening, inflow, outflow, closing: bal, intradayLow: Math.min(opening, opening - outflow), entries });
    }
  }
  return out;
}

/* ───────── Rolling up and measuring ───────── */

/** Combine accounts' days. Transfers between accounts in the group net out and aren't counted as in/out. */
export function combine(ledgersIn: AccountLedger[], from: string, to: string): Day[] {
  const ids = new Set(ledgersIn.map((l) => l.account.id));
  const byDate = ledgersIn.map((l) => new Map(l.days.map((d) => [d.date, d])));
  const days: Day[] = [];
  for (const date of eachDay(from, to)) {
    let opening = 0;
    let closing = 0;
    let inflow = 0;
    let outflow = 0;
    let intradayLow = 0;
    const entries: Entry[] = [];
    for (const [k, l] of ledgersIn.entries()) {
      const d = byDate[k].get(date);
      if (!d) {
        // Before an account's first known balance: carry its starting balance.
        const first = l.days[0];
        const bal = first && first.date > date ? first.opening : (l.days[l.days.length - 1]?.closing ?? 0);
        opening += bal;
        closing += bal;
        intradayLow += bal;
        continue;
      }
      opening += d.opening;
      closing += d.closing;
      intradayLow += d.intradayLow;
      for (const e of d.entries) {
        const internal = e.transfer && e.counterAccountId && ids.has(e.counterAccountId);
        if (!internal) {
          if (e.cents > 0) inflow += e.cents;
          else outflow -= e.cents;
        }
        entries.push(e);
      }
    }
    days.push({ date, opening, inflow, outflow, closing, intradayLow, entries });
  }
  return days;
}

export type Metrics = {
  from: string;
  to: string;
  openingCents: number;
  endingCents: number;
  lowest: { cents: number; date: string };
  firstNegative: string | null;
  daysUntilNegative: number | null;
  negativeDays: number;
  negativeDates: string[];
  /** Days that end at or above zero but could dip below zero during the day if payments clear first. */
  intradayRiskDates: string[];
  largestOutflow: { cents: number; date: string } | null;
  /** The money needed now to never go below zero: the deepest cumulative shortfall (not a sum of daily negatives). */
  fundingNeededCents: number;
  /** The money needed to stay at or above the reserve. */
  fundingToReserveCents: number;
  inflowCents: number;
  outflowCents: number;
};

export function measure(days: Day[], from: string, to: string, reserveCents = 0): Metrics {
  const win = days.filter((d) => d.date >= from && d.date <= to);
  const first = win[0];
  let lowest = { cents: first?.closing ?? 0, date: first?.date ?? from };
  let largest: Metrics["largestOutflow"] = null;
  const negativeDates: string[] = [];
  const intraday: string[] = [];
  let inflow = 0;
  let outflow = 0;
  for (const d of win) {
    if (d.closing < lowest.cents) lowest = { cents: d.closing, date: d.date };
    if (d.closing < 0) negativeDates.push(d.date);
    else if (d.intradayLow < 0) intraday.push(d.date);
    if (d.outflow > 0 && (!largest || d.outflow > largest.cents)) largest = { cents: d.outflow, date: d.date };
    inflow += d.inflow;
    outflow += d.outflow;
  }
  const firstNegative = negativeDates[0] ?? null;
  return {
    from,
    to,
    openingCents: first?.opening ?? 0,
    endingCents: win[win.length - 1]?.closing ?? 0,
    lowest,
    firstNegative,
    daysUntilNegative: firstNegative ? daysBetween(from, firstNegative) : null,
    negativeDays: negativeDates.length,
    negativeDates,
    intradayRiskDates: intraday,
    largestOutflow: largest,
    fundingNeededCents: Math.max(0, -lowest.cents),
    fundingToReserveCents: Math.max(0, reserveCents - lowest.cents),
    inflowCents: inflow,
    outflowCents: outflow,
  };
}

/* ───────── The whole forecast ───────── */

export type Scope = { kind: "all" } | { kind: "entity"; entityId: string } | { kind: "account"; accountId: string };

export type Forecast = {
  from: string;
  to: string;
  items: FinItem[];
  accounts: Map<string, AccountLedger>;
  /** Days for the scope (combined). */
  days: Day[];
  metrics: Metrics;
  /** Each account in scope with its own measures: an overdraft in one account is never hidden by another's cash. */
  perAccount: { ledger: AccountLedger; metrics: Metrics }[];
  /** Sum of each account's own funding need (cash isn't assumed to move between accounts or entities). */
  fundingNeededByAccountCents: number;
  excluded: Excluded[];
};

export function accountsIn(data: Pick<FinData, "accounts">, scope: Scope) {
  return data.accounts.filter((a) => (scope.kind === "all" ? true : scope.kind === "entity" ? a.entityId === scope.entityId : a.id === scope.accountId));
}

export function forecast(data: FinData, scope: Scope, opts: { from?: string; to: string }): Forecast {
  const from = opts.from ?? data.today;
  const starts = data.accounts.map((a) => a.anchor?.localDate ?? data.today);
  const earliest = [from, ...starts].sort()[0];
  const items = capLoanRepayments(data, expandItems(data, earliest, opts.to));
  const all = ledgers(data, items, opts.to);
  const scoped = accountsIn(data, scope).map((a) => all.get(a.id)!).filter(Boolean);
  const days = combine(scoped, from, opts.to);
  const reserve = scoped.reduce((s, l) => s + l.account.reserveCents, 0);
  const perAccount = scoped.map((l) => ({ ledger: l, metrics: measure(combine([l], from, opts.to), from, opts.to, l.account.reserveCents) }));
  return {
    from,
    to: opts.to,
    items,
    accounts: all,
    days,
    metrics: measure(days, from, opts.to, reserve),
    perAccount,
    fundingNeededByAccountCents: perAccount.reduce((s, p) => s + p.metrics.fundingNeededCents, 0),
    excluded: scoped.flatMap((l) => l.excluded),
  };
}

/** Money in and out (excluding transfers inside the scope) between two dates, from combined days. */
export function flows(days: Day[], from: string, to: string) {
  const win = days.filter((d) => d.date >= from && d.date <= to);
  return { inflow: win.reduce((s, d) => s + d.inflow, 0), outflow: win.reduce((s, d) => s + d.outflow, 0) };
}

/* ───────── Budget lines: scheduled vs unscheduled ───────── */

/** How much of a budget line is scheduled (its items), received/paid, and still unscheduled. */
export function lineStatus(line: FinData["lines"][number], items: FinItem[]) {
  const mine = items.filter((i) => i.budgetLineId === line.id && i.status !== "cancelled");
  const scheduled = mine.filter((i) => i.date || i.status === "actual").reduce((s, i) => s + (i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents), 0);
  const undated = mine.filter((i) => !i.date && i.status !== "actual").reduce((s, i) => s + i.amountCents, 0);
  const actual = mine.filter((i) => i.status === "actual").reduce((s, i) => s + (i.actualCents ?? i.amountCents), 0);
  // A possible cost counts only once it's given a date: nothing of it is "owed but unscheduled".
  if (line.optional) return { items: mine, scheduledCents: scheduled, undatedItemsCents: 0, actualCents: actual, unscheduledCents: 0, overAllocated: false, possibleCents: Math.max(0, line.forecastCents - scheduled) };
  return { items: mine, scheduledCents: scheduled, undatedItemsCents: undated, actualCents: actual, unscheduledCents: line.forecastCents - scheduled, overAllocated: scheduled > line.forecastCents, possibleCents: 0 };
}

/* ───────── Budget vs forecast vs actual, by month ───────── */

export type MonthRow = { key: string; label: string; entityId: string; direction: "in" | "out"; categoryId: string | null; budget: number; forecast: number; actual: number; source: "line" | "series" | "item"; /** Undated part of a possible cost (not counted anywhere). */ possible?: number };

/**
 * Budgeted, forecasted and actual amounts per month. A budget line counts its own budget and forecast once (its
 * split items don't add to it); recurring series count each occurrence; one-off items count themselves. Actuals
 * come from items marked actual, by their actual date. Transfers aren't income or spending.
 */
export function monthlyRows(data: FinData, months: string[]): Map<string, MonthRow[]> {
  const out = new Map<string, MonthRow[]>(months.map((m) => [m, []]));
  const first = `${months[0]}-01`;
  const last = lastOfMonth(`${months[months.length - 1]}-01`);
  const anchors = data.loans.map((l) => l.balanceAsOf).filter((d): d is string => !!d && d < first);
  const items = capLoanRepayments(data, expandItems(data, [first, ...anchors].sort()[0], last));
  for (const l of data.lines) {
    const m = monthKey(l.month);
    if (!out.has(m)) continue;
    const st = lineStatus(l, items);
    // A possible cost isn't budgeted or forecast until part of it is dated.
    out.get(m)!.push({
      key: `line:${l.id}`,
      label: l.name,
      entityId: l.entityId,
      direction: l.direction,
      categoryId: l.categoryId,
      budget: l.optional ? st.scheduledCents : l.budgetCents,
      // Possible costs, and loan repayments (which stop at payoff), count only what's actually scheduled.
      forecast: l.optional || l.loanId ? st.scheduledCents : Math.max(l.forecastCents, st.scheduledCents),
      actual: st.actualCents,
      source: "line",
      possible: l.optional ? st.possibleCents : 0,
    });
  }
  for (const i of items) {
    if (i.budgetLineId || i.direction === "transfer" || i.status === "cancelled") continue;
    const when = i.status === "actual" ? (i.actualDate ?? i.date) : i.date;
    if (!when) continue;
    const m = monthKey(when);
    if (!out.has(m)) continue;
    out.get(m)!.push({
      key: `item:${i.id}`,
      label: i.description,
      entityId: i.entityId,
      direction: i.direction as "in" | "out",
      categoryId: i.categoryId,
      budget: i.budgetCents ?? (i.seriesId ? (data.series.find((s) => s.id === i.seriesId)?.amountCents ?? 0) : 0),
      forecast: i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents,
      actual: i.status === "actual" ? (i.actualCents ?? i.amountCents) : 0,
      source: i.seriesId ? "series" : "item",
    });
  }
  return out;
}

/* ───────── Scenarios ───────── */

/** Apply what-if changes to a copy of the data. The original is never modified. */
export function applyScenario(data: FinData, changes: ScenarioChange[]): FinData {
  const items = data.items.map((i) => ({ ...i }));
  const series = data.series.map((s) => ({ ...s }));
  // Recurring occurrences the changes name get materialized so they can be edited.
  const virtualFor = (id: string) => {
    if (!id.startsWith("s:")) return null;
    const [, sid, date] = id.split(":");
    const s = series.find((x) => x.id === sid);
    if (!s || items.some((i) => i.seriesId === sid && i.occurrenceDate === date)) return items.find((i) => i.seriesId === sid && i.occurrenceDate === date) ?? null;
    const v = expandItems({ items: [], series: [s] }, date, date)[0];
    if (!v) return null;
    const real: FinItem = { ...v, id: `scn:${id}`, virtual: false };
    items.push(real);
    return real;
  };
  const find = (id: string) => items.find((i) => i.id === id) ?? virtualFor(id);
  let n = 0;
  for (const c of changes) {
    if (c.type === "item") {
      const i = find(c.id);
      if (!i) continue;
      if (c.amountCents != null) i.amountCents = c.amountCents;
      if (c.date) i.date = c.date;
      if (c.status) i.status = c.status;
    } else if (c.type === "shift") {
      const i = find(c.id);
      if (i?.date) i.date = addDays(i.date, c.days);
    } else if (c.type === "remove") {
      const i = find(c.id);
      if (i) i.status = "cancelled";
    } else if (c.type === "add") {
      items.push({
        id: `scn:add:${n++}`,
        entityId: c.item.entityId,
        accountId: c.item.accountId,
        toAccountId: c.item.toAccountId ?? null,
        direction: c.item.direction,
        amountCents: c.item.amountCents,
        date: c.item.date,
        status: "planned",
        actualCents: null,
        actualDate: null,
        actualRecordedAt: null,
        description: c.item.description,
        categoryId: null,
        budgetLineId: null,
        seriesId: null,
        occurrenceDate: null,
        budgetCents: null,
        certainty: c.item.certainty ?? "expected",
        transferKind: c.item.transferKind ?? null,
        source: "scenario",
        verified: false,
        notes: null,
      });
    } else if (c.type === "series") {
      const s = series.find((x) => x.id === c.id);
      if (!s) continue;
      if (c.fromDate <= s.startDate) s.amountCents = c.amountCents;
      else {
        const tail = { ...s, id: `${s.id}~${n++}`, startDate: c.fromDate, amountCents: c.amountCents };
        s.endDate = addDays(c.fromDate, -1);
        series.push(tail);
        // Edited occurrences on or after the split keep belonging to the original series id; re-point them.
        for (const i of items) if (i.seriesId === s.id && i.occurrenceDate && i.occurrenceDate >= c.fromDate) i.seriesId = tail.id;
      }
    } else if (c.type === "add_series") {
      series.push({ ...c.series, id: `scn:series:${n++}`, toAccountId: c.series.toAccountId ?? null, certainty: "expected", transferKind: null, loanId: null, categoryId: null, source: "scenario", verified: false, notes: null });
    } else if (c.type === "adjust") {
      // Spread a change across the entity's planned items in that month, in proportion to their size.
      const month = c.month.slice(0, 7);
      const expanded = expandItems({ items, series }, `${month}-01`, lastOfMonth(`${month}-01`));
      const targets = expanded.filter((i) => i.entityId === c.entityId && i.direction === c.direction && i.status === "planned" && i.date && monthKey(i.date) === month);
      if (!targets.length) continue;
      const parts = allocateProportionally(c.deltaCents, targets.map((t) => t.amountCents));
      targets.forEach((t, k) => {
        const real = t.virtual ? virtualFor(t.id) : items.find((i) => i.id === t.id);
        if (real) real.amountCents = Math.max(0, real.amountCents + parts[k]);
      });
    }
  }
  return { ...data, items, series };
}

/* ───────── Loans: balance left, payoff, minimum-payment periods ───────── */

export type LoanPeriod = { start: string; end: string; neededCents: number; scheduledCents: number; shortCents: number; current: boolean };
export type LoanProgress = {
  /** Balance owed at the last balance you entered, and when. */
  anchorCents: number | null;
  anchorDate: string | null;
  /** Repaid since then, up to today (withholdings happen with each payout, so dated repayments count once their day comes). */
  paidSinceAnchorCents: number;
  outstandingNowCents: number | null;
  totalCents: number | null;
  /** Share of the total repaid so far (0–1). */
  paidShare: number | null;
  /** Balance at the end of the forecast, if every scheduled repayment happens. */
  outstandingAtEndCents: number | null;
  payoffDate: string | null;
  /** Scheduled repayments beyond what's owed (they'd stop once it's paid off). */
  overScheduledCents: number;
  scheduledAheadCents: number;
  periods: LoanPeriod[];
  repayments: { date: string; cents: number; description: string; done: boolean }[];
};

/** How a loan is being repaid, from its last entered balance and the repayments linked to it. */
export function loanProgress(loan: FinData["loans"][number], data: Pick<FinData, "lines" | "series" | "today">, items: FinItem[], to: string): LoanProgress {
  const lineIds = new Set(data.lines.filter((l) => l.loanId === loan.id).map((l) => l.id));
  const seriesIds = new Set(data.series.filter((s) => s.loanId === loan.id).map((s) => s.id));
  const repayments = items
    .filter((i) => i.status !== "cancelled" && i.direction === "out" && ((i.budgetLineId && lineIds.has(i.budgetLineId)) || (i.seriesId && seriesIds.has(i.seriesId))))
    .map((i) => ({ date: (i.status === "actual" ? (i.actualDate ?? i.date) : i.date) ?? "", cents: i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents, description: i.description }))
    .filter((r) => r.date && r.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
  const asOf = loan.balanceAsOf ?? null;
  const anchor = loan.balanceCents ?? null;
  const after = repayments.filter((r) => !asOf || r.date > asOf);
  const paid = after.filter((r) => r.date <= data.today).reduce((s, r) => s + r.cents, 0);
  const ahead = after.filter((r) => r.date > data.today).reduce((s, r) => s + r.cents, 0);
  let payoffDate: string | null = null;
  if (anchor != null) {
    let left = anchor;
    for (const r of after) {
      left -= r.cents;
      if (left <= 0) {
        payoffDate = r.date;
        break;
      }
    }
  }
  const outstandingNow = anchor == null ? null : Math.max(0, anchor - paid);
  const total = loan.totalCents ?? null;
  const periods: LoanPeriod[] = [];
  if (loan.minPaymentCents && loan.minPeriodDays && loan.repaymentStart) {
    let start = loan.repaymentStart;
    for (let k = 0; k < 40; k++) {
      const end = addDays(start, loan.minPeriodDays);
      if (end > to && start > to) break;
      if (end >= (asOf ?? data.today)) {
        const isCurrent = !!asOf && start <= asOf && asOf < end;
        const needed = isCurrent && loan.periodRemainingCents != null ? loan.periodRemainingCents : loan.minPaymentCents;
        const from = isCurrent && asOf ? asOf : start;
        const scheduled = after.filter((r) => r.date > from && r.date <= end).reduce((s, r) => s + r.cents, 0);
        periods.push({ start, end, neededCents: needed, scheduledCents: scheduled, shortCents: Math.max(0, needed - scheduled), current: isCurrent });
      }
      start = end;
    }
  }
  return {
    anchorCents: anchor,
    anchorDate: asOf,
    paidSinceAnchorCents: paid,
    outstandingNowCents: outstandingNow,
    totalCents: total,
    paidShare: total && outstandingNow != null ? Math.min(1, Math.max(0, (total - outstandingNow) / total)) : null,
    outstandingAtEndCents: anchor == null ? null : Math.max(0, anchor - paid - ahead),
    payoffDate,
    overScheduledCents: anchor == null ? 0 : Math.max(0, paid + ahead - anchor),
    scheduledAheadCents: ahead,
    periods,
    repayments: after.map((r) => ({ ...r, done: r.date <= data.today })),
  };
}

/* ───────── What it takes to close the gap ───────── */

/**
 * The smallest fixed extra amount, arriving at the start of each month from `from` on (the first one on `from`),
 * that keeps every day's closing balance at or above zero. Early shortfalls count against fewer months, so a deficit
 * that's deep early costs more per month than the same deficit late.
 */
export function monthlyNeed(days: Day[], from: string): { perMonthCents: number; months: number; totalCents: number } {
  let need = 0;
  let k = 0;
  let cur = "";
  for (const d of days) {
    if (d.date < from) continue;
    const m = monthKey(d.date);
    if (m !== cur) {
      cur = m;
      k++;
    }
    if (d.closing < 0) need = Math.max(need, Math.ceil(-d.closing / k));
  }
  return { perMonthCents: need, months: k, totalCents: need * k };
}

/** Money in, out and net per month (transfers inside the scope net out), with each month's closing balance. */
export function monthTotals(days: Day[]) {
  const out = new Map<string, { inflow: number; outflow: number; closing: number; low: number }>();
  for (const d of days) {
    const m = monthKey(d.date);
    const r = out.get(m) ?? { inflow: 0, outflow: 0, closing: d.closing, low: d.closing };
    r.inflow += d.inflow;
    r.outflow += d.outflow;
    r.closing = d.closing;
    r.low = Math.min(r.low, d.closing);
    out.set(m, r);
  }
  return out;
}

/* ───────── Loans stop being repaid once they're paid off ───────── */

/**
 * Scheduled repayments linked to a loan stop at payoff: counted from the loan's last entered balance, the repayment
 * that clears it is cut to what's left and later ones are dropped (marked `capped`), as is anything scheduled after
 * the loan's final repayment date. Recorded (actual) repayments are
 * never changed. Returns a new array; the input isn't modified.
 */
export function capLoanRepayments(data: Pick<FinData, "loans" | "lines" | "series">, items: FinItem[]): FinItem[] {
  const out = items.slice();
  for (const loan of data.loans) {
    if (loan.balanceCents == null || !loan.balanceAsOf) continue;
    const lineIds = new Set(data.lines.filter((l) => l.loanId === loan.id).map((l) => l.id));
    const seriesIds = new Set(data.series.filter((s) => s.loanId === loan.id).map((s) => s.id));
    if (!lineIds.size && !seriesIds.size) continue;
    const idx = out
      .map((i, k) => ({ i, k }))
      .filter(({ i }) => i.direction === "out" && i.status !== "cancelled" && ((i.budgetLineId && lineIds.has(i.budgetLineId)) || (i.seriesId && seriesIds.has(i.seriesId))))
      .map(({ i, k }) => ({ i, k, date: (i.status === "actual" ? (i.actualDate ?? i.date) : i.date) ?? "" }))
      .filter((x) => x.date && x.date > loan.balanceAsOf!)
      .sort((a, b) => a.date.localeCompare(b.date) || a.k - b.k);
    let left = loan.balanceCents;
    for (const { i, k } of idx) {
      const cents = i.status === "actual" ? (i.actualCents ?? i.amountCents) : i.amountCents;
      if (i.status === "actual") {
        left -= cents;
        continue;
      }
      // Nothing is owed after the balance is cleared or after the loan's final repayment date.
      const pastFinal = !!loan.payoffDate && (i.date ?? "") > loan.payoffDate;
      if (left <= 0 || pastFinal) out[k] = { ...i, status: "cancelled", capped: true };
      else if (cents > left) {
        out[k] = { ...i, amountCents: left, capped: true };
        left = 0;
      } else left -= cents;
    }
  }
  return out;
}
