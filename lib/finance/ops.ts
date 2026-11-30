import "server-only";
/**
 * Every saved Finance edit. Each one runs in a single transaction, records the rows as they were before (so the
 * latest change can be undone exactly) and writes an audit entry. Money is integer cents throughout.
 */
import { and, desc, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import {
  finAccounts,
  finBalanceSnapshots,
  finBudgetLines,
  finCategories,
  finChanges,
  finEntities,
  finImportBatches,
  finItems,
  finLoans,
  finScenarios,
  finSeries,
} from "@/lib/db/schema";
import { addDays, fmtDay, lastOfMonth, monthKey, todayPacific } from "./dates";
import { expandItems, occurrences } from "./engine";
import { allocateProportionally, fmtMoney } from "./money";
import type { FinItem, FinSeries, ScenarioChange } from "./types";

/* ───────────── Undo: before-images of every row an edit touches ───────────── */

const TABLES = {
  entity: finEntities,
  account: finAccounts,
  snapshot: finBalanceSnapshots,
  category: finCategories,
  line: finBudgetLines,
  series: finSeries,
  item: finItems,
  loan: finLoans,
  scenario: finScenarios,
  import: finImportBatches,
} as const;
type TName = keyof typeof TABLES;
// All finance tables share an `id` text primary key; this view of them is enough for generic select/update/delete.
const T = (t: TName) => TABLES[t] as unknown as typeof finItems;

export class Recorder {
  rows: { table: TName; id: string; before: Record<string, unknown> | null }[] = [];
  private seen = new Set<string>();
  constructor(private tx: Executor) {}
  /** Call before changing a row. */
  async before(table: TName, id: string) {
    const k = `${table}:${id}`;
    if (this.seen.has(k)) return;
    this.seen.add(k);
    const t = T(table);
    const [row] = await this.tx.select().from(t).where(eq(t.id, id));
    this.rows.push({ table, id, before: (row as Record<string, unknown>) ?? null });
  }
  /** Call after creating a row. */
  created(table: TName, id: string) {
    const k = `${table}:${id}`;
    if (this.seen.has(k)) return;
    this.seen.add(k);
    this.rows.push({ table, id, before: null });
  }
}

async function commit(tx: Executor, actor: Actor, rec: Recorder, summary: string, action: string) {
  if (!rec.rows.length) return null;
  const [c] = await tx
    .insert(finChanges)
    .values({ actorId: "id" in actor ? (actor.id ?? null) : null, actorName: actor.name, summary, rows: rec.rows })
    .returning({ id: finChanges.id });
  await audit(tx, actor, { action: `finance.${action}`, entityType: "finance", entityId: c.id, summary, changes: { rows: rec.rows.map((r) => `${r.table}:${r.id}${r.before ? "" : " (new)"}`) } });
  return c.id;
}

/** JSON before-images back into column values (timestamps return as Date). */
function revive(table: TName, row: Record<string, unknown>) {
  const cols = getTableColumns(TABLES[table]) as Record<string, { columnType: string }>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (!(k in cols)) continue;
    out[k] = v != null && cols[k].columnType === "PgTimestamp" ? new Date(v as string) : v;
  }
  return out;
}

/** Undo the most recent change that hasn't been undone. */
export async function undoLast(db: DB, actor: Actor) {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(finChanges).where(isNull(finChanges.undoneAt)).orderBy(desc(finChanges.at), desc(finChanges.id)).limit(1).for("update");
    if (!c) throw new OpsError("empty", "There’s nothing to undo.");
    const rows = c.rows as Recorder["rows"];
    for (const r of [...rows].reverse()) {
      const t = T(r.table);
      if (r.before == null) await tx.delete(t).where(eq(t.id, r.id));
      else {
        const values = revive(r.table, r.before);
        const [exists] = await tx.select({ id: t.id }).from(t).where(eq(t.id, r.id));
        if (exists) await tx.update(t).set(values as Partial<typeof finItems.$inferInsert>).where(eq(t.id, r.id));
        else await tx.insert(t).values(values as typeof finItems.$inferInsert);
      }
    }
    await tx.update(finChanges).set({ undoneAt: new Date(), undoneBy: actor.name }).where(eq(finChanges.id, c.id));
    await audit(tx, actor, { action: "finance.undo", entityType: "finance", entityId: c.id, summary: `Undid: ${c.summary}` });
    return `Undid “${c.summary}”.`;
  });
}

/* ───────────── Validation ───────────── */

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-04.");
const MONTH = z.string().regex(/^\d{4}-\d{2}(-01)?$/).transform((m) => `${m.slice(0, 7)}-01`);
const CENTS = z.number().int().min(0).max(100_000_000_00);
const SIGNED = z.number().int().min(-100_000_000_00).max(100_000_000_00);
const ID = z.string().min(1).max(200);
const TEXT = (max = 300) => z.string().trim().max(max);
const CERTAINTY = z.enum(["confirmed", "expected", "uncertain"]);
const DIRECTION = z.enum(["in", "out", "transfer"]);
const FREQ = z.enum(["daily", "weekly", "biweekly", "semimonthly", "monthly", "quarterly", "annually", "every_n_days"]);
const TRANSFER_KIND = z.enum(["account_transfer", "owner_contribution", "intercompany"]);

