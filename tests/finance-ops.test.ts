/** Finance edits against the test database: saving, splitting, recurring overrides, undo, scenarios and import. */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { forecast, lineStatus } from "@/lib/finance/engine";
import { commitImport, savePdfPreview } from "@/lib/finance/import-ops";
import { reviewRows, type PdfPage } from "@/lib/finance/import";
import { loadFinData } from "@/lib/finance/load";
import { mutate, undoLast } from "@/lib/finance/ops";
import { db, owner, reset } from "./helpers";

const TODAY = "2026-12-01";

async function setup() {
  await reset();
  await db()
    .insert(s.finEntities)
    .values([
      { id: "fin-ent-personal", key: "personal", name: "Personal", sortOrder: 1 },
      { id: "fin-ent-ph", key: "phoenix_house", name: "Phoenix House", sortOrder: 2 },
      { id: "fin-ent-yalla", key: "yalla", name: "Yalla", sortOrder: 3 },
    ]);
  await db()
    .insert(s.finAccounts)
    .values([
      { id: "acct-personal", entityId: "fin-ent-personal", name: "Personal checking" },
      { id: "acct-ph", entityId: "fin-ent-ph", name: "PH checking" },
      { id: "acct-yalla", entityId: "fin-ent-yalla", name: "Yalla checking" },
    ]);
  await db()
    .insert(s.finCategories)
    .values([
      { id: "fin-cat-loan", name: "Loans", group: "loan" },
      { id: "fin-cat-tuition", name: "Tuition", group: "income" },
      { id: "fin-cat-payroll", name: "Payroll", group: "payroll" },
    ]);
}
const data = () => loadFinData(db(), TODAY);
const run = (op: Record<string, unknown>) => mutate(db(), owner, op);

