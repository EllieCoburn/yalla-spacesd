/**
 * Reading the owner's budget workbook (exported to PDF) into Finance. Pure functions only: the PDF's text and
 * positions come in, rows to review come out. Nothing is invented: a row without a day stays unscheduled, a range
 * ("1st-3rd") takes its first day and is marked uncertain, and everything is marked imported and unverified.
 */
import { addDays, daysInMonth, weekday } from "./dates";
import { parseMoney } from "./money";
import type { Certainty } from "./types";

export type PdfText = { x: number; y: number; str: string };
export type PdfPage = { page: number; width: number; height: number; items: PdfText[] };

export type SheetRow = {
  /** "A" = the expenses page; "B" = the summary page (personal, Phoenix House, income). */
  page: "A" | "B";
  section: "expenses" | "personal" | "phoenix_house" | "income";
  name: string;
  amountCents: number | null;
  /** Which column the amount came from. */
  amountFrom: "standard" | "actual" | "note" | "second" | null;
  when: string | null;
  payment: string | null;
  autopay: string | null;
  note: string | null;
};
export type Sheet = {
  index: number;
  pages: number[];
  rows: SheetRow[];
  totals: { income: number | null; expenses: number | null; net: number | null };
};

/** Lines of text: items within 3pt vertically, sorted left to right. */
function lines(p: PdfPage) {
  const rows: { y: number; cells: PdfText[] }[] = [];
  for (const it of p.items) {
    if (!it.str.trim()) continue;
    const row = rows.find((r) => Math.abs(r.y - it.y) <= 3);
    if (row) row.cells.push(it);
    else rows.push({ y: it.y, cells: [it] });
  }
  rows.sort((a, b) => a.y - b.y);
  for (const r of rows) r.cells.sort((a, b) => a.x - b.x);
  return rows;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const ORDINAL = /^\d{1,2}(?:st|nd|rd|th)\b/i;
/** A cell that starts with an amount ("$900", "1,000", "$900 27th", "600 TBD", "$2,133 9 days…"): the amount and the rest. */
function leadMoney(str: string): { cents: number; rest: string } | null {
  const m = /^\s*(\(?-?\$?\d[\d,]*(?:\.\d+)?\)?)(?=\s|$)(.*)$/.exec(str);
  if (!m) return null;
  const cents = parseMoney(m[1]);
  return cents == null ? null : { cents, rest: clean(m[2]) };
}
const isWhen = (s: string) => ORDINAL.test(s) || /^TBD\b/i.test(s);
const blank = (): Sheet["totals"] => ({ income: null, expenses: null, net: null });

type Cols = { name: number; pay: number; auto: number; note: number };

function expenseRow(cells: PdfText[], c: Cols): SheetRow | null {
  const first = cells[0];
  if (!first || first.x > c.name || leadMoney(first.str) || isWhen(first.str)) return null;
  const name = clean(first.str);
  let amountCents: number | null = null;
  let amountFrom: SheetRow["amountFrom"] = null;
  let when: string | null = null;
  const extras: string[] = [];
  const notes: string[] = [];
  let payment: string | null = null;
  let autopay: string | null = null;
  for (const cell of cells.slice(1)) {
    const t = clean(cell.str);
    if (!t) continue;
    if (cell.x >= c.pay - 2 && cell.x < c.auto - 2) {
      payment = payment ? `${payment} ${t}` : t;
      continue;
    }
    if (cell.x >= c.auto - 2 && cell.x < c.note) {
      autopay = autopay ? `${autopay} ${t}` : t;
      continue;
    }
    const lm = leadMoney(t);
    if (cell.x >= c.note) {
      if (lm && amountCents == null) [amountCents, amountFrom] = [lm.cents, "note"];
      else notes.push(t);
      continue;
    }
    if (lm) {
      if (amountCents == null || amountFrom === "note") [amountCents, amountFrom] = [lm.cents, "standard"];
      else extras.push(t);
      if (lm.rest) {
        if (isWhen(lm.rest) && !when) when = lm.rest;
        else notes.push(lm.rest);
      }
    } else if (isWhen(t) && !when) when = t;
    else notes.push(t);
  }
  if (extras.length) notes.unshift(`Sheet also shows ${extras.join(", ")}.`);
  return { page: "A", section: "expenses", name, amountCents, amountFrom, when, payment, autopay, note: notes.join(" ") || null };
}

/**
 * Read the PDF as one stream of lines. Each monthly sheet starts at its expenses header (Standard / Processing
 * Date / Payment Type); the summary (Personal, Phoenix House, income on the right, totals) starts at its first
 * "Personal" / "Phoenix House" / "TOTAL INCOME" row, which may be on the same page or the next.
 */
export function parseBudgetPdf(pages: PdfPage[]): Sheet[] {
  const sheets: Sheet[] = [];
  let cur: Sheet | null = null;
  let mode: "expenses" | "summary" = "expenses";
  let cols: Cols = { name: 200, pay: 453, auto: 554, note: 644 };
  let section: SheetRow["section"] = "personal";
  for (const p of pages) {
    const ls = lines(p);
    // The income list's left edge on this page (summary rows only have names that far right).
    let split = Infinity;
    let pageHasSummary = mode === "summary";
    for (const l of ls) {
      const header = l.cells.some((c) => /Standard/i.test(c.str)) && l.cells.some((c) => /Processing|Payment/i.test(c.str));
      if (header) {
        const at = (re: RegExp, fb: number) => l.cells.find((c) => re.test(c.str))?.x ?? fb;
        const std = at(/Standard/i, 215);
        cols = { name: std - 20, pay: at(/Payment/i, 453), auto: at(/Autopay/i, 554), note: at(/Autopay/i, 554) + 90 };
        cur = { index: sheets.length, pages: [p.page], rows: [], totals: blank() };
        sheets.push(cur);
        mode = "expenses";
        section = "personal";
        continue;
      }
      if (!cur) continue;
      if (cur.pages[cur.pages.length - 1] !== p.page) cur.pages.push(p.page);
      const leftLabel = clean(l.cells[0]?.x <= 120 ? l.cells[0].str : "");
      if (mode === "expenses" && /^(Personal|Phoenix House|TOTAL INCOME)$/i.test(leftLabel)) mode = "summary";
      if (mode === "expenses") {
        const r = expenseRow(l.cells, cols);
        if (r) cur.rows.push(r);
        continue;
      }
      if (!pageHasSummary || split === Infinity) {
        pageHasSummary = true;
        const names = ls.filter((x) => x.y >= l.y).flatMap((x) => x.cells).filter((c) => c.x > 380 && !leadMoney(c.str) && !isWhen(c.str));
        split = names.length ? Math.min(...names.map((c) => c.x)) - 4 : Infinity;
      }
      const left = l.cells.filter((c) => c.x < split);
      const right = l.cells.filter((c) => c.x >= split);
      if (left.length) {
        const nameCells = left.filter((c) => !leadMoney(c.str) && !isWhen(c.str));
        const name = clean(nameCells.map((c) => c.str).join(" "));
        const moneyCell = left.map((c) => leadMoney(c.str)).find(Boolean) ?? null;
        const whenCell = left.find((c) => isWhen(c.str))?.str ?? (moneyCell?.rest && isWhen(moneyCell.rest) ? moneyCell.rest : null);
        const amt = moneyCell?.cents ?? null;
        if (/^TOTAL INCOME/i.test(name)) cur.totals.income = amt;
        else if (/^Total monthly expenses/i.test(name)) cur.totals.expenses = amt;
        else if (/^Net Monthly Income/i.test(name)) cur.totals.net = amt;
        else if (/^Phoenix House$/i.test(name) && amt == null) section = "phoenix_house";
        else if (name) {
          const sec: SheetRow["section"] = /^Personal$/i.test(name) ? "personal" : section;
          const rest = moneyCell?.rest && !isWhen(moneyCell.rest) ? moneyCell.rest : null;
          cur.rows.push({ page: "B", section: sec, name, amountCents: amt, amountFrom: amt == null ? null : "standard", when: whenCell ? clean(whenCell) : null, payment: null, autopay: null, note: rest });
        }
      }
      if (right.length) {
        const name = clean(right.filter((c) => !leadMoney(c.str)).map((c) => c.str).join(" "));
        const lm = right.map((c) => leadMoney(c.str)).find(Boolean) ?? null;
        if (name || lm)
          cur.rows.push({ page: "B", section: "income", name: name || "Unlabelled income", amountCents: lm?.cents ?? null, amountFrom: lm ? "standard" : null, when: null, payment: null, autopay: null, note: [name ? null : "No name in the sheet.", lm?.rest || null].filter(Boolean).join(" ") || null });
      }
    }
  }
  return sheets;
}

/* ───────────── Dates as written in the sheet ───────────── */

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * "4th" → the 4th; "1st-3rd" / "1st or 2nd" → the 1st, uncertain; "2nd Friday" → that Friday; "TBD" or blank →
 * no date. A day the month doesn't have ("30th" in February) becomes its last day, flagged.
 */
export function resolveWhen(when: string | null, month: string): { date: string | null; certainty: Certainty; flag: string | null } {
  const t = (when ?? "").trim();
  if (!t || /^TBD$/i.test(t)) return { date: null, certainty: "uncertain", flag: null };
  const [y, m] = month.split("-").map(Number);
  const nth = /^(\d{1,2})(?:st|nd|rd|th)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(t);
  if (nth) {
    const want = DAYS.indexOf(nth[2].toLowerCase());
    let d = `${month}-01`;
    while (weekday(d) !== want) d = addDays(d, 1);
    d = addDays(d, (Number(nth[1]) - 1) * 7);
    if (d.slice(0, 7) !== month) return { date: null, certainty: "uncertain", flag: `There’s no ${t} this month.` };
    return { date: d, certainty: "expected", flag: null };
  }
  const day = /^(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(t);
  if (!day) return { date: null, certainty: "uncertain", flag: `Couldn’t read the date “${t}”.` };
  let n = Number(day[1]);
  let flag: string | null = null;
  const last = daysInMonth(y, m);
  if (n < 1) return { date: null, certainty: "uncertain", flag: `Couldn’t read the date “${t}”.` };
  if (n > last) {
    flag = `The sheet says the ${n}th; this month ends on the ${last}th.`;
    n = last;
  }
  const loose = t.length > day[0].length; // "1st-3rd", "1st or 2nd", "1st-4th (asap)"
  return { date: `${month}-${String(n).padStart(2, "0")}`, certainty: loose ? "uncertain" : "expected", flag };
}

/* ───────────── Review rows ───────────── */

export type EntityKey = "personal" | "phoenix_house" | "yalla";
export type ImportRow = {
  key: string;
  sheet: number;
  /** yyyy-mm */
  month: string;
  include: boolean;
  entityKey: EntityKey;
  entityGuessed: boolean;
  direction: "in" | "out";
  name: string;
  amountCents: number;
  date: string | null;
  certainty: Certainty;
  when: string | null;
  categoryId: string | null;
  notes: string | null;
  flags: string[];
};

function entityFor(r: SheetRow): { key: EntityKey; guessed: boolean } {
  if (r.section === "personal") return { key: "personal", guessed: false };
  if (r.section === "phoenix_house") return { key: "phoenix_house", guessed: false };
  if (r.section === "expenses") return /\bPH\b|phoenix/i.test(r.name) ? { key: "phoenix_house", guessed: false } : { key: "yalla", guessed: false };
  if (/\bPH\b|phoenix/i.test(r.name)) return { key: "phoenix_house", guessed: false };
  if (/yalla|drop-?ins?/i.test(r.name)) return { key: "yalla", guessed: false };
  if (/doula|gerber/i.test(r.name)) return { key: "personal", guessed: true };
  return { key: "phoenix_house", guessed: true };
}

function categoryFor(r: SheetRow): string | null {
  const n = r.name;
  if (r.section === "income") return /doula|gerber/i.test(n) ? "fin-cat-income" : "fin-cat-tuition";
  if (r.section === "personal") return "fin-cat-household";
  if (/loan|parafin|cardiff|upstart/i.test(n)) return "fin-cat-loan";
  if (/payroll|founder|human interest|health insurance|worker'?s comp|gusto|mariia/i.test(n)) return "fin-cat-payroll";
  if (/^rent|sdg&e|stg&e|water|internet|edco|parking/i.test(n)) return "fin-cat-rent";
  if (/costco|snack|supplies|material/i.test(n)) return "fin-cat-variable";
  if (/contingency/i.test(n)) return "fin-cat-other";
  return "fin-cat-operating";
}

/** Sheet k's month, counting from `firstMonth` (yyyy-mm) for sheet 0. */
export function sheetMonth(firstMonth: string, index: number) {
  const [y, m] = firstMonth.split("-").map(Number);
  const t = y * 12 + (m - 1) + index;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export function reviewRows(sheets: Sheet[], firstMonth: string, months: string[]): ImportRow[] {
  const out: ImportRow[] = [];
  for (const s of sheets) {
    const month = sheetMonth(firstMonth, s.index);
    if (!months.includes(month)) continue;
    s.rows.forEach((r, k) => {
      const e = entityFor(r);
      const direction = r.section === "income" ? "in" : "out";
      const w = direction === "out" ? resolveWhen(r.when, month) : { date: null, certainty: "uncertain" as Certainty, flag: null };
      const flags: string[] = [];
      if (r.amountCents == null) flags.push("No amount in the sheet.");
      if (r.amountFrom === "note") flags.push("Amount taken from the notes column.");
      if (r.amountFrom === "actual") flags.push("Amount taken from the Actual column.");
      if (e.guessed) flags.push("Entity guessed — confirm.");
      if (w.flag) flags.push(w.flag);
      const noteBits = [
        r.when && w.certainty === "uncertain" && w.date ? `Sheet date: “${r.when}”.` : null,
        r.payment ? `Paid by ${r.payment}${r.autopay ? ` (autopay: ${r.autopay})` : ""}.` : null,
        r.note ? `Sheet note: ${r.note}` : null,
      ].filter(Boolean);
      out.push({
        key: `${s.index}:${k}`,
        sheet: s.index,
        month,
        include: r.amountCents != null && r.amountCents > 0,
        entityKey: e.key,
        entityGuessed: e.guessed,
        direction,
        name: r.name,
        amountCents: r.amountCents ?? 0,
        date: w.date,
        certainty: w.certainty,
        when: r.when,
        categoryId: categoryFor(r),
        notes: noteBits.join(" ") || null,
        flags,
      });
    });
  }
  return out;
}

/** Each sheet's parsed sums beside the totals the sheet itself shows. */
export function sheetChecks(sheets: Sheet[], firstMonth: string) {
  return sheets.map((s) => {
    const income = s.rows.filter((r) => r.section === "income").reduce((a, r) => a + (r.amountCents ?? 0), 0);
    const expenses = s.rows.filter((r) => r.section !== "income").reduce((a, r) => a + (r.amountCents ?? 0), 0);
    return {
      sheet: s.index,
      month: sheetMonth(firstMonth, s.index),
      pages: s.pages,
      rows: s.rows.length,
      income,
      expenses,
      sheetIncome: s.totals.income,
      sheetExpenses: s.totals.expenses,
      sheetNet: s.totals.net,
      // The sheet shows whole dollars, so a difference under $1 is rounding.
      incomeMatches: s.totals.income == null ? null : Math.abs(s.totals.income - income) < 100,
      expensesMatch: s.totals.expenses == null ? null : Math.abs(s.totals.expenses - expenses) < 100,
    };
  });
}

/* ───────────── Pasted rows (from a spreadsheet) ───────────── */

/** A category for a row, from its name (same guesses as the PDF import). */
export function guessCategory(name: string, direction: "in" | "out", entityKey: EntityKey) {
  return categoryFor({ page: "B", section: direction === "in" ? "income" : entityKey === "personal" ? "personal" : "expenses", name, amountCents: null, amountFrom: null, when: null, payment: null, autopay: null, note: null });
}

/**
 * Tab- or comma-separated rows copied from a spreadsheet: Name, Amount, Date (day like "4th", or 2026-12-04, or
 * blank), In/Out, Entity (Personal / Phoenix House / Yalla), and optionally Month (2027-01, for rows without a full
 * date) and Notes. A header row is skipped.
 */
export function parsePasted(text: string, month: string): ImportRow[] {
  const out: ImportRow[] = [];
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((line, k) => {
      const cells = (line.includes("\t") ? line.split("\t") : splitCsv(line)).map((c) => c.trim());
      const [name, amount, when, dir, ent, monthCell, noteCell] = cells;
      const rowMonth = /^\d{4}-\d{2}$/.test(monthCell ?? "") ? monthCell! : month;
      if (!name || /^name$/i.test(name)) return;
      const cents = parseMoney((amount ?? "").replace(/TBD/i, ""));
      const direction: "in" | "out" = /^(in|income|deposit)/i.test(dir ?? "") ? "in" : "out";
      const entityKey: EntityKey = /personal/i.test(ent ?? "") ? "personal" : /phoenix|^ph$/i.test(ent ?? "") ? "phoenix_house" : "yalla";
      const iso = /^\d{4}-\d{2}-\d{2}$/.test(when ?? "") ? when! : null;
      const w = iso ? { date: iso, certainty: "expected" as Certainty, flag: null } : resolveWhen(when ?? null, rowMonth);
      const flags = [cents == null ? "No amount." : null, !ent ? "No entity given — Yalla assumed." : null, w.flag].filter((f): f is string => !!f);
      out.push({
        key: `paste:${k}`,
        sheet: 0,
        month: (w.date ?? `${rowMonth}-01`).slice(0, 7),
        include: cents != null && cents > 0,
        entityKey,
        entityGuessed: !ent,
        direction,
        name,
        amountCents: Math.abs(cents ?? 0),
        date: w.date,
        certainty: w.certainty,
        when: when || null,
        categoryId: guessCategory(name, direction, entityKey),
        notes: [when && w.certainty === "uncertain" && w.date ? `Sheet date: “${when}”.` : null, noteCell?.trim() || null].filter(Boolean).join(" ") || null,
        flags,
      });
    });
  return out;
}

function splitCsv(line: string) {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === "," && !q) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