const itemFields = {
  accountId: ID,
  toAccountId: ID.nullable().optional(),
  direction: DIRECTION,
  amountCents: CENTS,
  date: DATE.nullable(),
  description: TEXT(200).min(1, "Add a description."),
  categoryId: ID.nullable().optional(),
  certainty: CERTAINTY.optional(),
  transferKind: TRANSFER_KIND.nullable().optional(),
  notes: TEXT(2000).nullable().optional(),
  budgetLineId: ID.nullable().optional(),
  verified: z.boolean().optional(),
};
const seriesFields = {
  accountId: ID,
  toAccountId: ID.nullable().optional(),
  categoryId: ID.nullable().optional(),
  name: TEXT(200).min(1, "Add a name."),
  direction: DIRECTION,
  amountCents: CENTS,
  frequency: FREQ,
  intervalN: z.number().int().min(1).max(366).optional(),
  daysOfMonth: z.array(z.number().int().min(1).max(31)).max(4).nullable().optional(),
  startDate: DATE,
  endDate: DATE.nullable().optional(),
  certainty: CERTAINTY.optional(),
  transferKind: TRANSFER_KIND.nullable().optional(),
  notes: TEXT(2000).nullable().optional(),
  verified: z.boolean().optional(),
};

const SCENARIO_CHANGE = z.union([
  z.object({ type: z.literal("item"), id: ID, amountCents: CENTS.optional(), date: DATE.optional(), status: z.enum(["planned", "actual", "cancelled"]).optional(), label: TEXT().optional() }),
  z.object({ type: z.literal("shift"), id: ID, days: z.number().int().min(-366).max(366), label: TEXT().optional() }),
  z.object({ type: z.literal("remove"), id: ID, label: TEXT().optional() }),
  z.object({
    type: z.literal("add"),
    item: z.object({ entityId: ID, accountId: ID, toAccountId: ID.nullable().optional(), direction: DIRECTION, amountCents: CENTS, date: DATE, description: TEXT(200).min(1), certainty: CERTAINTY.optional(), transferKind: TRANSFER_KIND.nullable().optional() }),
    label: TEXT().optional(),
  }),
  z.object({ type: z.literal("series"), id: ID, amountCents: CENTS, fromDate: DATE, label: TEXT().optional() }),
  z.object({
    type: z.literal("add_series"),
    series: z.object({ entityId: ID, accountId: ID, toAccountId: ID.nullable().optional(), name: TEXT(200).min(1), direction: DIRECTION, amountCents: CENTS, frequency: FREQ, intervalN: z.number().int().min(1).max(366), daysOfMonth: z.array(z.number().int().min(1).max(31)).max(4).nullable(), startDate: DATE, endDate: DATE.nullable() }),
    label: TEXT().optional(),
  }),
  z.object({ type: z.literal("adjust"), entityId: ID, direction: z.enum(["in", "out"]), month: z.string().regex(/^\d{4}-\d{2}$/), deltaCents: SIGNED, label: TEXT().optional() }),
]);

export const OP = z.discriminatedUnion("op", [
  z.object({ op: z.literal("entity.save"), id: ID.optional(), name: TEXT(80).min(1), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }),
  z.object({ op: z.literal("account.save"), id: ID.optional(), entityId: ID, name: TEXT(80).min(1), kind: z.enum(["checking", "savings", "credit_card", "cash", "other"]).optional(), institution: TEXT(80).nullable().optional(), reserveCents: CENTS.optional() }),
  z.object({ op: z.literal("account.archive"), id: ID }),
  z.object({ op: z.literal("balance.set"), accountId: ID, balanceCents: SIGNED, asOf: z.iso.datetime({ offset: true }).optional(), note: TEXT(300).nullable().optional() }),
  z.object({ op: z.literal("category.save"), id: ID.optional(), name: TEXT(80).min(1), group: TEXT(40).min(1) }),
  z.object({
    op: z.literal("line.save"),
    id: ID.optional(),
    entityId: ID,
    accountId: ID.nullable().optional(),
    categoryId: ID.nullable().optional(),
    name: TEXT(200).min(1, "Add a name."),
    direction: z.enum(["in", "out"]),
    month: MONTH,
    budgetCents: CENTS.optional(),
    forecastCents: CENTS,
    verified: z.boolean().optional(),
    estimate: z.boolean().optional(),
    optional: z.boolean().optional(),
    notes: TEXT(2000).nullable().optional(),
  }),
  z.object({ op: z.literal("line.delete"), id: ID }),
  z.object({
    op: z.literal("line.split"),
    lineId: ID,
    parts: z.array(z.object({ id: ID.optional(), date: DATE.nullable(), amountCents: CENTS, accountId: ID.optional(), certainty: CERTAINTY.optional(), description: TEXT(200).optional() })).max(60),
    allowOver: z.boolean().optional(),
  }),
  z.object({ op: z.literal("item.create"), ...itemFields }),
  z.object({
    op: z.literal("item.update"),
    id: ID,
    accountId: ID.optional(),
    toAccountId: ID.nullable().optional(),
    amountCents: CENTS.optional(),
    date: DATE.nullable().optional(),
    description: TEXT(200).min(1).optional(),
    categoryId: ID.nullable().optional(),
    certainty: CERTAINTY.optional(),
    transferKind: TRANSFER_KIND.nullable().optional(),
    notes: TEXT(2000).nullable().optional(),
    verified: z.boolean().optional(),
    status: z.enum(["planned", "cancelled"]).optional(),
  }),
  z.object({ op: z.literal("item.delete"), id: ID }),
  z.object({ op: z.literal("item.actual"), id: ID, actualCents: CENTS, actualDate: DATE }),
  z.object({ op: z.literal("item.unactual"), id: ID }),
  z.object({ op: z.literal("series.save"), id: ID.optional(), applyFrom: DATE.optional(), ...seriesFields }),
  z.object({ op: z.literal("series.end"), id: ID, endDate: DATE }),
  z.object({
    op: z.literal("loan.save"),
    id: ID.optional(),
    entityId: ID,
    name: TEXT(120).min(1),
    lender: TEXT(120).nullable().optional(),
    balanceCents: CENTS.nullable().optional(),
    balanceAsOf: DATE.nullable().optional(),
    rateBps: z.number().int().min(0).max(100_00).nullable().optional(),
    paymentCents: CENTS.nullable().optional(),
    seriesId: ID.nullable().optional(),
    payoffDate: DATE.nullable().optional(),
    notes: TEXT(2000).nullable().optional(),
    totalCents: CENTS.nullable().optional(),
    withholdBps: z.number().int().min(0).max(100_00).nullable().optional(),
    minPaymentCents: CENTS.nullable().optional(),
    minPeriodDays: z.number().int().min(1).max(366).nullable().optional(),
    repaymentStart: DATE.nullable().optional(),
    periodRemainingCents: CENTS.nullable().optional(),
    /** Budget lines with this name (in the borrower's entity) are this loan's repayments. */
    repaymentLine: TEXT(200).nullable().optional(),
  }),
  z.object({ op: z.literal("loan.archive"), id: ID }),
  z.object({ op: z.literal("scenario.save"), id: ID.optional(), name: TEXT(120).min(1), notes: TEXT(2000).nullable().optional(), changes: z.array(SCENARIO_CHANGE).max(200) }),
  z.object({ op: z.literal("scenario.delete"), id: ID }),
  z.object({ op: z.literal("scenario.apply"), id: ID, indexes: z.array(z.number().int().min(0)).min(1) }),
]);
export type Op = z.input<typeof OP>;