describe("Finance edits", () => {
  beforeEach(setup);

  it("reconciling: a balance entered after a payment was recorded doesn't count that payment twice", async () => {
    const pay = await run({ op: "item.create", accountId: "acct-yalla", direction: "out", amountCents: 50000, date: TODAY, description: "Insurance" });
    await run({ op: "item.actual", id: pay.id, actualCents: 50000, actualDate: TODAY });
    await new Promise((r) => setTimeout(r, 20));
    await run({ op: "balance.set", accountId: "acct-yalla", balanceCents: 1000000 });
    const d = await data();
    const f = forecast(d, { kind: "account", accountId: "acct-yalla" }, { to: "2026-12-31" });
    expect(f.days[0]).toMatchObject({ opening: 1000000, outflow: 0, closing: 1000000 });
    expect(f.excluded.map((e) => e.reason)).toEqual(["before_balance"]);
  });

  it("splitting a monthly line warns before over-allocating, and leaves the rest unscheduled", async () => {
    const line = await run({ op: "line.save", entityId: "fin-ent-ph", accountId: "acct-ph", name: "PH Brightwheel", direction: "in", month: "2026-12", forecastCents: 500000 });
    await expect(run({ op: "line.split", lineId: line.id, parts: [{ date: "2026-12-02", amountCents: 400000 }, { date: "2026-12-09", amountCents: 200000 }] })).rejects.toThrow(/more than the \$5,000\.00 forecast/);
    await run({ op: "line.split", lineId: line.id, parts: [{ date: "2026-12-02", amountCents: 150000 }, { date: "2026-12-04", amountCents: 80000 }, { date: null, amountCents: 50000 }] });
    const d = await data();
    const l = d.lines.find((x) => x.id === line.id)!;
    expect(lineStatus(l, d.items)).toMatchObject({ scheduledCents: 230000, unscheduledCents: 270000 });
    expect(l.budgetCents).toBe(500000);
    // Re-splitting replaces the planned parts rather than adding to them.
    await run({ op: "line.split", lineId: line.id, parts: [{ date: "2026-12-02", amountCents: 500000 }] });
    const d2 = await data();
    expect(d2.items.filter((i) => i.budgetLineId === line.id)).toHaveLength(1);
  });

  it("editing one recurring occurrence stores just that one; removing one skips it", async () => {
    const loan = await run({ op: "series.save", accountId: "acct-yalla", name: "Equipment loan", direction: "out", amountCents: 65000, frequency: "weekly", startDate: "2026-12-04", categoryId: "fin-cat-loan" });
    await run({ op: "balance.set", accountId: "acct-yalla", balanceCents: 1000000 });
    await run({ op: "item.update", id: `s:${loan.id}:2026-12-11`, date: "2026-12-14", amountCents: 80000 });
    await run({ op: "item.delete", id: `s:${loan.id}:2026-12-18` });
    const d = await data();
    expect(d.items.filter((i) => i.seriesId === loan.id)).toHaveLength(2);
    const f = forecast(d, { kind: "all" }, { to: "2026-12-31" });
    const out = (date: string) => f.days.find((x) => x.date === date)!.outflow;
    expect([out("2026-12-04"), out("2026-12-11"), out("2026-12-14"), out("2026-12-18"), out("2026-12-25")]).toEqual([65000, 0, 80000, 0, 65000]);
  });

  it("changing a recurring amount from a date keeps earlier occurrences and their actuals as they were", async () => {
    const rent = await run({ op: "series.save", accountId: "acct-ph", name: "PH rent", direction: "out", amountCents: 360000, frequency: "monthly", daysOfMonth: [3], startDate: "2026-12-03" });
    await run({ op: "item.actual", id: `s:${rent.id}:2026-12-03`, actualCents: 360000, actualDate: "2026-12-01" });
    const next = await run({ op: "series.save", id: rent.id, applyFrom: "2027-03-01", accountId: "acct-ph", name: "PH rent", direction: "out", amountCents: 370000, frequency: "monthly", daysOfMonth: [3], startDate: "2026-12-03" });
    expect(next.id).not.toBe(rent.id);
    const d = await data();
    const old = d.series.find((x) => x.id === rent.id)!;
    expect(old).toMatchObject({ amountCents: 360000, endDate: "2027-02-28" });
    expect(d.items.find((i) => i.seriesId === rent.id)).toMatchObject({ status: "actual", actualCents: 360000 });
    const f = forecast(d, { kind: "all" }, { to: "2027-04-30" });
    expect(f.days.find((x) => x.date === "2027-02-03")!.outflow).toBe(360000);
    expect(f.days.find((x) => x.date === "2027-03-03")!.outflow).toBe(370000);
  });

  it("transfers need two different accounts; an owner contribution moves cash without being income", async () => {
    await expect(run({ op: "item.create", accountId: "acct-personal", toAccountId: "acct-personal", direction: "transfer", amountCents: 100000, date: "2026-12-05", description: "x" })).rejects.toThrow(/two different accounts/);
    await run({ op: "item.create", accountId: "acct-personal", toAccountId: "acct-yalla", direction: "transfer", transferKind: "owner_contribution", amountCents: 100000, date: "2026-12-05", description: "Contribution" });
    await run({ op: "balance.set", accountId: "acct-personal", balanceCents: 500000 });
    await run({ op: "balance.set", accountId: "acct-yalla", balanceCents: 0 });
    const f = forecast(await data(), { kind: "all" }, { to: "2026-12-31" });
    expect(f.metrics.inflowCents).toBe(0);
    expect(f.perAccount.find((p) => p.ledger.account.id === "acct-yalla")!.ledger.days.at(-1)!.closing).toBe(100000);
  });

  it("undo restores the exact earlier state, newest change first", async () => {
    const it1 = await run({ op: "item.create", accountId: "acct-yalla", direction: "out", amountCents: 120000, date: "2026-12-08", description: "Payroll 1" });
    await run({ op: "item.update", id: it1.id, amountCents: 125000, date: "2026-12-09" });
    expect(await undoLast(db(), owner)).toMatch(/Undid/);
    let [row] = await db().select().from(s.finItems).where(eq(s.finItems.id, it1.id!));
    expect(row).toMatchObject({ amountCents: 120000, date: "2026-12-08" });
    await undoLast(db(), owner);
    [row] = await db().select().from(s.finItems).where(eq(s.finItems.id, it1.id!));
    expect(row).toBeUndefined();
    await expect(undoLast(db(), owner)).rejects.toThrow(/nothing to undo/);
    const audits = await db().select().from(s.auditLog).where(eq(s.auditLog.entityType, "finance"));
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(["finance.item.create", "finance.item.update", "finance.undo"]));
  });

  it("applies chosen changes from a saved scenario, and leaves the rest", async () => {
    const dep = await run({ op: "item.create", accountId: "acct-yalla", direction: "in", amountCents: 900000, date: "2026-12-09", description: "Yalla Brightwheel" });
    const sc = await run({
      op: "scenario.save",
      name: "Deposits a week late",
      changes: [
        { type: "shift", id: dep.id, days: 7, label: "Brightwheel 7 days late" },
        { type: "add", item: { entityId: "fin-ent-yalla", accountId: "acct-yalla", direction: "out", amountCents: 50000, date: "2026-12-20", description: "Repair" } },
      ],
    });
    await run({ op: "scenario.apply", id: sc.id, indexes: [0] });
    const d = await data();
    expect(d.items.find((i) => i.id === dep.id)!.date).toBe("2026-12-16");
    expect(d.items.some((i) => i.description === "Repair")).toBe(false);
  });
});

