/**
 * Money for Finance: always whole cents (integers). Text is parsed digit by digit, never through floating point,
 * so "$1,234.56" is exactly 123456 and sums never drift.
 */

/** Parse "1,234.56", "$1,234", "-45.5", "(250.00)" into integer cents; null if it isn't an amount. */
export function parseMoney(input: string | number | null | undefined): number | null {
  if (input == null) return null;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    return parseMoney(input.toFixed(2));
  }
  let s = input.trim().replace(/[$,\s]/g, "");
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[1] === "" && (m[2] ?? "") === "")) return null;
  const whole = m[1] === "" ? 0 : Number(m[1]);
  const fracDigits = (m[2] ?? "").padEnd(3, "0");
  // Round half up on the third decimal (e.g. 0.005 → 1 cent).
  let cents = whole * 100 + Number(fracDigits.slice(0, 2)) + (Number(fracDigits[2]) >= 5 ? 1 : 0);
  if (!Number.isSafeInteger(cents)) return null;
  if (negative) cents = -cents;
  return cents;
}

/** $1,234.56 (or −$1,234.56). `whole` drops cents when they're zero. */
export function fmtMoney(cents: number, opts: { whole?: boolean; sign?: boolean } = {}) {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const c = String(abs % 100).padStart(2, "0");
  const body = opts.whole && abs % 100 === 0 ? `$${dollars}` : `$${dollars}.${c}`;
  return neg ? `−${body}` : opts.sign && cents > 0 ? `+${body}` : body;
}

/** Cents as an editable string: 123456 → "1234.56". */
export const centsToInput = (cents: number) => `${cents < 0 ? "-" : ""}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;

/** Split `total` into parts proportional to `weights`, exactly (the last part absorbs rounding). */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (sum === 0) return weights.map((_, i) => (i === weights.length - 1 ? total : 0));
  let given = 0;
  return weights.map((w, i) => {
    if (i === weights.length - 1) return total - given;
    const part = Math.trunc((total * w) / sum);
    given += part;
    return part;
  });
}