/* ───────────── Helpers ───────────── */

async function account(tx: Executor, id: string) {
  const [a] = await tx.select().from(finAccounts).where(and(eq(finAccounts.id, id), isNull(finAccounts.archivedAt)));
  if (!a) throw new OpsError("invalid", "Choose an account.");
  return a;
}

async function checkTransfer(tx: Executor, direction: string, accountId: string, toAccountId: string | null | undefined) {
  if (direction !== "transfer") return null;
  if (!toAccountId) throw new OpsError("invalid", "Choose the account the transfer goes to.");
  if (toAccountId === accountId) throw new OpsError("invalid", "A transfer needs two different accounts.");
  await account(tx, toAccountId);
  return toAccountId;
}

type ItemRow = typeof finItems.$inferSelect;

/** A recurring occurrence's id ("s:<series>:<date>") turned into a stored item, so it can be edited on its own. */
async function materialize(tx: Executor, rec: Recorder, id: string): Promise<ItemRow> {
  if (!id.startsWith("s:")) {
    const [row] = await tx.select().from(finItems).where(and(eq(finItems.id, id), isNull(finItems.deletedAt)));
    if (!row) throw new OpsError("not_found", "That transaction no longer exists. Refresh to see the latest.");
    return row;
  }
  const [, seriesId, date] = id.split(":");
  const [existing] = await tx.select().from(finItems).where(and(eq(finItems.seriesId, seriesId), eq(finItems.occurrenceDate, date), isNull(finItems.deletedAt)));
  if (existing) return existing;
  const [s] = await tx.select().from(finSeries).where(eq(finSeries.id, seriesId));
  if (!s || !occurrences({ ...s, frequency: s.frequency as FinSeries["frequency"] }, date, date).includes(date)) throw new OpsError("not_found", "That recurring payment isn’t due on that date.");
  const [row] = await tx
    .insert(finItems)
    .values({
      entityId: s.entityId,
      accountId: s.accountId,
      toAccountId: s.toAccountId,
      direction: s.direction,
      amountCents: s.amountCents,
      date,
      description: s.name,
      categoryId: s.categoryId,
      seriesId: s.id,
      occurrenceDate: date,
      budgetCents: s.amountCents,
      certainty: s.certainty,
      transferKind: s.transferKind,
      source: s.source,
      verified: s.verified,
    })
    .returning();
  rec.created("item", row.id);
  return row;
}

const label = (r: { description: string; amountCents: number; date: string | null }) => `${r.description} (${fmtMoney(r.amountCents, { whole: true })}${r.date ? `, ${fmtDay(r.date, "day")}` : ""})`;

async function updateItem(tx: Executor, rec: Recorder, id: string, patch: Partial<typeof finItems.$inferInsert>) {
  const row = await materialize(tx, rec, id);
  await rec.before("item", row.id);
  if (patch.accountId && patch.accountId !== row.accountId) patch.entityId = (await account(tx, patch.accountId)).entityId;
  const direction = patch.direction ?? row.direction;
  if (direction === "transfer" && ("toAccountId" in patch || "accountId" in patch)) await checkTransfer(tx, direction, patch.accountId ?? row.accountId, patch.toAccountId ?? row.toAccountId);
  const [after] = await tx.update(finItems).set({ ...patch, updatedAt: new Date() }).where(eq(finItems.id, row.id)).returning();
  return { before: row, after };
}

