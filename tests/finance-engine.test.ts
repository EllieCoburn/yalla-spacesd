/** The cash flow engine: pure calculations, no database. Money in integer cents. */
import { describe, expect, it } from "vitest";
import { applyScenario, forecast, lineStatus, monthlyRows, occurrences } from "@/lib/finance/engine";
import { allocateProportionally, fmtMoney, parseMoney } from "@/lib/finance/money";
import type { FinAccount, FinData, FinItem, FinSeries } from "@/lib/finance/types";

const TODAY = "2026-12-01";
const acct = (id: string, entityId: string, balance: number | null, asOf = "2026-12-01T16:00:00.000Z", reserve = 0): FinAccount => ({
  id,
  entityId,
  name: id,
  kind: "checking",
  institution: null,
  reserveCents: reserve,
  sortOrder: 0,
  anchor: balance == null ? null : { balanceCents: balance, asOf, localDate: asOf.slice(0, 10), note: null },
});
let n = 0;
const item = (p: Partial<FinItem> & Pick<FinItem, "accountId" | "direction" | "amountCents">): FinItem => ({
  id: `i${++n}`,
  entityId: "yalla",
  toAccountId: null,
  date: null,
  status: "planned",
  actualCents: null,
  actualDate: null,
  actualRecordedAt: null,
  description: `Item ${n}`,
  categoryId: null,
  budgetLineId: null,
  seriesId: null,
  occurrenceDate: null,
  budgetCents: null,
  certainty: "expected",
  transferKind: null,
  source: "manual",
  verified: false,
  notes: null,
  ...p,
});
const series = (p: Partial<FinSeries> & Pick<FinSeries, "accountId" | "amountCents" | "frequency" | "startDate">): FinSeries => ({
  id: `s${++n}`,
  entityId: "yalla",
  toAccountId: null,
  categoryId: null,
  name: "Recurring",
  direction: "out",
  intervalN: 1,
  daysOfMonth: null,
  endDate: null,
  certainty: "expected",
  transferKind: null,
  loanId: null,
  source: "manual",
  verified: false,
  notes: null,
  ...p,
});
const data = (p: Partial<FinData>): FinData => ({ today: TODAY, entities: [], accounts: [], categories: [], lines: [], series: [], items: [], loans: [], scenarios: [], ...p });
const day = (f: ReturnType<typeof forecast>, d: string) => f.days.find((x) => x.date === d)!;

describe("Money", () => {
  it("parses text exactly, without floating point", () => {
    expect(parseMoney("$1,234.56")).toBe(123456);
    expect(parseMoney("0.1")).toBe(10);
    expect(parseMoney("(250.00)")).toBe(-25000);
    expect(parseMoney("-45.5")).toBe(-4550);
    expect(parseMoney("1.005")).toBe(101);
    expect(parseMoney("abc")).toBeNull();
    expect(fmtMoney(-170000, { whole: true })).toBe("−$1,700");
    expect(allocateProportionally(1000, [1, 1, 1])).toEqual([333, 333, 334]);
  });
});

