"use client";
import { useMemo, useState, useTransition } from "react";
import { financeCommitImport, financeReadPdf, financeSavePaste } from "@/app/admin/(app)/finance/actions";
import { fmtDay, lastOfMonth, monthKey } from "@/lib/finance/dates";
import { parsePasted, reviewRows, sheetChecks, sheetMonth, type ImportRow, type Sheet } from "@/lib/finance/import";
import { DateInput, fieldCls, money, MoneyInput, SmallButton, Tag, useFin } from "./kit";

type Loaded = { kind: "pdf"; batchId: string; label: string; sheets: Sheet[]; existing: { entityId: string; month: string }[] } | { kind: "paste"; batchId: string; rows: ImportRow[] };

export function ImportView() {
  const { absorb, go, data, whatIf } = useFin();
  const [mode, setMode] = useState<"pdf" | "paste">("pdf");
  const [pending, start] = useTransition();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [firstMonth, setFirstMonth] = useState("2026-08");
  const [months, setMonths] = useState<string[]>([]);
  const [edits, setEdits] = useState<Record<string, Partial<ImportRow>>>({});
  const [replace, setReplace] = useState(true);
  const [paste, setPaste] = useState({ text: "", month: monthKey(data.today) });

  const sheetMonths = loaded?.kind === "pdf" ? loaded.sheets.map((s) => sheetMonth(firstMonth, s.index)) : [];
  const checks = loaded?.kind === "pdf" ? sheetChecks(loaded.sheets, firstMonth) : [];
  const baseRows = useMemo(() => (loaded?.kind === "pdf" ? reviewRows(loaded.sheets, firstMonth, months) : loaded?.kind === "paste" ? loaded.rows : []), [loaded, firstMonth, months]);
  const rows = baseRows.map((r) => ({ ...r, ...edits[r.key] }));
  const included = rows.filter((r) => r.include && r.amountCents > 0);
  const totals = { in: included.filter((r) => r.direction === "in").reduce((s, r) => s + r.amountCents, 0), out: included.filter((r) => r.direction === "out").reduce((s, r) => s + r.amountCents, 0) };
  const entityByKey = (k: string) => data.entities.find((e) => e.key === k);
  const overlapping = loaded?.kind === "pdf" ? loaded.existing.filter((x) => months.includes(x.month)) : [];
  const setRow = (key: string, p: Partial<ImportRow>) => setEdits((e) => ({ ...e, [key]: { ...e[key], ...p } }));

  async function readPdf(file: File) {
    const fd = new FormData();
    fd.set("file", file);
    start(async () => {
      const r = await financeReadPdf(fd);
      if (!absorb(r) || !r.ok || !r.extra) return;
      const x = r.extra;
      // Twelve sheets read as Aug–Jul; you confirm the first sheet's month below.
      const first = "2026-08";
      setFirstMonth(first);
      const all = x.sheets.map((s) => sheetMonth(first, s.index));
      setMonths(all.filter((m) => m >= "2026-12" && m <= "2027-07"));
      setEdits({});
      setLoaded({ kind: "pdf", batchId: x.batchId, label: x.label, sheets: x.sheets, existing: x.existing });
    });
  }
  function readPaste() {
    const parsedRows = parsePasted(paste.text, paste.month);
    if (!parsedRows.length) return;
    start(async () => {
      const r = await financeSavePaste(paste.text);
      if (!absorb(r) || !r.ok || !r.id) return;
      setEdits({});
      setLoaded({ kind: "paste", batchId: r.id, rows: parsedRows });
    });
  }
  function commit() {
    if (!loaded) return;
    start(async () => {
      const r = await financeCommitImport({ batchId: loaded.batchId, replace: overlapping.length ? replace : false, rows: rows.map(({ key, month, include, entityKey, direction, name, amountCents, date, certainty, categoryId, notes, flags }) => ({ key, month, include, entityKey, direction, name, amountCents, date, certainty, categoryId, notes, flags })) });
      if (absorb(r)) {
        setLoaded(null);
        go("budget");
      }
    });
  }

  if (whatIf) return <p className="rounded-lg bg-[#e9e9fb] px-4 py-2.5 text-[0.84rem] text-[#3d40b8]">Exit the what-if to import.</p>;

  const byMonth = new Map<string, typeof rows>();
  for (const r of rows) byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), r]);

  return (
    <div className="space-y-5">
      {!loaded ? (
        <section className="rounded-xl border border-ink/10 bg-[#fffefb] p-5">
          <div className="mb-4 grid w-fit grid-cols-2 gap-1 rounded-lg bg-ink/5 p-1">
            {(
              [
                ["pdf", "Upload budget PDF"],
                ["paste", "Paste rows"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={`rounded-md px-3 py-1.5 text-[0.82rem] ${mode === k ? "bg-white font-medium text-ink shadow-sm" : "text-ink-soft"}`}>
                {l}
              </button>
            ))}
          </div>
          {mode === "pdf" ? (
            <div className="space-y-3">
              <p className="max-w-2xl text-[0.85rem] text-ink-soft">
                Upload your budget workbook exported as a PDF (the Item / Standard / Processing Date sheets). Each monthly sheet is read and checked against its own totals. Nothing is added until you review it and confirm.
              </p>
              <label className="flex w-fit cursor-pointer items-center gap-3 rounded-lg border border-dashed border-ink/25 bg-white px-4 py-3 text-[0.85rem] hover:border-blue">
                <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={pending} onChange={(e) => e.target.files?.[0] && readPdf(e.target.files[0])} />
                <span className="font-medium text-ink">{pending ? "Reading…" : "Choose PDF"}</span>
                <span className="text-ink-soft">up to 10 MB</span>
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="max-w-2xl text-[0.85rem] text-ink-soft">
                Copy rows from a spreadsheet: <strong>Name, Amount, Date, In/Out, Entity</strong>, and optionally <strong>Month</strong> (e.g. 2027-01) and <strong>Notes</strong>. Date can be a day (“4th”, “1st-3rd”, “2nd Friday”), a full date, or blank for not yet scheduled. Entity is Personal, Phoenix House or Yalla.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-[0.75rem] font-medium text-ink-soft">
                  Month for day-only dates
                  <input type="month" value={paste.month} onChange={(e) => setPaste({ ...paste, month: e.target.value })} className={`${fieldCls} mt-1 !w-44`} />
                </label>
              </div>
              <label className="flex w-fit cursor-pointer items-center gap-2 text-[0.8rem] text-blue hover:underline">
                <input
                  type="file"
                  accept=".tsv,.csv,.txt,text/tab-separated-values,text/csv,text/plain"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setPaste((x) => ({ ...x, text: "" }));
                    if (f) {
                      const text = await f.text();
                      setPaste((x) => ({ ...x, text }));
                    }
                  }}
                />
                Or choose a .tsv / .csv file
              </label>
              <textarea value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })} rows={8} className={`${fieldCls} font-mono text-[0.8rem]`} placeholder={"Rent\t$3,600\t3rd\tOut\tPhoenix House\nPH BW\t$2,875\t\tIn\tPhoenix House"} />
              <SmallButton tone="primary" disabled={pending || !paste.text.trim()} onClick={readPaste}>
                Read rows
              </SmallButton>
            </div>
          )}
        </section>
      ) : (
        <>
          {loaded.kind === "pdf" ? (
            <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
              <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink/8 px-5 py-3.5">
                <div>
                  <h2 className="text-[0.95rem] font-semibold text-ink">1. Confirm the months</h2>
                  <p className="text-[0.75rem] text-ink-soft">The sheets don’t name their months. {loaded.sheets.length} sheets were found in {loaded.label}; they’re read in order from the month you choose.</p>
                </div>
                <label className="text-[0.75rem] font-medium text-ink-soft">
                  First sheet is
                  <input
                    type="month"
                    value={firstMonth}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setFirstMonth(e.target.value);
                      setEdits({});
                      setMonths([]);
                    }}
                    className={`${fieldCls} mt-1 !w-44`}
                  />
                </label>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-[0.8rem] tabular-nums">
                  <thead>
                    <tr className="text-[0.68rem] tracking-[0.04em] text-ink-soft uppercase">
                      <th className="px-5 py-2 text-left font-medium">Import</th>
                      <th className="px-3 py-2 text-left font-medium">Sheet</th>
                      <th className="px-3 py-2 text-left font-medium">Pages</th>
                      <th className="px-3 py-2 text-right font-medium">Income read / sheet total</th>
                      <th className="px-5 py-2 text-right font-medium">Expenses read / sheet total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/6">
                    {checks.map((c) => (
                      <tr key={c.sheet}>
                        <td className="px-5 py-1.5">
                          <input
                            type="checkbox"
                            className="h-4 w-4"
                            aria-label={`Import ${c.month}`}
                            checked={months.includes(c.month)}
                            onChange={(e) => {
                              setEdits({});
                              setMonths(e.target.checked ? [...months, c.month].sort() : months.filter((m) => m !== c.month));
                            }}
                          />
                        </td>
                        <td className="px-3 py-1.5 font-medium">{fmtDay(`${c.month}-01`, "month")}</td>
                        <td className="px-3 py-1.5 text-ink-soft">{c.pages.join(", ")}</td>
                        <td className="px-3 py-1.5 text-right">
                          <Check read={c.income} sheet={c.sheetIncome} ok={c.incomeMatches} />
                        </td>
                        <td className="px-5 py-1.5 text-right">
                          <Check read={c.expenses} sheet={c.sheetExpenses} ok={c.expensesMatch} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-ink/8 px-5 py-2 text-[0.75rem] text-ink-soft">
                A difference means the sheet’s own total doesn’t add up to its rows (or a row wasn’t read). Check those months in the review below. Sheets for {sheetMonths.length ? `${fmtDay(`${sheetMonths[0]}-01`, "month")} – ${fmtDay(`${sheetMonths[sheetMonths.length - 1]}-01`, "month")}` : ""} are available; December – July is selected.
              </p>
            </section>
          ) : null}

          <section className="rounded-xl border border-ink/10 bg-[#fffefb]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 px-5 py-3.5">
              <div>
                <h2 className="text-[0.95rem] font-semibold text-ink">{loaded.kind === "pdf" ? "2. " : ""}Review the rows</h2>
                <p className="text-[0.75rem] text-ink-soft">
                  Everything comes in marked <Tag tone="info">Imported</Tag> and unverified. Rows without a day stay unscheduled; ranges like “1st-3rd” use the first day and are marked uncertain. Rows with the same name in a month become one line with
                  several parts.
                </p>
              </div>
            </div>
            {[...byMonth.entries()].map(([m, rs]) => (
              <div key={m}>
                <h3 className="bg-ink/[0.03] px-5 py-1.5 text-[0.72rem] font-semibold tracking-[0.04em] text-ink-soft uppercase">{fmtDay(`${m}-01`, "month")}</h3>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[920px] text-[0.8rem]">
                    <tbody className="divide-y divide-ink/5">
                      {rs.map((r) => (
                        <tr key={r.key} className={r.include ? "" : "opacity-50"}>
                          <td className="w-8 py-1 pl-5">
                            <input type="checkbox" className="h-4 w-4" checked={r.include} onChange={(e) => setRow(r.key, { include: e.target.checked })} aria-label={`Include ${r.name}`} />
                          </td>
                          <td className="px-2 py-1">
                            <input value={r.name} onChange={(e) => setRow(r.key, { name: e.target.value })} className="w-full min-w-40 rounded border border-transparent px-1.5 py-1 hover:border-ink/15 focus:border-blue focus:outline-none" aria-label="Name" />
                          </td>
                          <td className="px-2 py-1">
                            <select value={r.entityKey} onChange={(e) => setRow(r.key, { entityKey: e.target.value as ImportRow["entityKey"], entityGuessed: false })} className={`rounded border px-1.5 py-1 ${r.entityGuessed ? "border-[#8a5212]/50 bg-[#f8eedd]" : "border-ink/15"}`} aria-label="Entity">
                              {data.entities.map((e) => (
                                <option key={e.id} value={e.key}>
                                  {e.name}
                                </option>
                              ))}
                            </select>
                            {!entityByKey(r.entityKey) ? <Tag tone="warn">Unknown entity</Tag> : null}
                          </td>
                          <td className="px-2 py-1">
                            <select value={r.direction} onChange={(e) => setRow(r.key, { direction: e.target.value as "in" | "out" })} className="rounded border border-ink/15 px-1.5 py-1" aria-label="In or out">
                              <option value="in">In</option>
                              <option value="out">Out</option>
                            </select>
                          </td>
                          <td className="w-32 px-2 py-1">
                            <MoneyInput value={r.amountCents} onChange={(c) => setRow(r.key, { amountCents: c ?? 0 })} label="Amount" />
                          </td>
                          <td className="w-40 px-2 py-1">
                            <DateInput value={r.date} min={`${r.month}-01`} max={lastOfMonth(`${r.month}-01`)} onChange={(d) => setRow(r.key, { date: d, certainty: d ? "expected" : "uncertain" })} label="Date" className="!px-2 !py-1" />
                          </td>
                          <td className="px-2 py-1 pr-5 text-[0.74rem]">
                            <span className="flex flex-wrap gap-1">
                              {r.when ? <span className="text-ink-soft">Sheet: “{r.when}”</span> : null}
                              {!r.date ? <Tag>Unscheduled</Tag> : r.certainty === "uncertain" ? <Tag tone="warn">Uncertain day</Tag> : null}
                              {r.flags.map((f) => (
                                <Tag key={f} tone="warn">
                                  {f}
                                </Tag>
                              ))}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            {!rows.length ? <p className="px-5 py-6 text-center text-[0.84rem] text-ink-soft">Choose at least one month above.</p> : null}
          </section>

          <section className="sticky bottom-3 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-ink/15 bg-white px-5 py-3 shadow-lg">
            <span className="text-[0.84rem] tabular-nums">
              {included.length} rows · <span className="text-[#2c6447]">+{money(totals.in, true)}</span> in · <span className="text-[#8a2333]">−{money(totals.out, true)}</span> out
            </span>
            {overlapping.length ? (
              <label className="flex items-center gap-2 text-[0.8rem] text-[#8a5212]">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="h-4 w-4" />
                Replace the earlier unverified import for these months ({overlapping.length} lines) — otherwise they’d be counted twice
              </label>
            ) : null}
            <span className="ml-auto flex gap-2">
              <SmallButton tone="ghost" onClick={() => setLoaded(null)}>
                Start over
              </SmallButton>
              <SmallButton tone="primary" disabled={pending || !included.length || included.some((r) => !entityByKey(r.entityKey))} onClick={commit}>
                {pending ? "Importing…" : `Import ${included.length} rows`}
              </SmallButton>
            </span>
          </section>
        </>
      )}
    </div>
  );
}

function Check({ read, sheet, ok }: { read: number; sheet: number | null; ok: boolean | null }) {
  if (sheet == null) return <span className="text-ink-soft">{money(read, true)} / no total</span>;
  return (
    <span className={ok ? "text-[#2c6447]" : "text-[#8a5212]"}>
      {money(read)} / {money(sheet, true)} {ok ? "✓" : `(${money(read - sheet, true).replace(/^\$/, "+$")})`}
    </span>
  );
}
