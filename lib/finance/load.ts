import "server-only";
import { and, asc, desc, gte, isNull } from "drizzle-orm";
import type { Executor } from "@/lib/db";
import {
  finAccounts,
  finBalanceSnapshots,
  finBudgetLines,
  finCategories,
  finChanges,
  finEntities,
  finForecastSnapshots,
  finItems,
  finLoans,
  finScenarios,
  finSeries,
} from "@/lib/db/schema";
import { addDays, addMonths, firstOfMonth, lastOfMonth, monthKey, todayPacific } from "./dates";
import { forecast, type Scope } from "./engine";
import { toItem, toSeries } from "./ops";
import type { FinData, ScenarioChange } from "./types";

/** Everything the Finance dashboard works from (the forecast itself is calculated from this, in the browser too). */
export async function loadFinData(db: Executor, today = todayPacific()): Promise<FinData> {
  const [entities, accounts, snaps, categories, lines, series, items, loans, scenarios] = await Promise.all([
    db.select().from(finEntities).where(isNull(finEntities.archivedAt)).orderBy(asc(finEntities.sortOrder), asc(finEntities.name)),
    db.select().from(finAccounts).where(isNull(finAccounts.archivedAt)).orderBy(asc(finAccounts.sortOrder), asc(finAccounts.name)),
    db.select().from(finBalanceSnapshots).orderBy(desc(finBalanceSnapshots.asOf), desc(finBalanceSnapshots.createdAt)),
    db.select().from(finCategories).where(isNull(finCategories.archivedAt)).orderBy(asc(finCategories.sortOrder)),
    db.select().from(finBudgetLines).where(isNull(finBudgetLines.deletedAt)).orderBy(asc(finBudgetLines.month), asc(finBudgetLines.name)),
    db.select().from(finSeries).where(isNull(finSeries.archivedAt)).orderBy(asc(finSeries.name)),
    db.select().from(finItems).where(isNull(finItems.deletedAt)),
    db.select().from(finLoans).where(isNull(finLoans.archivedAt)).orderBy(asc(finLoans.name)),
    db.select().from(finScenarios).where(isNull(finScenarios.archivedAt)).orderBy(desc(finScenarios.updatedAt)),
  ]);
  const latest = new Map<string, (typeof snaps)[number]>();
  for (const s of snaps) if (!latest.has(s.accountId)) latest.set(s.accountId, s);
  return {
    today,
    entities: entities.map((e) => ({ id: e.id, key: e.key, name: e.name, color: e.color, sortOrder: e.sortOrder })),
    accounts: accounts.map((a) => {
      const s = latest.get(a.id);
      return {
        id: a.id,
        entityId: a.entityId,
        name: a.name,
        kind: a.kind,
        institution: a.institution,
        reserveCents: a.reserveCents,
        sortOrder: a.sortOrder,
        anchor: s ? { balanceCents: s.balanceCents, asOf: s.asOf.toISOString(), localDate: s.localDate, note: s.note } : null,
      };
    }),
    categories: categories.map((c) => ({ id: c.id, name: c.name, group: c.group })),
    lines: lines.map((l) => ({
      id: l.id,
      entityId: l.entityId,
      accountId: l.accountId,
      categoryId: l.categoryId,
      name: l.name,
      direction: l.direction as "in" | "out",
      month: l.month,
      budgetCents: l.budgetCents,
      forecastCents: l.forecastCents,
      source: l.source,
      verified: l.verified,
      estimate: l.estimate,
      notes: l.notes,
      loanId: l.loanId,
      optional: l.optional,
    })),
    series: series.map(toSeries),
    items: items.map(toItem),
    loans: loans.map((l) => ({
      id: l.id,
      entityId: l.entityId,
      name: l.name,
      lender: l.lender,
      balanceCents: l.balanceCents,
      balanceAsOf: l.balanceAsOf,
      rateBps: l.rateBps,
      paymentCents: l.paymentCents,
      seriesId: l.seriesId,
      payoffDate: l.payoffDate,
      notes: l.notes,
      totalCents: l.totalCents,
      withholdBps: l.withholdBps,
      minPaymentCents: l.minPaymentCents,
      minPeriodDays: l.minPeriodDays,
      repaymentStart: l.repaymentStart,
      periodRemainingCents: l.periodRemainingCents,
    })),
    scenarios: scenarios.map((s) => ({ id: s.id, name: s.name, notes: s.notes, changes: s.changes as ScenarioChange[] })),
  };
}

