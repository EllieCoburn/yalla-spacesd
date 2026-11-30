import "server-only";
/** Saving an uploaded or pasted budget: first a preview to review, then (once confirmed) budget lines and items. */
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { finAccounts, finBudgetLines, finCategories, finChanges, finEntities, finImportBatches, finItems } from "@/lib/db/schema";
import { fmtDay } from "./dates";
import { parseBudgetPdf, sheetChecks, type PdfPage, type Sheet } from "./import";
import { fmtMoney } from "./money";
import { Recorder } from "./ops";

const MAX_BYTES = 10 * 1024 * 1024;

/** Text and positions from each page of a PDF (pdf.js, run in plain Node; no scripts in the PDF are run). */
export async function extractPdfPages(bytes: Uint8Array): Promise<PdfPage[]> {
  if (bytes.byteLength > MAX_BYTES) throw new OpsError("invalid", "That PDF is larger than 10 MB.");
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new OpsError("invalid", "That file isn’t a PDF.");
  const g = globalThis as unknown as { pdfjsWorker?: unknown };
  // Run pdf.js's worker in this process (no separate worker file to locate at runtime).
  if (!g.pdfjsWorker) g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let doc;
  try {
    doc = await getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, disableFontFace: true, useSystemFonts: false }).promise;
  } catch {
    throw new OpsError("invalid", "That PDF couldn’t be read. If it’s password-protected, export it again without a password.");
  }
  if (doc.numPages > 80) throw new OpsError("invalid", "That PDF has more than 80 pages.");
  const pages: PdfPage[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items.flatMap((i) => ("str" in i && i.str.trim() ? [{ x: i.transform[4], y: vp.height - i.transform[5], str: i.str }] : []));
    pages.push({ page: p, width: vp.width, height: vp.height, items });
  }
  await doc.destroy();
  return pages;
}

export type ImportPreview = { batchId: string; label: string; kind: "pdf" | "paste"; sheets: Sheet[]; pageCount: number };

/** Save what was read, unconfirmed. Nothing reaches the forecast until it's committed. */
export async function savePdfPreview(db: Executor, actor: Actor, fileName: string, pages: PdfPage[]): Promise<ImportPreview> {
  const sheets = parseBudgetPdf(pages);
  if (!sheets.length) throw new OpsError("invalid", "No budget sheets were found in that PDF (looking for the Item / Standard / Processing Date table).");
  const label = fileName.slice(0, 120) || "Budget PDF";
  const [b] = await db
    .insert(finImportBatches)
    .values({ label, raw: JSON.stringify({ pages: pages.length }), parsed: { kind: "pdf", sheets, checks: sheetChecks(sheets, "2026-08") }, createdBy: actor.name })
    .returning();
  await audit(db, actor, { action: "finance.import_preview", entityType: "finance", entityId: b.id, summary: `Read ${sheets.length} monthly sheets from ${label} (not yet imported)` });
  return { batchId: b.id, label, kind: "pdf", sheets, pageCount: pages.length };
}

export async function savePastePreview(db: Executor, actor: Actor, text: string): Promise<{ batchId: string }> {
  if (!text.trim()) throw new OpsError("invalid", "Paste some rows first.");
  if (text.length > 200_000) throw new OpsError("invalid", "That’s too much to paste at once.");
  const [b] = await db.insert(finImportBatches).values({ label: "Pasted rows", raw: text, parsed: { kind: "paste" }, createdBy: actor.name }).returning();
  return { batchId: b.id };
}

const ROW = z.object({
  key: z.string().max(40),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  include: z.boolean(),
  entityKey: z.string().min(1).max(60),
  direction: z.enum(["in", "out"]),
  name: z.string().trim().min(1).max(200),
  amountCents: z.number().int().min(0).max(100_000_000_00),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  certainty: z.enum(["confirmed", "expected", "uncertain"]),
  categoryId: z.string().max(80).nullable(),
  notes: z.string().max(2000).nullable(),
  flags: z.array(z.string().max(300)).max(10),
});
const COMMIT = z.object({ batchId: z.string().min(1), rows: z.array(ROW).max(2000), replace: z.boolean() });

/** Imported, unverified lines already in Finance for these entity + month pairs (re-importing would double them). */
export async function existingImported(db: Executor, months: string[]) {
  if (!months.length) return [];
  return db
    .select({ id: finBudgetLines.id, entityId: finBudgetLines.entityId, month: finBudgetLines.month, verified: finBudgetLines.verified })
    .from(finBudgetLines)
    .where(and(eq(finBudgetLines.source, "imported"), isNull(finBudgetLines.deletedAt), inArray(finBudgetLines.month, months.map((m) => `${m}-01`))));
}

/**
 * Create the reviewed rows: rows with the same name, entity, direction and month become one budget line, and each
 * row becomes one of its parts (dated, or not yet dated). One change, so Undo removes the whole import.
 */