describe("Daily balances", () => {
  it("closing = opening + in − out, and each closing opens the next day", () => {
    const d = data({
      accounts: [acct("y", "yalla", 320000)],
      items: [
        item({ accountId: "y", direction: "in", amountCents: 80000, date: "2026-12-04", description: "PH Brightwheel" }),
        item({ accountId: "y", direction: "in", amountCents: 150000, date: "2026-12-04", description: "Yalla Brightwheel" }),
        item({ accountId: "y", direction: "out", amountCents: 120000, date: "2026-12-04", description: "Loan payment" }),
        item({ accountId: "y", direction: "out", amountCents: 280000, date: "2026-12-04", description: "Payroll" }),
      ],
    });
    const f = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    expect(day(f, "2026-12-04")).toMatchObject({ opening: 320000, inflow: 230000, outflow: 400000, closing: 150000 });
    expect(day(f, "2026-12-05").opening).toBe(150000);
    // If both payments cleared before the deposits, the day would dip to −$800 even though it ends at $1,500.
    expect(day(f, "2026-12-04").intradayLow).toBe(-80000);
    expect(f.metrics.intradayRiskDates).toEqual(["2026-12-04"]);
  });

  it("an entered balance is the starting point: earlier recorded actuals aren't counted again", () => {
    const d = data({
      accounts: [acct("y", "yalla", 782400, "2026-12-01T18:00:00.000Z")],
      items: [
        // Paid this morning, before the balance was entered: already in $7,824.
        item({ accountId: "y", direction: "out", amountCents: 50000, date: "2026-12-01", status: "actual", actualCents: 50000, actualDate: "2026-12-01", actualRecordedAt: "2026-12-01T17:00:00.000Z" }),
        // Recorded after the balance: counts.
        item({ accountId: "y", direction: "out", amountCents: 20000, date: "2026-12-01", status: "actual", actualCents: 20000, actualDate: "2026-12-01", actualRecordedAt: "2026-12-01T19:00:00.000Z" }),
      ],
    });
    const f = forecast(d, { kind: "all" }, { to: "2026-12-05" });
    expect(day(f, "2026-12-01")).toMatchObject({ opening: 782400, outflow: 20000, closing: 762400 });
    expect(f.excluded.map((e) => e.reason)).toEqual(["before_balance"]);
  });

  it("changing the balance or a date recalculates every later day", () => {
    const base = data({ accounts: [acct("y", "yalla", 100000)], items: [item({ id: "bill", accountId: "y", direction: "out", amountCents: 150000, date: "2026-12-05" })] });
    expect(forecast(base, { kind: "all" }, { to: "2026-12-31" }).metrics.firstNegative).toBe("2026-12-05");
    const moved = { ...base, items: base.items.map((i) => ({ ...i, date: "2026-12-08" })) };
    expect(forecast(moved, { kind: "all" }, { to: "2026-12-31" }).metrics.firstNegative).toBe("2026-12-08");
    const richer = { ...base, accounts: [acct("y", "yalla", 200000)] };
    expect(forecast(richer, { kind: "all" }, { to: "2026-12-31" }).metrics.firstNegative).toBeNull();
  });
});

describe("Split income", () => {
  it("a $5,000 monthly line split into five deposits counts once, by date, with nothing left unscheduled", () => {
    const line = { id: "L", entityId: "ph", accountId: "p", categoryId: null, name: "PH Brightwheel", direction: "in" as const, month: "2026-12-01", budgetCents: 500000, forecastCents: 500000, source: "imported", verified: false, estimate: false, notes: null };
    const deposits = [
      ["2026-12-02", 150000],
      ["2026-12-04", 80000],
      ["2026-12-09", 120000],
      ["2026-12-16", 50000],
      ["2026-12-22", 100000],
    ].map(([date, cents]) => item({ entityId: "ph", accountId: "p", direction: "in", amountCents: cents as number, date: date as string, budgetLineId: "L" }));
    const d = data({ accounts: [acct("p", "ph", 0)], lines: [line], items: deposits });
    const st = lineStatus(line, d.items);
    expect(st).toMatchObject({ scheduledCents: 500000, unscheduledCents: 0, overAllocated: false });
    const f = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    expect(day(f, "2026-12-31").closing).toBe(500000); // not $10,000: the line's total isn't counted on top of its deposits
    expect(day(f, "2026-12-03").closing).toBe(150000);
    // Partly scheduled: the rest is shown as unscheduled, and never enters the daily balance.
    const partial = lineStatus(line, deposits.slice(0, 2));
    expect(partial.unscheduledCents).toBe(270000);
    const rows = monthlyRows(d, ["2026-12"]).get("2026-12")!;
    expect(rows.filter((r) => r.source === "line")).toHaveLength(1);
    expect(rows.find((r) => r.source === "line")!.forecast).toBe(500000);
  });

  it("a late deposit isn't counted as cash until it's received or moved, and moving it shows the effect", () => {
    const late = item({ id: "dep", accountId: "y", direction: "in", amountCents: 80000, date: "2026-11-28" });
    const d = data({ accounts: [acct("y", "yalla", 10000)], items: [late, item({ accountId: "y", direction: "out", amountCents: 50000, date: "2026-12-03" })] });
    const f = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    expect(f.excluded.find((e) => e.item.id === "dep")?.reason).toBe("late_deposit");
    expect(f.metrics.firstNegative).toBe("2026-12-03");
    const rescheduled = { ...d, items: d.items.map((i) => (i.id === "dep" ? { ...i, date: "2026-12-04" } : i)) };
    const g = forecast(rescheduled, { kind: "all" }, { to: "2026-12-31" });
    expect(g.metrics.negativeDates).toEqual(["2026-12-03"]); // arriving on the 4th, one day too late
    const earlier = { ...d, items: d.items.map((i) => (i.id === "dep" ? { ...i, date: "2026-12-02" } : i)) };
    expect(forecast(earlier, { kind: "all" }, { to: "2026-12-31" }).metrics.firstNegative).toBeNull();
  });
});