describe("Budget import", () => {
  beforeEach(setup);

  // A made-up two-page sheet in the workbook's layout (no real figures).
  const t = (x: number, y: number, str: string) => ({ x, y, str });
  const pages: PdfPage[] = [
    {
      page: 1,
      width: 792,
      height: 612,
      items: [
        t(52, 63, "Item"), t(215, 63, "Standard"), t(294, 63, "Actual"), t(353, 63, "Processing Date"), t(453, 63, "Payment Type"), t(554, 63, "Autopay?"),
        t(52, 74, "Test Loan"), t(270, 74, "$100"), t(353, 74, "4th"),
        t(52, 84, "Test Loan"), t(270, 84, "$100"), t(353, 84, "18th"),
        t(52, 95, "Rent"), t(267, 95, "$1,000"), t(353, 95, "1st-3rd"), t(453, 95, "Wire"), t(554, 95, "No"),
        t(52, 105, "Supplies Order"), t(339, 105, "50 TBD"),
        t(52, 116, "Vendor"), t(330, 116, "$75 27th"),
      ],
    },
    {
      page: 2,
      width: 792,
      height: 612,
      items: [
        t(52, 72, "Personal"), t(262, 72, "$500.00"), t(453, 72, "Test Stipend"), t(618, 72, "$300"),
        t(52, 93, "Phoenix House"), t(453, 93, "PH BW"), t(618, 93, "$700"),
        t(52, 104, "Rent"), t(271, 104, "$900 3rd"), t(453, 104, "Yalla BW"), t(614, 104, "$2,000"),
        t(52, 199, "TOTAL INCOME"), t(265, 199, "$3,000"),
        t(52, 220, "Total monthly expenses"), t(265, 220, "2,725"),
        t(52, 241, "Net Monthly Income"), t(263, 241, "$275"),
      ],
    },
  ];

  it("reads a sheet, checks it against its totals, and imports one undoable change", async () => {
    const preview = await savePdfPreview(db(), owner, "Budget.pdf", pages);
    expect(preview.sheets).toHaveLength(1);
    const rows = reviewRows(preview.sheets, "2026-12", ["2026-12"]);
    const by = (n: string) => rows.filter((r) => r.name === n);
    expect(by("Test Loan").map((r) => r.date)).toEqual(["2026-12-04", "2026-12-18"]);
    expect(by("Rent").map((r) => [r.entityKey, r.date, r.certainty])).toEqual([
      ["yalla", "2026-12-01", "uncertain"],
      ["phoenix_house", "2026-12-03", "expected"],
    ]);
    expect(by("Supplies Order")[0]).toMatchObject({ amountCents: 5000, date: null });
    expect(by("Vendor")[0]).toMatchObject({ amountCents: 7500, date: "2026-12-27" });
    expect(by("Test Stipend")[0]).toMatchObject({ direction: "in", entityGuessed: true, date: null });
    expect(rows.filter((r) => r.direction === "in").reduce((a, r) => a + r.amountCents, 0)).toBe(300000);

    const res = await commitImport(db(), owner, { batchId: preview.batchId, rows, replace: false });
    expect(res).toMatchObject({ lines: 9, items: 10 }); // the two Test Loan rows share one line
    const d = await data();
    const loan = d.lines.find((l) => l.name === "Test Loan")!;
    expect(loan).toMatchObject({ forecastCents: 20000, source: "imported", verified: false });
    // Income without dates is never put on an invented day: it's unscheduled until someone dates it.
    const f = forecast({ ...d, accounts: d.accounts.map((a) => ({ ...a, anchor: { balanceCents: 0, asOf: "2026-12-01T08:00:00.000Z", localDate: TODAY, note: null } })) }, { kind: "all" }, { to: "2026-12-31" });
    expect(f.metrics.inflowCents).toBe(0);
    expect(f.excluded.filter((e) => e.reason === "unscheduled")).toHaveLength(5);

    await expect(commitImport(db(), owner, { batchId: preview.batchId, rows, replace: false })).rejects.toThrow(/already completed/);
    await undoLast(db(), owner);
    const left = await db().select().from(s.finBudgetLines).where(and(isNull(s.finBudgetLines.deletedAt)));
    expect(left).toHaveLength(0);
    const [b] = await db().select().from(s.finImportBatches).where(eq(s.finImportBatches.id, preview.batchId));
    expect(b.status).toBe("preview");
  });
});

describe("Pasted rows", () => {
  it("use each row's own month for day-only and undated rows, and keep notes", async () => {
    const { parsePasted } = await import("@/lib/finance/import");
    const rows = parsePasted(["Name\tAmount\tDate\tIn/Out\tEntity\tMonth\tNotes", "Loan\t$730\t2026-12-04\tOut\tYalla\t2026-12\tPayment 1 of 31", "Rent\t$3,600\t\tOut\tPhoenix House\t2027-02\t", "Custodian\t150\t2nd Friday\tOut\tYalla\t2027-03\tPaid by Zelle"].join("\n"), "2026-12");
    expect(rows.map((r) => [r.name, r.month, r.date, r.entityKey])).toEqual([
      ["Loan", "2026-12", "2026-12-04", "yalla"],
      ["Rent", "2027-02", null, "phoenix_house"],
      ["Custodian", "2027-03", "2027-03-12", "yalla"],
    ]);
    expect(rows[0]).toMatchObject({ notes: "Payment 1 of 31", categoryId: "fin-cat-loan" });
    expect(rows[1].categoryId).toBe("fin-cat-rent");
  });
});