async function createSeries(tx: Executor, rec: Recorder, f: z.infer<z.ZodObject<typeof seriesFields>>, source = "manual") {
  const a = await account(tx, f.accountId);
  const toAccountId = await checkTransfer(tx, f.direction, f.accountId, f.toAccountId);
  if (f.endDate && f.endDate < f.startDate) throw new OpsError("invalid", "The end date is before the start date.");
  const [s] = await tx
    .insert(finSeries)
    .values({
      entityId: a.entityId,
      accountId: a.id,
      toAccountId,
      categoryId: f.categoryId ?? null,
      name: f.name,
      direction: f.direction,
      amountCents: f.amountCents,
      frequency: f.frequency,
      intervalN: f.intervalN ?? 1,
      daysOfMonth: f.daysOfMonth?.length ? f.daysOfMonth : null,
      startDate: f.startDate,
      endDate: f.endDate ?? null,
      certainty: f.certainty ?? "expected",
      transferKind: f.direction === "transfer" ? (f.transferKind ?? "account_transfer") : null,
      source,
      verified: f.verified ?? false,
      notes: f.notes ?? null,
    })
    .returning();
  rec.created("series", s.id);
  return s;
}

/**
 * Change a recurring transaction from `from` on: earlier occurrences keep the old terms (history isn't rewritten),
 * later ones follow the new terms. Edited occurrences on or after `from` move to the new series.
 */
async function splitSeries(tx: Executor, rec: Recorder, id: string, from: string, terms: Partial<z.infer<z.ZodObject<typeof seriesFields>>>) {
  const [s] = await tx.select().from(finSeries).where(and(eq(finSeries.id, id), isNull(finSeries.archivedAt)));
  if (!s) throw new OpsError("not_found", "That recurring transaction no longer exists.");
  if (from <= s.startDate) {
    await rec.before("series", s.id);
    const patch: Partial<typeof finSeries.$inferInsert> = { ...terms, updatedAt: new Date() };
    if (terms.accountId) patch.entityId = (await account(tx, terms.accountId)).entityId;
    if ("daysOfMonth" in terms) patch.daysOfMonth = terms.daysOfMonth?.length ? terms.daysOfMonth : null;
    await tx.update(finSeries).set(patch).where(eq(finSeries.id, s.id));
    return s.id;
  }
  await rec.before("series", s.id);
  await tx.update(finSeries).set({ endDate: addDays(from, -1), updatedAt: new Date() }).where(eq(finSeries.id, s.id));
  const next = await createSeries(
    tx,
    rec,
    {
      accountId: terms.accountId ?? s.accountId,
      toAccountId: terms.toAccountId !== undefined ? terms.toAccountId : s.toAccountId,
      categoryId: terms.categoryId !== undefined ? terms.categoryId : s.categoryId,
      name: terms.name ?? s.name,
      direction: terms.direction ?? (s.direction as "in" | "out" | "transfer"),
      amountCents: terms.amountCents ?? s.amountCents,
      frequency: terms.frequency ?? (s.frequency as FinSeries["frequency"]),
      intervalN: terms.intervalN ?? s.intervalN,
      daysOfMonth: terms.daysOfMonth !== undefined ? terms.daysOfMonth : s.daysOfMonth,
      startDate: from,
      endDate: terms.endDate !== undefined ? terms.endDate : s.endDate,
      certainty: terms.certainty ?? (s.certainty as "confirmed" | "expected" | "uncertain"),
      transferKind: (terms.transferKind !== undefined ? terms.transferKind : s.transferKind) as "account_transfer" | null,
      notes: terms.notes !== undefined ? terms.notes : s.notes,
      verified: terms.verified ?? s.verified,
    },
    s.source,
  );
  const moved = await tx.select().from(finItems).where(and(eq(finItems.seriesId, s.id), sql`${finItems.occurrenceDate} >= ${from}`, isNull(finItems.deletedAt)));
  for (const m of moved) {
    await rec.before("item", m.id);
    await tx.update(finItems).set({ seriesId: next.id }).where(eq(finItems.id, m.id));
  }
  await tx.update(finLoans).set({ seriesId: next.id }).where(eq(finLoans.seriesId, s.id));
  return next.id;
}

/** Planned (not yet actual) amounts for a line, plus what's already received or paid. */
async function lineTotals(tx: Executor, lineId: string) {
  const rows = await tx.select().from(finItems).where(and(eq(finItems.budgetLineId, lineId), isNull(finItems.deletedAt)));
  return rows;
}

/* ───────────── The operations ───────────── */