describe("Recurring", () => {
  it("works out weekly, every-two-weeks, twice-monthly, monthly (month end), quarterly and annual dates", () => {
    expect(occurrences({ frequency: "weekly", intervalN: 1, daysOfMonth: null, startDate: "2026-12-03", endDate: null }, "2026-12-01", "2026-12-31")).toEqual(["2026-12-03", "2026-12-10", "2026-12-17", "2026-12-24", "2026-12-31"]);
    expect(occurrences({ frequency: "biweekly", intervalN: 1, daysOfMonth: null, startDate: "2026-11-27", endDate: null }, "2026-12-01", "2026-12-31")).toEqual(["2026-12-11", "2026-12-25"]);
    expect(occurrences({ frequency: "semimonthly", intervalN: 1, daysOfMonth: [10, 24], startDate: "2026-12-01", endDate: null }, "2026-12-01", "2027-01-31")).toEqual(["2026-12-10", "2026-12-24", "2027-01-10", "2027-01-24"]);
    expect(occurrences({ frequency: "monthly", intervalN: 1, daysOfMonth: [31], startDate: "2026-12-31", endDate: null }, "2026-12-01", "2027-03-31")).toEqual(["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(occurrences({ frequency: "quarterly", intervalN: 1, daysOfMonth: [15], startDate: "2026-12-15", endDate: null }, "2026-12-01", "2027-07-31")).toEqual(["2026-12-15", "2027-03-15", "2027-06-15"]);
    expect(occurrences({ frequency: "annually", intervalN: 1, daysOfMonth: null, startDate: "2026-02-28", endDate: null }, "2026-12-01", "2028-12-31")).toEqual(["2027-02-28", "2028-02-28"]);
    expect(occurrences({ frequency: "daily", intervalN: 1, daysOfMonth: null, startDate: "2026-12-30", endDate: "2027-01-01" }, "2026-12-01", "2027-01-31")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("one occurrence can move without changing the series, and is never counted twice", () => {
    const loan = series({ id: "loan", accountId: "y", amountCents: 65000, frequency: "weekly", startDate: "2026-12-03", name: "Loan payment" });
    const moved = item({ accountId: "y", direction: "out", amountCents: 65000, date: "2026-12-11", seriesId: "loan", occurrenceDate: "2026-12-10", description: "Loan payment (delayed)" });
    const d = data({ accounts: [acct("y", "yalla", 1000000)], series: [loan], items: [moved] });
    const f = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    expect(day(f, "2026-12-10").outflow).toBe(0);
    expect(day(f, "2026-12-11").outflow).toBe(65000);
    expect(day(f, "2026-12-17").outflow).toBe(65000);
    expect(f.metrics.outflowCents).toBe(5 * 65000);
  });

  it("an occurrence marked paid keeps its actual amount when the series amount later changes", () => {
    const s = series({ id: "rent", accountId: "y", amountCents: 360000, frequency: "monthly", startDate: "2026-12-03" });
    const paid = item({ accountId: "y", direction: "out", amountCents: 360000, date: "2026-12-03", seriesId: "rent", occurrenceDate: "2026-12-03", status: "actual", actualCents: 355000, actualDate: "2026-12-03", actualRecordedAt: "2026-12-03T20:00:00.000Z" });
    const d = data({ accounts: [acct("y", "yalla", 1000000)], series: [{ ...s, amountCents: 400000 }], items: [paid] });
    const f = forecast(d, { kind: "all" }, { to: "2027-01-31" });
    expect(day(f, "2026-12-03").outflow).toBe(355000);
    expect(day(f, "2027-01-03").outflow).toBe(400000);
  });
});

describe("Transfers and entities", () => {
  it("a transfer moves money between accounts but isn't income in a combined view", () => {
    const d = data({
      accounts: [acct("personal", "me", 2000000), acct("y", "yalla", 0)],
      items: [item({ entityId: "me", accountId: "personal", toAccountId: "y", direction: "transfer", amountCents: 1000000, date: "2026-12-05", transferKind: "owner_contribution", description: "Contribution to Yalla" })],
    });
    const all = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    expect(day(all, "2026-12-05")).toMatchObject({ inflow: 0, outflow: 0, closing: 2000000 });
    const yalla = forecast(d, { kind: "entity", entityId: "yalla" }, { to: "2026-12-31" });
    expect(day(yalla, "2026-12-05")).toMatchObject({ inflow: 1000000, closing: 1000000 });
  });

  it("a combined positive balance never hides one account's overdraft", () => {
    const d = data({
      accounts: [acct("personal", "me", 5000000), acct("y", "yalla", 100000)],
      items: [item({ accountId: "y", direction: "out", amountCents: 300000, date: "2026-12-10" })],
    });
    const f = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    expect(f.metrics.firstNegative).toBeNull();
    const y = f.perAccount.find((p) => p.ledger.account.id === "y")!;
    expect(y.metrics.firstNegative).toBe("2026-12-10");
    expect(y.metrics.negativeDays).toBe(22);
    expect(f.fundingNeededByAccountCents).toBe(200000);
  });

  it("funding needed is the deepest cumulative shortfall, not the sum of negative days", () => {
    const d = data({
      accounts: [acct("y", "yalla", 50000, undefined, 25000)],
      items: [item({ accountId: "y", direction: "out", amountCents: 150000, date: "2026-12-05" }), item({ accountId: "y", direction: "in", amountCents: 40000, date: "2026-12-08" })],
    });
    const f = forecast(d, { kind: "all" }, { to: "2026-12-10" });
    expect(f.metrics.negativeDays).toBe(6);
    expect(f.metrics.lowest).toEqual({ cents: -100000, date: "2026-12-05" });
    expect(f.metrics.fundingNeededCents).toBe(100000); // not 6 days × $1,000
    expect(f.metrics.fundingToReserveCents).toBe(125000);
    expect(f.metrics.largestOutflow).toEqual({ cents: 150000, date: "2026-12-05" });
  });
});

describe("Scenarios", () => {
  it("what-if changes recalculate without touching the real data", () => {
    const pay = series({ id: "pay", accountId: "y", amountCents: 2000000, frequency: "semimonthly", daysOfMonth: [10, 24], startDate: "2026-12-01", name: "Payroll" });
    const dep = item({ id: "big", accountId: "y", direction: "in", amountCents: 2000000, date: "2026-12-09" });
    const d = data({ accounts: [acct("y", "yalla", 1500000)], series: [pay], items: [dep] });
    expect(forecast(d, { kind: "all" }, { to: "2026-12-31" }).metrics.firstNegative).toBe("2026-12-24");
    const late = applyScenario(d, [{ type: "shift", id: "big", days: 10 }]);
    expect(forecast(late, { kind: "all" }, { to: "2026-12-31" }).metrics.firstNegative).toBe("2026-12-10");
    expect(d.items[0].date).toBe("2026-12-09");
    const raise = applyScenario(d, [{ type: "series", id: "pay", amountCents: 2200000, fromDate: "2026-12-15" }]);
    const r = forecast(raise, { kind: "all" }, { to: "2026-12-31" });
    expect(r.days.find((x) => x.date === "2026-12-24")!.outflow).toBe(2200000);
    const less = applyScenario(d, [{ type: "adjust", entityId: "yalla", direction: "in", month: "2026-12", deltaCents: -300000 }]);
    expect(less.items.find((i) => i.id === "big")!.amountCents).toBe(1700000);
    const delayed = applyScenario(d, [{ type: "shift", id: "s:pay:2026-12-10", days: 14 }]);
    expect(forecast(delayed, { kind: "all" }, { to: "2026-12-31" }).days.find((x) => x.date === "2026-12-24")!.outflow).toBe(4000000);
  });
});

describe("Loan progress", () => {
  it("chips the balance down as linked repayments come due, and checks each minimum-payment period", async () => {
    const { loanProgress } = await import("@/lib/finance/engine");
    const loan = { id: "L1", entityId: "yalla", name: "Sales-share loan", lender: null, balanceCents: 1000000, balanceAsOf: "2026-11-30", rateBps: null, paymentCents: null, seriesId: null, payoffDate: null, notes: null, totalCents: 2000000, withholdBps: 2200, minPaymentCents: 300000, minPeriodDays: 60, repaymentStart: "2026-10-16", periodRemainingCents: 100000 };
    const line = { id: "R", entityId: "yalla", accountId: "y", categoryId: null, name: "Loan repayment (22%)", direction: "out" as const, month: "2026-12-01", budgetCents: 0, forecastCents: 0, source: "manual", verified: true, estimate: false, notes: null, loanId: "L1" };
    const rep = (date: string, cents: number) => item({ accountId: "y", direction: "out", amountCents: cents, date, budgetLineId: "R" });
    const items = [rep("2026-11-28", 50000), rep("2026-12-01", 40000), rep("2026-12-10", 70000), rep("2027-01-20", 900000)];
    const d = { ...data({ lines: [line] }), loans: [loan], today: "2026-12-05" };
    const p = loanProgress(loan, d, items, "2027-07-31");
    // The Nov 28 repayment is already in the Nov 30 balance; Dec 1 has happened; the rest are ahead.
    expect(p.paidSinceAnchorCents).toBe(40000);
    expect(p.outstandingNowCents).toBe(960000);
    expect(p.paidShare).toBeCloseTo(0.52, 5);
    expect(p.payoffDate).toBe("2027-01-20");
    expect(p.outstandingAtEndCents).toBe(0);
    expect(p.overScheduledCents).toBe(10000);
    // Current period (Oct 16 → Dec 15): $1,000 still needed, $1,100 scheduled. Next (Dec 15 → Feb 13): $3,000 needed.
    expect(p.periods[0]).toMatchObject({ end: "2026-12-15", current: true, neededCents: 100000, scheduledCents: 110000, shortCents: 0 });
    expect(p.periods[1]).toMatchObject({ end: "2027-02-13", neededCents: 300000, scheduledCents: 900000, shortCents: 0 });
    expect(p.periods[2]).toMatchObject({ end: "2027-04-14", shortCents: 300000 });
  });
});

describe("Possible costs", () => {
  it("count nowhere until dated, then only the dated part", async () => {
    const { monthlyRows, lineStatus } = await import("@/lib/finance/engine");
    const line = { id: "C", entityId: "yalla", accountId: "y", categoryId: null, name: "Contingency", direction: "out" as const, month: "2026-12-01", budgetCents: 60000, forecastCents: 60000, source: "imported", verified: false, estimate: false, notes: null, optional: true };
    const undated = item({ accountId: "y", direction: "out", amountCents: 60000, date: null, budgetLineId: "C" });
    const d = data({ accounts: [acct("y", "yalla", 100000)], lines: [line], items: [undated] });
    expect(lineStatus(line, d.items)).toMatchObject({ unscheduledCents: 0, undatedItemsCents: 0, possibleCents: 60000 });
    expect(monthlyRows(d, ["2026-12"]).get("2026-12")![0]).toMatchObject({ budget: 0, forecast: 0, possible: 60000 });
    // Dating $200 of it: only that counts.
    const dated = { ...d, items: [{ ...undated, amountCents: 20000, date: "2026-12-10" }, item({ accountId: "y", direction: "out", amountCents: 40000, date: null, budgetLineId: "C" })] };
    expect(monthlyRows(dated, ["2026-12"]).get("2026-12")![0]).toMatchObject({ forecast: 20000, possible: 40000 });
    expect(forecast(dated, { kind: "all" }, { to: "2026-12-31" }).metrics.outflowCents).toBe(20000);
  });
});

describe("Closing the gap", () => {
  it("finds the smallest fixed monthly top-up that keeps every day at or above zero", async () => {
    const { monthlyNeed } = await import("@/lib/finance/engine");
    const day = (date: string, closing: number) => ({ date, opening: 0, inflow: 0, outflow: 0, closing, intradayLow: closing, entries: [] });
    // −$300 in Dec needs $300 (1 month); −$1,000 by Feb needs $1,000/3 → $333.34 (3 months). The larger wins.
    const days = [day("2026-12-01", 0), day("2026-12-20", -30000), day("2027-01-15", -50000), day("2027-02-10", -100000), day("2027-02-28", -90000)];
    expect(monthlyNeed(days, "2026-12-01")).toEqual({ perMonthCents: 33334, months: 3, totalCents: 100002 });
    expect(monthlyNeed([day("2026-12-01", 5000)], "2026-12-01").perMonthCents).toBe(0);
  });
});

describe("Loan payoff", () => {
  it("stops counting repayments once the balance is cleared", async () => {
    const { capLoanRepayments } = await import("@/lib/finance/engine");
    const loan = { id: "L", entityId: "yalla", name: "Loan", lender: null, balanceCents: 100000, balanceAsOf: "2026-12-01", rateBps: null, paymentCents: null, seriesId: null, payoffDate: null, notes: null };
    const line = { id: "R", entityId: "yalla", accountId: "y", categoryId: null, name: "Loan repayment", direction: "out" as const, month: "2026-12-01", budgetCents: 0, forecastCents: 0, source: "manual", verified: true, estimate: false, notes: null, loanId: "L" };
    const rep = (date: string, cents: number) => item({ accountId: "y", direction: "out", amountCents: cents, date, budgetLineId: "R" });
    const d = data({ accounts: [acct("y", "yalla", 500000)], lines: [line], loans: [loan], items: [rep("2026-12-05", 60000), rep("2026-12-12", 60000), rep("2026-12-19", 60000)] });
    const capped = capLoanRepayments(d, d.items);
    expect(capped.map((i) => [i.amountCents, i.status])).toEqual([[60000, "planned"], [40000, "planned"], [60000, "cancelled"]]);
    const f = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    expect(f.metrics.outflowCents).toBe(100000);
    expect(d.items[2].status).toBe("planned"); // the saved data isn't changed
  });
});

describe("Loan final date", () => {
  it("never counts a repayment after the loan's final repayment date", async () => {
    const { capLoanRepayments } = await import("@/lib/finance/engine");
    const loan = { id: "L", entityId: "yalla", name: "Loan", lender: null, balanceCents: 1000000, balanceAsOf: "2026-12-01", rateBps: null, paymentCents: null, seriesId: null, payoffDate: "2026-12-15", notes: null };
    const line = { id: "R", entityId: "yalla", accountId: "y", categoryId: null, name: "Loan repayment", direction: "out" as const, month: "2026-12-01", budgetCents: 0, forecastCents: 0, source: "manual", verified: true, estimate: false, notes: null, loanId: "L" };
    const rep = (date: string) => item({ accountId: "y", direction: "out", amountCents: 50000, date, budgetLineId: "R" });
    const d = data({ lines: [line], loans: [loan], items: [rep("2026-12-10"), rep("2026-12-20")] });
    expect(capLoanRepayments(d, d.items).map((i) => i.status)).toEqual(["planned", "cancelled"]);
  });
});