export async function commitImport(db: DB, actor: Actor, input: unknown) {
  const parsed = COMMIT.safeParse(input);
  if (!parsed.success) throw new OpsError("invalid", parsed.error.issues[0]?.message ?? "Check the rows and try again.");
  const { batchId, replace } = parsed.data;
  const rows = parsed.data.rows.filter((r) => r.include && r.amountCents > 0);
  if (!rows.length) throw new OpsError("invalid", "No rows are selected to import.");
  for (const r of rows) if (r.date && r.date.slice(0, 7) !== r.month) throw new OpsError("invalid", `${r.name}: its date isn’t in ${fmtDay(`${r.month}-01`, "month")}.`);

  return db.transaction(async (tx) => {
    const rec = new Recorder(tx);
    const [batch] = await tx.select().from(finImportBatches).where(eq(finImportBatches.id, batchId)).for("update");
    if (!batch) throw new OpsError("not_found", "That import has expired. Upload it again.");
    if (batch.status !== "preview") throw new OpsError("invalid", "That import was already completed. Use Undo in History to remove it.");

    const entities = await tx.select().from(finEntities).where(isNull(finEntities.archivedAt));
    const accounts = await tx.select().from(finAccounts).where(isNull(finAccounts.archivedAt)).orderBy(finAccounts.sortOrder);
    const cats = new Set((await tx.select({ id: finCategories.id }).from(finCategories)).map((c) => c.id));
    const entityOf = (key: string) => {
      const e = entities.find((x) => x.key === key || x.id === key);
      if (!e) throw new OpsError("invalid", `Unknown entity “${key}”.`);
      const a = accounts.find((x) => x.entityId === e.id);
      if (!a) throw new OpsError("invalid", `Add an account for ${e.name} first (Finance → Accounts).`);
      return { e, a };
    };

    const months = [...new Set(rows.map((r) => r.month))];
    if (replace) {
      const pairs = new Set(rows.map((r) => `${entityOf(r.entityKey).e.id}|${r.month}-01`));
      const old = (await existingImported(tx, months)).filter((l) => !l.verified && pairs.has(`${l.entityId}|${l.month}`));
      for (const l of old) {
        await rec.before("line", l.id);
        await tx.update(finBudgetLines).set({ deletedAt: new Date() }).where(eq(finBudgetLines.id, l.id));
        const its = await tx.select().from(finItems).where(and(eq(finItems.budgetLineId, l.id), isNull(finItems.deletedAt)));
        for (const i of its) {
          if (i.status === "actual") continue;
          await rec.before("item", i.id);
          await tx.update(finItems).set({ deletedAt: new Date() }).where(eq(finItems.id, i.id));
        }
      }
    }

    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = `${r.entityKey}|${r.direction}|${r.name.toLowerCase()}|${r.month}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    let lineCount = 0;
    let itemCount = 0;
    let total = { in: 0, out: 0 };
    for (const g of groups.values()) {
      const first = g[0];
      const { e, a } = entityOf(first.entityKey);
      const sum = g.reduce((s, r) => s + r.amountCents, 0);
      const notes = [...new Set(g.flatMap((r) => [...r.flags, r.notes ?? ""]).filter(Boolean))].join(" ").slice(0, 2000) || null;
      const [line] = await tx
        .insert(finBudgetLines)
        .values({
          entityId: e.id,
          accountId: a.id,
          categoryId: first.categoryId && cats.has(first.categoryId) ? first.categoryId : null,
          name: first.name,
          direction: first.direction,
          month: `${first.month}-01`,
          budgetCents: sum,
          forecastCents: sum,
          source: "imported",
          verified: false,
          estimate: g.some((r) => r.flags.some((f) => /notes column|Actual column/i.test(f))),
          importBatchId: batch.id,
          notes,
        })
        .returning();
      rec.created("line", line.id);
      lineCount++;
      total[first.direction] += sum;
      for (const r of g) {
        const [it] = await tx
          .insert(finItems)
          .values({
            entityId: e.id,
            accountId: a.id,
            direction: r.direction,
            amountCents: r.amountCents,
            date: r.date,
            description: r.name,
            categoryId: line.categoryId,
            budgetLineId: line.id,
            budgetCents: r.amountCents,
            certainty: r.date ? r.certainty : "uncertain",
            source: "imported",
            verified: false,
            notes: r.notes,
          })
          .returning();
        rec.created("item", it.id);
        itemCount++;
      }
    }
    total = { ...total };
    await rec.before("import", batch.id);
    await tx.update(finImportBatches).set({ status: "committed", committedAt: new Date() }).where(eq(finImportBatches.id, batch.id));

    const monthNames = months.sort().map((m) => fmtDay(`${m}-01`, "month").split(" ")[0].slice(0, 3));
    const summary = `Imported ${lineCount} budget lines (${itemCount} parts) for ${monthNames.join(", ")} from ${batch.label}: ${fmtMoney(total.in, { whole: true })} in, ${fmtMoney(total.out, { whole: true })} out`;
    const [c] = await tx
      .insert(finChanges)
      .values({ actorId: "id" in actor ? (actor.id ?? null) : null, actorName: actor.name, summary, rows: rec.rows })
      .returning({ id: finChanges.id });
    await audit(tx, actor, { action: "finance.import", entityType: "finance", entityId: c.id, summary });
    return { message: summary, lines: lineCount, items: itemCount };
  });
}