export async function mutate(db: DB, actor: Actor, input: unknown): Promise<{ message: string; id?: string; changeId?: string | null }> {
  const parsed = OP.safeParse(input);
  if (!parsed.success) throw new OpsError("invalid", parsed.error.issues[0]?.message ?? "Check the details and try again.");
  const op = parsed.data;
  return db.transaction(async (tx) => {
    const rec = new Recorder(tx);
    const done = async (summary: string, id?: string) => ({ message: summary, id, changeId: await commit(tx, actor, rec, summary, op.op) });

    switch (op.op) {
      case "entity.save": {
        if (op.id) {
          await rec.before("entity", op.id);
          const [e] = await tx.update(finEntities).set({ name: op.name, ...(op.color ? { color: op.color } : {}) }).where(eq(finEntities.id, op.id)).returning();
          if (!e) throw new OpsError("not_found", "Entity not found.");
          return done(`Updated ${e.name}`, e.id);
        }
        const key = `${op.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 30)}_${Math.random().toString(36).slice(2, 6)}`;
        const [e] = await tx.insert(finEntities).values({ key, name: op.name, color: op.color ?? "#6065f2", sortOrder: 50 }).returning();
        rec.created("entity", e.id);
        return done(`Added ${e.name}`, e.id);
      }

      case "account.save": {
        const [ent] = await tx.select().from(finEntities).where(eq(finEntities.id, op.entityId));
        if (!ent) throw new OpsError("invalid", "Choose who the account belongs to.");
        const values = { entityId: op.entityId, name: op.name, kind: op.kind ?? "checking", institution: op.institution ?? null, reserveCents: op.reserveCents ?? 0 };
        if (op.id) {
          await rec.before("account", op.id);
          const [a] = await tx.update(finAccounts).set(values).where(eq(finAccounts.id, op.id)).returning();
          if (!a) throw new OpsError("not_found", "Account not found.");
          return done(`Updated account ${a.name}`, a.id);
        }
        const [a] = await tx.insert(finAccounts).values({ ...values, sortOrder: 50 }).returning();
        rec.created("account", a.id);
        return done(`Added account ${a.name}`, a.id);
      }

      case "account.archive": {
        await rec.before("account", op.id);
        const [a] = await tx.update(finAccounts).set({ archivedAt: new Date() }).where(eq(finAccounts.id, op.id)).returning();
        if (!a) throw new OpsError("not_found", "Account not found.");
        return done(`Archived account ${a.name}`, a.id);
      }

      case "balance.set": {
        const a = await account(tx, op.accountId);
        const asOf = op.asOf ? new Date(op.asOf) : new Date();
        if (asOf.getTime() > Date.now() + 5 * 60_000) throw new OpsError("invalid", "A balance can’t be dated in the future.");
        const [snap] = await tx
          .insert(finBalanceSnapshots)
          .values({ accountId: a.id, balanceCents: op.balanceCents, asOf, localDate: todayPacific(asOf), note: op.note ?? null, createdBy: actor.name })
          .returning();
        rec.created("snapshot", snap.id);
        return done(`Set ${a.name} balance to ${fmtMoney(op.balanceCents)} (${fmtDay(snap.localDate, "day")})`, snap.id);
      }

      case "category.save": {
        if (op.id) {
          await rec.before("category", op.id);
          await tx.update(finCategories).set({ name: op.name, group: op.group }).where(eq(finCategories.id, op.id));
          return done(`Renamed category to ${op.name}`, op.id);
        }
        const [c] = await tx.insert(finCategories).values({ name: op.name, group: op.group, sortOrder: 80 }).returning();
        rec.created("category", c.id);
        return done(`Added category ${c.name}`, c.id);
      }

      case "line.save": {
        if (op.accountId) {
          const a = await account(tx, op.accountId);
          if (a.entityId !== op.entityId) throw new OpsError("invalid", "That account belongs to a different entity.");
        }
        const values = {
          entityId: op.entityId,
          accountId: op.accountId ?? null,
          categoryId: op.categoryId ?? null,
          name: op.name,
          direction: op.direction,
          month: op.month,
          forecastCents: op.forecastCents,
          ...(op.verified != null ? { verified: op.verified } : {}),
          ...(op.estimate != null ? { estimate: op.estimate } : {}),
          ...(op.optional != null ? { optional: op.optional } : {}),
          ...(op.notes !== undefined ? { notes: op.notes } : {}),
        };
        if (op.id) {
          await rec.before("line", op.id);
          const [l] = await tx
            .update(finBudgetLines)
            .set({ ...values, ...(op.budgetCents != null ? { budgetCents: op.budgetCents } : {}), updatedAt: new Date() })
            .where(and(eq(finBudgetLines.id, op.id), isNull(finBudgetLines.deletedAt)))
            .returning();
          if (!l) throw new OpsError("not_found", "That budget line no longer exists.");
          return done(`Updated ${l.name} for ${fmtDay(l.month, "month")} (${fmtMoney(l.forecastCents, { whole: true })})`, l.id);
        }
        const [l] = await tx
          .insert(finBudgetLines)
          .values({ ...values, budgetCents: op.budgetCents ?? op.forecastCents })
          .returning();
        rec.created("line", l.id);
        return done(`Added ${l.name} for ${fmtDay(l.month, "month")} (${fmtMoney(l.forecastCents, { whole: true })})`, l.id);
      }

      case "line.delete": {
        await rec.before("line", op.id);
        const [l] = await tx.update(finBudgetLines).set({ deletedAt: new Date() }).where(and(eq(finBudgetLines.id, op.id), isNull(finBudgetLines.deletedAt))).returning();
        if (!l) throw new OpsError("not_found", "That budget line no longer exists.");
        // Its planned pieces go with it; anything already received or paid stays as history.
        for (const i of await lineTotals(tx, l.id)) {
          if (i.status === "actual") continue;
          await rec.before("item", i.id);
          await tx.update(finItems).set({ deletedAt: new Date() }).where(eq(finItems.id, i.id));
        }
        return done(`Deleted ${l.name} (${fmtDay(l.month, "month")})`, l.id);
      }

      case "line.split": {
        const [l] = await tx.select().from(finBudgetLines).where(and(eq(finBudgetLines.id, op.lineId), isNull(finBudgetLines.deletedAt)));
        if (!l) throw new OpsError("not_found", "That budget line no longer exists.");
        const existing = await lineTotals(tx, l.id);
        const actual = existing.filter((i) => i.status === "actual").reduce((s, i) => s + (i.actualCents ?? i.amountCents), 0);
        const planned = op.parts.reduce((s, p) => s + p.amountCents, 0);
        if (actual + planned > l.forecastCents && !op.allowOver)
          throw new OpsError(
            "over_allocated",
            `These parts add up to ${fmtMoney(actual + planned)}, which is ${fmtMoney(actual + planned - l.forecastCents)} more than the ${fmtMoney(l.forecastCents)} forecast for ${l.name}. Reduce a part, or save anyway to raise the total.`,
          );
        let defaultAccount = l.accountId;
        if (!defaultAccount) {
          const [a] = await tx.select().from(finAccounts).where(and(eq(finAccounts.entityId, l.entityId), isNull(finAccounts.archivedAt))).orderBy(finAccounts.sortOrder).limit(1);
          if (!a) throw new OpsError("invalid", "Add an account for this entity first.");
          defaultAccount = a.id;
        }
        const keep = new Set(op.parts.map((p) => p.id).filter(Boolean));
        for (const i of existing) {
          if (i.status === "actual" || keep.has(i.id)) continue;
          await rec.before("item", i.id);
          await tx.update(finItems).set({ deletedAt: new Date() }).where(eq(finItems.id, i.id));
        }
        for (const p of op.parts) {
          const acctId = p.accountId ?? defaultAccount;
          const a = await account(tx, acctId);
          const values = {
            entityId: a.entityId,
            accountId: a.id,
            direction: l.direction,
            amountCents: p.amountCents,
            date: p.date,
            description: p.description || l.name,
            categoryId: l.categoryId,
            budgetLineId: l.id,
            certainty: p.certainty ?? "expected",
          };
          if (p.id) {
            const cur = existing.find((i) => i.id === p.id);
            if (!cur || cur.status === "actual") continue;
            await rec.before("item", p.id);
            await tx.update(finItems).set({ ...values, updatedAt: new Date() }).where(eq(finItems.id, p.id));
          } else {
            const [row] = await tx
              .insert(finItems)
              .values({ ...values, budgetCents: p.amountCents, source: l.source, verified: l.verified })
              .returning();
            rec.created("item", row.id);
          }
        }
        if (actual + planned > l.forecastCents) {
          await rec.before("line", l.id);
          await tx.update(finBudgetLines).set({ forecastCents: actual + planned, updatedAt: new Date() }).where(eq(finBudgetLines.id, l.id));
        }
        const scheduled = op.parts.filter((p) => p.date).length;
        return done(`Split ${l.name} (${fmtDay(l.month, "month")}) into ${op.parts.length} part${op.parts.length === 1 ? "" : "s"}${scheduled < op.parts.length ? `, ${op.parts.length - scheduled} not yet dated` : ""}`, l.id);
      }

      case "item.create": {
        const a = await account(tx, op.accountId);
        const toAccountId = await checkTransfer(tx, op.direction, op.accountId, op.toAccountId);
        if (op.budgetLineId) {
          const [l] = await tx.select().from(finBudgetLines).where(eq(finBudgetLines.id, op.budgetLineId));
          if (!l || l.direction !== op.direction) throw new OpsError("invalid", "That budget line doesn’t match.");
        }
        const [row] = await tx
          .insert(finItems)
          .values({
            entityId: a.entityId,
            accountId: a.id,
            toAccountId,
            direction: op.direction,
            amountCents: op.amountCents,
            date: op.date,
            description: op.description,
            categoryId: op.categoryId ?? null,
            budgetLineId: op.budgetLineId ?? null,
            budgetCents: op.amountCents,
            certainty: op.certainty ?? "expected",
            transferKind: op.direction === "transfer" ? (op.transferKind ?? "account_transfer") : null,
            notes: op.notes ?? null,
            verified: op.verified ?? false,
          })
          .returning();
        rec.created("item", row.id);
        return done(`Added ${label(row)}`, row.id);
      }

      case "item.update": {
        const { op: _o, id, ...patch } = op;
        void _o;
        const { before, after } = await updateItem(tx, rec, id, patch);
        const what = [
          patch.amountCents != null && patch.amountCents !== before.amountCents ? `${fmtMoney(before.amountCents, { whole: true })} → ${fmtMoney(patch.amountCents, { whole: true })}` : null,
          patch.date !== undefined && patch.date !== before.date ? `${before.date ? fmtDay(before.date, "day") : "no date"} → ${patch.date ? fmtDay(patch.date, "day") : "no date"}` : null,
          patch.status === "cancelled" ? "cancelled" : null,
        ].filter(Boolean);
        return done(`Edited ${after.description}${what.length ? `: ${what.join(", ")}` : ""}`, after.id);
      }

      case "item.delete": {
        const row = await materialize(tx, rec, op.id);
        await rec.before("item", row.id);
        if (row.status === "actual") throw new OpsError("invalid", "This one is already recorded as received/paid. Undo that first.");
        // A recurring occurrence stays as a cancelled override so it isn't worked out again.
        if (row.seriesId) await tx.update(finItems).set({ status: "cancelled", updatedAt: new Date() }).where(eq(finItems.id, row.id));
        else await tx.update(finItems).set({ deletedAt: new Date() }).where(eq(finItems.id, row.id));
        return done(`Removed ${label(row)}`, row.id);
      }

      case "item.actual": {
        const row = await materialize(tx, rec, op.id);
        await rec.before("item", row.id);
        if (op.actualDate > addDays(todayPacific(), 1)) throw new OpsError("invalid", "An actual date can’t be in the future.");
        await tx.update(finItems).set({ status: "actual", actualCents: op.actualCents, actualDate: op.actualDate, actualRecordedAt: new Date(), updatedAt: new Date() }).where(eq(finItems.id, row.id));
        const verb = row.direction === "in" ? "Received" : row.direction === "out" ? "Paid" : "Transferred";
        const diffNote = op.actualCents !== row.amountCents ? ` (forecast ${fmtMoney(row.amountCents, { whole: true })})` : "";
        return done(`${verb}: ${row.description} ${fmtMoney(op.actualCents)} on ${fmtDay(op.actualDate, "day")}${diffNote}`, row.id);
      }

      case "item.unactual": {
        const row = await materialize(tx, rec, op.id);
        await rec.before("item", row.id);
        await tx.update(finItems).set({ status: "planned", actualCents: null, actualDate: null, actualRecordedAt: null, updatedAt: new Date() }).where(eq(finItems.id, row.id));
        return done(`Marked ${row.description} as not yet received/paid`, row.id);
      }

      case "series.save": {
        const { op: _o, id, applyFrom, ...f } = op;
        void _o;
        if (!id) {
          const s = await createSeries(tx, rec, f);
          return done(`Added recurring ${s.name} (${fmtMoney(s.amountCents, { whole: true })} ${s.frequency})`, s.id);
        }
        await checkTransfer(tx, f.direction, f.accountId, f.toAccountId);
        const newId = await splitSeries(tx, rec, id, applyFrom ?? "0000-01-01", f);
        return done(`Updated recurring ${f.name}${applyFrom ? ` from ${fmtDay(applyFrom, "day")}` : ""}`, newId);
      }

      case "series.end": {
        await rec.before("series", op.id);
        const [s] = await tx.update(finSeries).set({ endDate: op.endDate, updatedAt: new Date() }).where(eq(finSeries.id, op.id)).returning();
        if (!s) throw new OpsError("not_found", "That recurring transaction no longer exists.");
        const later = await tx.select().from(finItems).where(and(eq(finItems.seriesId, s.id), sql`${finItems.occurrenceDate} > ${op.endDate}`, isNull(finItems.deletedAt)));
        for (const i of later) {
          if (i.status === "actual") continue;
          await rec.before("item", i.id);
          await tx.update(finItems).set({ deletedAt: new Date() }).where(eq(finItems.id, i.id));
        }
        return done(`Ended ${s.name} after ${fmtDay(op.endDate, "day")}`, s.id);
      }

      case "loan.save": {
        const { op: _o, id, repaymentLine, ...f } = op;
        void _o;
        const values = {
          entityId: f.entityId,
          name: f.name,
          lender: f.lender ?? null,
          balanceCents: f.balanceCents ?? null,
          balanceAsOf: f.balanceAsOf ?? null,
          rateBps: f.rateBps ?? null,
          paymentCents: f.paymentCents ?? null,
          seriesId: f.seriesId ?? null,
          payoffDate: f.payoffDate ?? null,
          notes: f.notes ?? null,
          totalCents: f.totalCents ?? null,
          withholdBps: f.withholdBps ?? null,
          minPaymentCents: f.minPaymentCents ?? null,
          minPeriodDays: f.minPeriodDays ?? null,
          repaymentStart: f.repaymentStart ?? null,
          periodRemainingCents: f.periodRemainingCents ?? null,
        };
        let loanId = id;
        if (id) {
          await rec.before("loan", id);
          const [u] = await tx.update(finLoans).set({ ...values, updatedAt: new Date() }).where(eq(finLoans.id, id)).returning();
          if (!u) throw new OpsError("not_found", "Loan not found.");
        } else {
          const [l] = await tx.insert(finLoans).values(values).returning();
          rec.created("loan", l.id);
          loanId = l.id;
        }
        if (f.seriesId) {
          await rec.before("series", f.seriesId);
          await tx.update(finSeries).set({ loanId }).where(eq(finSeries.id, f.seriesId));
        }
        // Link (or re-link) the budget lines that repay this loan.
        if (repaymentLine !== undefined) {
          const all = await tx.select().from(finBudgetLines).where(and(eq(finBudgetLines.entityId, f.entityId), isNull(finBudgetLines.deletedAt)));
          for (const l of all) {
            const want = repaymentLine && l.name === repaymentLine && l.direction === "out" ? loanId! : l.loanId === loanId ? null : l.loanId;
            if (want === l.loanId) continue;
            await rec.before("line", l.id);
            await tx.update(finBudgetLines).set({ loanId: want }).where(eq(finBudgetLines.id, l.id));
          }
        }
        return done(`${id ? "Updated" : "Added"} loan ${f.name}`, loanId);
      }

      case "loan.archive": {
        await rec.before("loan", op.id);
        const [l] = await tx.update(finLoans).set({ archivedAt: new Date() }).where(eq(finLoans.id, op.id)).returning();
        if (!l) throw new OpsError("not_found", "Loan not found.");
        return done(`Archived loan ${l.name}`, l.id);
      }

      case "scenario.save": {
        if (op.id) {
          await rec.before("scenario", op.id);
          const [s] = await tx.update(finScenarios).set({ name: op.name, notes: op.notes ?? null, changes: op.changes, updatedAt: new Date() }).where(eq(finScenarios.id, op.id)).returning();
          if (!s) throw new OpsError("not_found", "Scenario not found.");
          return done(`Saved scenario “${s.name}”`, s.id);
        }
        const [s] = await tx.insert(finScenarios).values({ name: op.name, notes: op.notes ?? null, changes: op.changes, createdBy: actor.name }).returning();
        rec.created("scenario", s.id);
        return done(`Saved scenario “${s.name}”`, s.id);
      }

      case "scenario.delete": {
        await rec.before("scenario", op.id);
        const [s] = await tx.update(finScenarios).set({ archivedAt: new Date() }).where(eq(finScenarios.id, op.id)).returning();
        if (!s) throw new OpsError("not_found", "Scenario not found.");
        return done(`Deleted scenario “${s.name}”`, s.id);
      }

      case "scenario.apply": {
        const [s] = await tx.select().from(finScenarios).where(and(eq(finScenarios.id, op.id), isNull(finScenarios.archivedAt)));
        if (!s) throw new OpsError("not_found", "Scenario not found.");
        const changes = s.changes as ScenarioChange[];
        const chosen = [...new Set(op.indexes)].filter((i) => i < changes.length).map((i) => changes[i]);
        if (!chosen.length) throw new OpsError("invalid", "Choose at least one change to apply.");
        let applied = 0;
        const skipped: string[] = [];
        for (const c of chosen) {
          const ok = await applyChange(tx, rec, c);
          if (ok) applied++;
          else skipped.push(c.label ?? c.type);
        }
        return done(`Applied ${applied} change${applied === 1 ? "" : "s"} from “${s.name}”${skipped.length ? ` (skipped ${skipped.length}: ${skipped.join(", ")})` : ""}`, s.id);
      }
    }
  });
}

