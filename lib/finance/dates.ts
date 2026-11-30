/** Calendar dates for Finance as "yyyy-mm-dd" strings (San Diego business dates; no time zones involved). */

const toUTC = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day);
};
const fromUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (d: string, n: number) => fromUTC(toUTC(d) + n * 86_400_000);
export const daysBetween = (a: string, b: string) => Math.round((toUTC(b) - toUTC(a)) / 86_400_000);
export const weekday = (d: string) => new Date(toUTC(d)).getUTCDay();
export const monthKey = (d: string) => d.slice(0, 7);
export const firstOfMonth = (d: string) => `${d.slice(0, 7)}-01`;
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const lastOfMonth = (d: string) => {
  const [y, m] = d.split("-").map(Number);
  return `${d.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
};
/** The same day `n` months later; a day past the month's end becomes its last day (31 → Feb 28). */
export function addMonths(d: string, n: number, day = Number(d.slice(8, 10))) {
  const [y, m] = d.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const dd = Math.min(day, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}
/** Today's date in San Diego. */
export const todayPacific = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

/** Each date from `from` to `to`, inclusive. */
export function eachDay(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Tue, Dec 4" / "Dec 4" / "December 2026". */
export function fmtDay(d: string, style: "short" | "day" | "month" = "short") {
  const [y, m, day] = d.split("-").map(Number);
  if (style === "month") return `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1]} ${y}`;
  if (style === "day") return `${MONTHS[m - 1]} ${day}`;
  return `${DAYS[weekday(d)]}, ${MONTHS[m - 1]} ${day}`;
}
