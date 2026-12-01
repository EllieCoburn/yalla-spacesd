/** Finance data as the dashboard and forecast engine see it (plain, serializable objects; money in cents). */

export type Direction = "in" | "out" | "transfer";
export type Certainty = "confirmed" | "expected" | "uncertain";
export type ItemStatus = "planned" | "actual" | "cancelled";
export type Frequency = "daily" | "weekly" | "biweekly" | "semimonthly" | "monthly" | "quarterly" | "annually" | "every_n_days";

export type FinEntity = { id: string; key: string; name: string; color: string; sortOrder: number };
export type FinAccount = {
  id: string;
  entityId: string;
  name: string;
  kind: string;
  institution: string | null;
  reserveCents: number;
  sortOrder: number;
  /** The latest entered balance: the forecast starts here. */
  anchor: { balanceCents: number; asOf: string; localDate: string; note: string | null } | null;
};
export type FinCategory = { id: string; name: string; group: string };
export type FinLine = {
  id: string;
  entityId: string;
  accountId: string | null;
  categoryId: string | null;
  name: string;
  direction: "in" | "out";
  /** yyyy-mm-01 */
  month: string;
  budgetCents: number;
  forecastCents: number;
  source: string;
  verified: boolean;
  estimate: boolean;
  notes: string | null;
  /** The loan this line repays, if any. */
  loanId?: string | null;
  /** A possible cost: only its dated parts count, anywhere. */
  optional?: boolean;
};
export type FinSeries = {
  id: string;
  entityId: string;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  name: string;
  direction: Direction;
  amountCents: number;
  frequency: Frequency;
  intervalN: number;
  daysOfMonth: number[] | null;
  startDate: string;
  endDate: string | null;
  certainty: Certainty;
  transferKind: string | null;
  loanId: string | null;
  source: string;
  verified: boolean;
  notes: string | null;
};
export type FinItem = {
  id: string;
  entityId: string;
  accountId: string;
  toAccountId: string | null;
  direction: Direction;
  amountCents: number;
  date: string | null;
  status: ItemStatus;
  actualCents: number | null;
  actualDate: string | null;
  actualRecordedAt: string | null;
  description: string;
  categoryId: string | null;
  budgetLineId: string | null;
  seriesId: string | null;
  occurrenceDate: string | null;
  budgetCents: number | null;
  certainty: Certainty;
  transferKind: string | null;
  source: string;
  verified: boolean;
  notes: string | null;
  /** True for a recurring occurrence worked out from its series (not stored until edited). */
  virtual?: boolean;
  /** Cut back or dropped because its loan is paid off by then (forecast only; the saved item is unchanged). */
  capped?: boolean;
};
export type FinLoan = {
  id: string;
  entityId: string;
  name: string;
  lender: string | null;
  balanceCents: number | null;
  balanceAsOf: string | null;
  rateBps: number | null;
  paymentCents: number | null;
  seriesId: string | null;
  payoffDate: string | null;
  notes: string | null;
  /** Everything owed over the loan's life (borrowed + fees). */
  totalCents?: number | null;
  /** Share of each payout withheld to repay it, in basis points (2200 = 22%). */
  withholdBps?: number | null;
  minPaymentCents?: number | null;
  minPeriodDays?: number | null;
  repaymentStart?: string | null;
  /** Still needed for the current period's minimum, as of balanceAsOf. */
  periodRemainingCents?: number | null;
};

/** A what-if change, applied on top of the data without saving it. */
export type ScenarioChange =
  | { type: "item"; id: string; amountCents?: number; date?: string; status?: ItemStatus; label?: string }
  | { type: "shift"; id: string; days: number; label?: string }
  | { type: "remove"; id: string; label?: string }
  | { type: "add"; item: { entityId: string; accountId: string; toAccountId?: string | null; direction: Direction; amountCents: number; date: string; description: string; certainty?: Certainty; transferKind?: string | null }; label?: string }
  | { type: "series"; id: string; amountCents: number; fromDate: string; label?: string }
  | { type: "add_series"; series: Omit<FinSeries, "id" | "source" | "verified" | "notes" | "loanId" | "certainty" | "toAccountId" | "transferKind" | "categoryId"> & { toAccountId?: string | null }; label?: string }
  | { type: "adjust"; entityId: string; direction: "in" | "out"; month: string; deltaCents: number; label?: string };

export type FinScenario = { id: string; name: string; notes: string | null; changes: ScenarioChange[] };

export type FinData = {
  today: string;
  entities: FinEntity[];
  accounts: FinAccount[];
  categories: FinCategory[];
  lines: FinLine[];
  series: FinSeries[];
  items: FinItem[];
  loans: FinLoan[];
  scenarios: FinScenario[];
};