/** Turn one what-if change into real data. Returns false when it can't apply (e.g. its transaction is gone). */
async function applyChange(tx: Executor, rec: Recorder, c: ScenarioChange): Promise<boolean> {
  const real = async (id: string) => {
    if (id.startsWith("scn:")) return null;
    try {
      return await materialize(tx, rec, id);
    } catch {
      return null;
    }
  };
  if (c.type === "item" || c.type === "shift" || c.type === "remove") {
    const row = await real(c.id);
    if (!row || row.status === "actual") return false;
    const patch: Partial<typeof finItems.$inferInsert> =
      c.type === "item"
        ? { ...(c.amountCents != null ? { amountCents: c.amountCents } : {}), ...(c.date ? { date: c.date } : {}), ...(c.status && c.status !== "actual" ? { status: c.status } : {}) }
        : c.type === "shift"
          ? row.date
            ? { date: addDays(row.date, c.days) }
            : {}
          : { status: "cancelled" };
    await updateItem(tx, rec, row.id, patch);
    return true;
  }
  if (c.type === "add") {
    const a = await account(tx, c.item.accountId);
    const toAccountId = await checkTransfer(tx, c.item.direction, a.id, c.item.toAccountId);
    const [row] = await tx
      .insert(finItems)
      .values({
        entityId: a.entityId,
        accountId: a.id,
        toAccountId,
        direction: c.item.direction,
        amountCents: c.item.amountCents,
        date: c.item.date,
        description: c.item.description,
        budgetCents: c.item.amountCents,
        certainty: c.item.certainty ?? "expected",
        transferKind: c.item.direction === "transfer" ? (c.item.transferKind ?? "account_transfer") : null,
        source: "scenario",
      })
      .returning();
    rec.created("item", row.id);
    return true;
  }
  if (c.type === "series") {
    if (c.id.startsWith("scn:")) return false;
    await splitSeries(tx, rec, c.id, c.fromDate, { amountCents: c.amountCents });
    return true;
  }
  if (c.type === "add_series") {
    await createSeries(tx, rec, { ...c.series, toAccountId: c.series.toAccountId ?? null }, "scenario");
    return true;
  }
  if (c.type === "adjust") {
    const from = `${c.month}-01`;
    const to = lastOfMonth(from);
    const items = (await tx.select().from(finItems).where(isNull(finItems.deletedAt))).map(toItem);
    const series = (await tx.select().from(finSeries).where(isNull(finSeries.archivedAt))).map(toSeries);
    const targets = expandItems({ items, series }, from, to).filter((i) => i.entityId === c.entityId && i.direction === c.direction && i.status === "planned" && i.date && monthKey(i.date) === c.month);
    if (!targets.length) return false;
    const parts = allocateProportionally(c.deltaCents, targets.map((t) => t.amountCents));
    for (let k = 0; k < targets.length; k++) {
      const row = await real(targets[k].id);
      if (!row) continue;
      await updateItem(tx, rec, row.id, { amountCents: Math.max(0, row.amountCents + parts[k]) });
    }
    return true;
  }
  return false;
}