export type FinHistory = {
  changes: { id: string; at: string; actorName: string; summary: string; undoneAt: string | null; undoneBy: string | null }[];
  balances: { id: string; accountId: string; balanceCents: number; asOf: string; localDate: string; note: string | null; createdBy: string }[];
  /** How projected month-end balances moved: one row per day they were recorded. */
  monthEnds: { takenOn: string; scope: string; monthEnds: Record<string, number>; lowestCents: number | null; lowestDate: string | null }[];
};

export async function loadFinHistory(db: Executor, today = todayPacific()): Promise<FinHistory> {
  const [changes, balances, monthEnds] = await Promise.all([
    db.select().from(finChanges).orderBy(desc(finChanges.at)).limit(100),
    db.select().from(finBalanceSnapshots).orderBy(desc(finBalanceSnapshots.asOf)).limit(200),
    db
      .select()
      .from(finForecastSnapshots)
      .where(and(gte(finForecastSnapshots.takenOn, addDays(today, -120))))
      .orderBy(asc(finForecastSnapshots.takenOn)),
  ]);
  return {
    changes: changes.map((c) => ({ id: c.id, at: c.at.toISOString(), actorName: c.actorName, summary: c.summary, undoneAt: c.undoneAt?.toISOString() ?? null, undoneBy: c.undoneBy })),
    balances: balances.map((b) => ({ id: b.id, accountId: b.accountId, balanceCents: b.balanceCents, asOf: b.asOf.toISOString(), localDate: b.localDate, note: b.note, createdBy: b.createdBy })),
    monthEnds: monthEnds.map((m) => ({ takenOn: m.takenOn, scope: m.scope, monthEnds: m.monthEnds as Record<string, number>, lowestCents: m.lowestCents, lowestDate: m.lowestDate })),
  };
}

/** Months from this one through `end` (yyyy-mm). */
export function monthsThrough(today: string, end: string) {
  const out: string[] = [];
  for (let m = firstOfMonth(today); monthKey(m) <= end; m = addMonths(m, 1, 1)) out.push(monthKey(m));
  return out;
}

/** Record today's projected month-end balances (overall and per entity), replacing an earlier record from today. */
export async function recordForecastSnapshot(db: Executor, data: FinData, horizon: string) {
  if (!data.accounts.some((a) => a.anchor)) return;
  const scopes: [string, Scope][] = [["all", { kind: "all" }], ...data.entities.map((e): [string, Scope] => [e.id, { kind: "entity", entityId: e.id }])];
  const months = monthsThrough(data.today, horizon.slice(0, 7));
  for (const [key, scope] of scopes) {
    const f = forecast(data, scope, { to: horizon });
    if (!f.days.length) continue;
    const byDate = new Map(f.days.map((d) => [d.date, d.closing]));
    const monthEnds: Record<string, number> = {};
    for (const m of months) {
      const v = byDate.get(lastOfMonth(`${m}-01`));
      if (v != null) monthEnds[m] = v;
    }
    const values = { takenOn: data.today, scope: key, monthEnds, lowestCents: f.metrics.lowest?.cents ?? null, lowestDate: f.metrics.lowest?.date ?? null };
    await db
      .insert(finForecastSnapshots)
      .values(values)
      .onConflictDoUpdate({ target: [finForecastSnapshots.takenOn, finForecastSnapshots.scope], set: { monthEnds, lowestCents: values.lowestCents, lowestDate: values.lowestDate } });
  }
}
