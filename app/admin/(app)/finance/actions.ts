"use server";
/**
 * Finance server actions. Each checks, on the server, that Finance is turned on for the signed-in person, and
 * returns the refreshed data so the dashboard recalculates straight away.
 */
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { OpsError } from "@/lib/audit";
import { getDb } from "@/lib/db";
import { financeActor } from "@/lib/finance/access";
import { commitImport, existingImported, extractPdfPages, savePastePreview, savePdfPreview, type ImportPreview } from "@/lib/finance/import-ops";
import { loadFinData, loadFinHistory, type FinHistory } from "@/lib/finance/load";
import { mutate, undoLast } from "@/lib/finance/ops";
import type { FinData } from "@/lib/finance/types";

export type FinResult<T = undefined> = { ok: true; message: string; id?: string; data: FinData; history: FinHistory; extra?: T } | { ok: false; error: string };

async function fresh() {
  const db = getDb();
  const [data, history] = await Promise.all([loadFinData(db), loadFinHistory(db)]);
  return { data, history };
}

async function guarded<T>(fn: () => Promise<{ message: string; id?: string; extra?: T }>): Promise<FinResult<T>> {
  try {
    const r = await fn();
    revalidatePath("/admin/finance");
    return { ok: true, ...r, ...(await fresh()) };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof OpsError) return { ok: false, error: e.message };
    console.error("[finance action failed]", (e as Error).name, (e as Error).message?.slice(0, 200));
    return { ok: false, error: "Something went wrong and nothing was saved. Please try again." };
  }
}

/** Any single edit (see `OP` in lib/finance/ops.ts for the shapes). */
export async function financeEdit(op: unknown) {
  return guarded(async () => {
    const { actor } = await financeActor();
    const r = await mutate(getDb(), actor, op);
    return { message: r.message, id: r.id };
  });
}

export async function financeUndo() {
  return guarded(async () => {
    const { actor } = await financeActor();
    return { message: await undoLast(getDb(), actor) };
  });
}

/** Read an uploaded budget PDF into a preview (nothing is imported yet). */
export async function financeReadPdf(form: FormData): Promise<FinResult<ImportPreview & { existing: { entityId: string; month: string }[] }>> {
  return guarded(async () => {
    const { actor } = await financeActor();
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new OpsError("invalid", "Choose a PDF to upload.");
    const pages = await extractPdfPages(new Uint8Array(await file.arrayBuffer()));
    const preview = await savePdfPreview(getDb(), actor, file.name, pages);
    const months: string[] = [];
    for (let i = 0; i < 24; i++) {
      const d = new Date(Date.UTC(2026, 6 + i, 1));
      months.push(d.toISOString().slice(0, 7));
    }
    const existing = (await existingImported(getDb(), months)).map((l) => ({ entityId: l.entityId, month: l.month.slice(0, 7) }));
    return { message: `Read ${preview.sheets.length} monthly sheets from ${preview.label}. Review them below — nothing is imported until you confirm.`, extra: { ...preview, existing } };
  });
}

export async function financeCommitImport(input: unknown) {
  return guarded(async () => {
    const { actor } = await financeActor();
    const r = await commitImport(getDb(), actor, input);
    return { message: r.message };
  });
}

/** Keep pasted rows as an unconfirmed import (they're reviewed in the browser, then committed). */
export async function financeSavePaste(text: string) {
  return guarded(async () => {
    const { actor } = await financeActor();
    const r = await savePastePreview(getDb(), actor, text);
    return { message: "Rows read. Review them below — nothing is imported until you confirm.", id: r.batchId };
  });
}