/* ───────────── Rows → engine objects ───────────── */

export const toItem = (r: ItemRow): FinItem => ({
  id: r.id,
  entityId: r.entityId,
  accountId: r.accountId,
  toAccountId: r.toAccountId,
  direction: r.direction as FinItem["direction"],
  amountCents: r.amountCents,
  date: r.date,
  status: r.status as FinItem["status"],
  actualCents: r.actualCents,
  actualDate: r.actualDate,
  actualRecordedAt: r.actualRecordedAt ? r.actualRecordedAt.toISOString() : null,
  description: r.description,
  categoryId: r.categoryId,
  budgetLineId: r.budgetLineId,
  seriesId: r.seriesId,
  occurrenceDate: r.occurrenceDate,
  budgetCents: r.budgetCents,
  certainty: r.certainty as FinItem["certainty"],
  transferKind: r.transferKind,
  source: r.source,
  verified: r.verified,
  notes: r.notes,
});

export const toSeries = (r: typeof finSeries.$inferSelect): FinSeries => ({
  id: r.id,
  entityId: r.entityId,
  accountId: r.accountId,
  toAccountId: r.toAccountId,
  categoryId: r.categoryId,
  name: r.name,
  direction: r.direction as FinSeries["direction"],
  amountCents: r.amountCents,
  frequency: r.frequency as FinSeries["frequency"],
  intervalN: r.intervalN,
  daysOfMonth: r.daysOfMonth,
  startDate: r.startDate,
  endDate: r.endDate,
  certainty: r.certainty as FinSeries["certainty"],
  transferKind: r.transferKind,
  loanId: r.loanId,
  source: r.source,
  verified: r.verified,
  notes: r.notes,
});

