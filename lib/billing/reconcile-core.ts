/**
 * The cancellation engine's arithmetic: pure functions over a booking's items and invoice lines (no database).
 *
 * Every cancellation, late cancellation, no-show and exception re-prices the whole booking from its original
 * (historical) invoice lines and each item's outcome, then compares that with what the family has paid:
 *
 *   wallet credit = what was collected − what is still legitimately owed afterwards
 *
 * Because "owed afterwards" depends only on each item's final outcome, the result is the same whatever order the
 * cancellations happen in, and running it twice returns nothing the second time.
 *
 * Outcomes:
 * - attending: still booked (or attended). Pays its reconciled price.
 * - forfeited: a late cancellation or no-show. Nothing comes back: its group still pays what it would have, and an
 *   attending sibling is charged as the only child, so the forfeited item keeps the rest.
 * - released: cancelled in time (or approved as an exception). Costs nothing.
 * - yalla / review / frozen: left exactly as they are (Yalla's own offer, an admin decision, or an item cancelled
 *   before this engine existed). They still count as booked for sibling pricing, so nobody else is affected.
 * - gone: an item moved to another session. Its price history follows the new item.
 *
 * Discounts (lib/billing/discount-types.ts): sibling discounts and the After Hours family rate are conditional and
 * re-run on who is still booked. Everything else (coupons, Circle member savings, admin discounts and corrections)
 * keeps the share it had. Money is integer cents throughout and every split hands its remainder out deterministically.
 */
import { familyRateTotal } from "@/lib/booking/family-rate";

export type Outcome = "attending" | "forfeited" | "released" | "yalla" | "review" | "frozen" | "gone";

export type CoreItem = {
  id: string;
  childId: string | null;
  childName: string;
  programId: string;
  /** Sibling discounts apply to this program (per-child pricing, not the family rate). */
  siblingEligible: boolean;
  /** An After Hours item, priced with the family rate. */
  familyRate: boolean;
  /** "Program · Fri, Jan 15", as the family-rate line names its evening. */
  familyRateLabel?: string;
  localDate: string;
  priceCents: number | null;
  movedFromItemId: string | null;
  status: string;
  attendance: string;
  financialOutcome: string | null;
};

export type CoreLine = {
  id: string;
  invoiceId: string;
  kind: string;
  amountCents: number;
  bookingItemId: string | null;
  discountType: string | null;
  description: string;
  reconciliationId: string | null;
};

export type ItemResult = {
  itemId: string;
  /** The item the money belongs to now (a moved item's successor). */
  outcome: Outcome;
  /** What this item costs now, per the invoice lines (every line shared out, so these add up to the invoice). */
  currentCents: number;
  /** What it should cost after this change. */
  finalCents: number;
  /** Its original charges (price and extras). */
  chargeCents: number;
  /** Conditional discounts on it now and afterwards (negative). */
  siblingBeforeCents: number;
  siblingAfterCents: number;
  familyRateBeforeCents: number;
  familyRateAfterCents: number;
};

export type CorePlan = {
  items: ItemResult[];
  owedBeforeCents: number;
  owedAfterCents: number;
  collectedCents: number;
  creditCents: number;
  reviewReasons: string[];
};

/* ── Line roles ── */

const REFUND_ADJUSTMENT = "Refund adjustment";

/** How a line takes part in re-pricing. */
export function lineRole(l: Pick<CoreLine, "kind" | "description" | "discountType" | "reconciliationId">): "settlement" | "sibling" | "family_rate" | "preserved" {
  if (l.reconciliationId || l.discountType === "reconciliation") return "settlement";
  if (l.kind === "adjustment" && l.description.startsWith(REFUND_ADJUSTMENT)) return "settlement";
  if (l.kind === "discount" && (l.discountType === "sibling" || (!l.discountType && l.description.startsWith("Sibling discount (")))) return "sibling";
  if (l.kind === "discount" && (l.discountType === "family_rate" || (!l.discountType && l.description.startsWith("Family rate · ")))) return "family_rate";
  return "preserved";
}

/** The sibling percentage written on the original discount line ("Sibling discount (10%) · Mila"). */
export function siblingPercent(description: string): number | null {
  const m = /\((\d+(?:\.\d+)?)%\)/.exec(description);
  return m ? Number(m[1]) : null;
}

/** Split `amount` over weighted targets, in id order, the remainder to the last one. Weights of zero split evenly. */
export function split(amount: number, targets: { id: string; weight: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!targets.length) return out;
  const ordered = [...targets].sort((a, b) => a.id.localeCompare(b.id));
  const total = ordered.reduce((s, t) => s + Math.max(0, t.weight), 0);
  let given = 0;
  ordered.forEach((t, i) => {
    const part = i === ordered.length - 1 ? amount - given : total > 0 ? Math.round((amount * Math.max(0, t.weight)) / total) : Math.trunc(amount / ordered.length);
    given += part;
    out.set(t.id, (out.get(t.id) ?? 0) + part);
  });
  return out;
}

/* ── Outcomes ── */

const SETTLED = new Set(["released", "forfeited", "yalla", "review"]);

export function outcomeOf(item: CoreItem, hasSuccessor: boolean): Outcome {
  if (hasSuccessor) return "gone";
  if (item.financialOutcome && SETTLED.has(item.financialOutcome)) return item.financialOutcome as Outcome;
  // Settled by an admin from the review queue: its money stays exactly as the admin left it.
  if (item.financialOutcome === "settled") return "frozen";
  if (item.status === "confirmed" || item.status === "held") {
    if (item.attendance === "excused") return "released";
    if (item.attendance === "absent" || item.attendance === "no_show") return "forfeited";
    return "attending";
  }
  // Cancelled (or moved) before this engine: its money stays exactly as it was settled then.
  return "frozen";
}

/* ── The plan ── */

export function planReconciliation(input: {
  items: CoreItem[];
  lines: CoreLine[];
  /** Successful payments less every refund (pending or done), across the booking's invoices. */
  collectedCents: number;
  /** New outcomes for the items this change touches. */
  changes: Map<string, Outcome>;
}): CorePlan {
  const reasons = new Set<string>();
  const byId = new Map(input.items.map((i) => [i.id, i]));
  const successor = new Map<string, string>();
  for (const i of input.items) if (i.movedFromItemId && byId.has(i.movedFromItemId)) successor.set(i.movedFromItemId, i.id);
  const ownerOf = (id: string) => {
    let cur = id;
    for (let n = 0; successor.has(cur) && n < 50; n++) cur = successor.get(cur)!;
    return cur;
  };

  const before = new Map<string, Outcome>();
  const after = new Map<string, Outcome>();
  for (const i of input.items) {
    const o = outcomeOf(i, successor.has(i.id));
    before.set(i.id, o);
    after.set(i.id, input.changes.get(i.id) ?? o);
  }

  // Each item's original charges (its own lines plus those of the items it replaced).
  const charge = new Map<string, number>(input.items.map((i) => [i.id, 0]));
  for (const l of input.lines)
    if ((l.kind === "charge" || l.kind === "fee") && l.bookingItemId && byId.has(l.bookingItemId)) {
      const o = ownerOf(l.bookingItemId);
      charge.set(o, (charge.get(o) ?? 0) + l.amountCents);
    }
  const live = input.items.filter((i) => before.get(i.id) !== "gone");
  const chargeTargets = live.filter((i) => (charge.get(i.id) ?? 0) > 0).map((i) => ({ id: i.id, weight: charge.get(i.id)! }));

  // Every line is shared out to items, so the items always add up to the invoices.
  type Bucket = { preserved: number; sibling: number; familyRate: number; settlement: number };
  const share = new Map<string, Bucket>(input.items.map((i) => [i.id, { preserved: 0, sibling: 0, familyRate: 0, settlement: 0 }]));
  const add = (id: string, role: keyof Bucket, cents: number) => {
    share.get(id)![role] += cents;
  };
  let unplaced = 0;
  // Money moved between two of the booking's own invoices nets to zero: it belongs to no item.
  const lines = input.lines.filter((l) => l.discountType !== "transfer");
  for (const l of lines) {
    const role = lineRole(l);
    const key: keyof Bucket = role === "family_rate" ? "familyRate" : role;
    if (l.bookingItemId && byId.has(l.bookingItemId)) {
      add(ownerOf(l.bookingItemId), key, l.amountCents);
      continue;
    }
    let targets = chargeTargets;
    if (role === "family_rate") {
      const evening = live.filter((i) => i.familyRate && i.familyRateLabel && l.description.includes(i.familyRateLabel));
      const pool = evening.length ? evening : live.filter((i) => i.familyRate);
      targets = pool.map((i) => ({ id: i.id, weight: i.priceCents ?? 0 }));
    } else if (role === "settlement") {
      // A refund that reduced what was owed without naming an item belongs to the items cancelled then.
      const cancelled = live.filter((i) => before.get(i.id) === "frozen" && (charge.get(i.id) ?? 0) > 0);
      if (cancelled.length) targets = cancelled.map((i) => ({ id: i.id, weight: charge.get(i.id)! }));
    }
    if (!targets.length) {
      unplaced += l.amountCents;
      continue;
    }
    for (const [id, cents] of split(l.amountCents, targets)) add(id, key, cents);
  }
  if (unplaced) reasons.add("Some invoice lines aren’t tied to any booked child, so the booking can’t be re-priced automatically.");

  const current = (id: string) => {
    const b = share.get(id)!;
    return b.preserved + b.sibling + b.familyRate + b.settlement;
  };
  const base = (id: string) => share.get(id)!.preserved;

  const finals = new Map<string, number>();
  const sibAfter = new Map<string, number>();
  const frAfter = new Map<string, number>();
  const changed = (id: string) => before.get(id) !== after.get(id);

  // Items in a conditional group are priced by the group; everything else on its own.
  const grouped = new Set<string>();

  /* Sibling groups: the same program on the same day. */
  const sibGroups = new Map<string, CoreItem[]>();
  for (const i of live)
    if (i.childId && i.siblingEligible && !i.familyRate) {
      const k = `${i.programId}|${i.localDate}`;
      sibGroups.set(k, [...(sibGroups.get(k) ?? []), i]);
    }
  for (const group of sibGroups.values()) {
    const discountNow = group.reduce((s, i) => s + share.get(i.id)!.sibling, 0);
    if (!discountNow) continue; // no sibling discount was given here: nothing conditional to re-run
    const affected = group.some((i) => changed(i.id));
    const lines = input.lines.filter((l) => lineRole(l) === "sibling" && l.bookingItemId && group.some((g) => g.id === ownerOf(l.bookingItemId!)));
    const rates = [...new Set(lines.map((l) => siblingPercent(l.description)))];
    const unpriced = group.some((i) => i.priceCents == null || (charge.get(i.id) ?? 0) <= 0);
    if (rates.length !== 1 || rates[0] == null || unpriced) {
      if (affected) reasons.add(unpriced ? "A child in this sibling group has no recorded price, so the discount can’t be worked out." : "The sibling discount on this booking can’t be read from its invoice.");
      continue;
    }
    const pct = rates[0];
    const disc = (i: CoreItem) => Math.round(((i.priceCents ?? 0) * pct) / 100);
    for (const i of group) grouped.add(i.id);
    const A = group.filter((i) => after.get(i.id) === "attending");
    const F = group.filter((i) => after.get(i.id) === "forfeited");
    // The full-price child: the highest price; then one already paying full price; then a stable order.
    const firstOf = (set: CoreItem[]) =>
      [...set].sort((a, b) => (b.priceCents ?? 0) - (a.priceCents ?? 0) || Number(share.get(a.id)!.sibling !== 0) - Number(share.get(b.id)!.sibling !== 0) || a.id.localeCompare(b.id))[0];
    const P = (set: CoreItem[]) => {
      if (!set.length) return 0;
      const first = firstOf(set);
      return set.reduce((s, i) => s + base(i.id) - (i.id === first.id ? 0 : disc(i)), 0);
    };
    // Still-booked children (and those Yalla or an admin is settling) price each other. Children cancelled before
    // this engine no longer count.
    const neutral = group.filter((i) => ["attending", "yalla", "review"].includes(after.get(i.id)!));
    const firstN = neutral.length ? firstOf(neutral) : null;
    for (const i of A) {
      const d = i.id === firstN?.id ? 0 : -disc(i);
      sibAfter.set(i.id, d);
      finals.set(i.id, base(i.id) + d + share.get(i.id)!.familyRate);
    }
    // Forfeited children keep the payment: the group still pays what it would have with them.
    if (F.length) {
      const total = P([...neutral, ...F]) - P(neutral);
      const order = [...F].sort((a, b) => (b.priceCents ?? 0) - (a.priceCents ?? 0) || a.id.localeCompare(b.id));
      const lead = neutral.length ? null : order[0];
      let given = 0;
      for (const f of order) {
        const d = f.id === lead?.id ? 0 : -disc(f);
        sibAfter.set(f.id, d);
        finals.set(f.id, base(f.id) + d + share.get(f.id)!.familyRate);
        given += base(f.id) + d;
      }
      finals.set(order[0].id, finals.get(order[0].id)! + (total - given));
      sibAfter.set(order[0].id, sibAfter.get(order[0].id)! + (total - given));
    }
  }

  /* After Hours: siblings on the same evening share the family rate. */
  const frGroups = new Map<string, CoreItem[]>();
  for (const i of live)
    if (i.childId && i.familyRate && i.priceCents != null) {
      const k = `${i.programId}|${i.localDate}`;
      frGroups.set(k, [...(frGroups.get(k) ?? []), i]);
    }
  for (const group of frGroups.values()) {
    const savingNow = group.reduce((s, i) => s + share.get(i.id)!.familyRate, 0);
    if (!savingNow) continue;
    const affected = group.some((i) => changed(i.id));
    const original = group.reduce((s, i) => s + (i.priceCents ?? 0), 0) - familyRateTotal(group.map((i) => i.priceCents ?? 0));
    if (-savingNow !== original) {
      if (affected) reasons.add("The family rate on this evening doesn’t match its invoice, so it can’t be re-worked automatically.");
      continue;
    }
    for (const i of group) grouped.add(i.id);
    const saving = (set: CoreItem[]) => set.reduce((s, i) => s + (i.priceCents ?? 0), 0) - familyRateTotal(set.map((i) => i.priceCents ?? 0));
    const shares = (set: CoreItem[]) => split(saving(set), set.map((i) => ({ id: i.id, weight: i.priceCents ?? 0 })));
    const A = group.filter((i) => after.get(i.id) === "attending");
    const F = group.filter((i) => after.get(i.id) === "forfeited");
    const neutral = group.filter((i) => ["attending", "yalla", "review"].includes(after.get(i.id)!));
    const nShares = shares(neutral);
    for (const i of A) {
      const d = -(nShares.get(i.id) ?? 0);
      frAfter.set(i.id, d);
      finals.set(i.id, base(i.id) + d + (sibAfter.get(i.id) ?? share.get(i.id)!.sibling));
    }
    if (F.length) {
      const all = [...neutral, ...F];
      const total = all.reduce((s, i) => s + base(i.id), 0) - saving(all) - (neutral.reduce((s, i) => s + base(i.id), 0) - saving(neutral));
      const allShares = shares(all);
      const order = [...F].sort((a, b) => (b.priceCents ?? 0) - (a.priceCents ?? 0) || a.id.localeCompare(b.id));
      let given = 0;
      for (const f of order) {
        const d = -(allShares.get(f.id) ?? 0);
        frAfter.set(f.id, d);
        finals.set(f.id, base(f.id) + d + (sibAfter.get(f.id) ?? share.get(f.id)!.sibling));
        given += base(f.id) + d;
      }
      finals.set(order[0].id, finals.get(order[0].id)! + (total - given));
      frAfter.set(order[0].id, frAfter.get(order[0].id)! + (total - given));
    }
  }

  // Everything not priced by a group.
  const items: ItemResult[] = input.items.map((i) => {
    const o = after.get(i.id)!;
    const b = share.get(i.id)!;
    let final: number;
    if (o === "released" || o === "gone") final = 0;
    else if (o === "attending" || o === "forfeited") final = finals.get(i.id) ?? b.preserved + b.sibling + b.familyRate;
    else final = current(i.id); // yalla, review, frozen: left exactly as they are
    return {
      itemId: i.id,
      outcome: o,
      currentCents: current(i.id),
      finalCents: final,
      chargeCents: charge.get(i.id) ?? 0,
      siblingBeforeCents: b.sibling,
      siblingAfterCents: o === "released" || o === "gone" ? 0 : (sibAfter.get(i.id) ?? b.sibling),
      familyRateBeforeCents: b.familyRate,
      familyRateAfterCents: o === "released" || o === "gone" ? 0 : (frAfter.get(i.id) ?? b.familyRate),
    };
  });

  const owedBefore = lines.reduce((s, l) => s + l.amountCents, 0);
  // Every line was shared out (or counted as unplaced), so the items' current costs add up to owedBefore exactly.
  const owedAfter = items.reduce((s, r) => s + r.finalCents, 0) + unplaced;
  if (owedAfter > owedBefore) reasons.add("Re-pricing would leave the family owing more than before, so an admin needs to decide.");
  // Only what this change frees up comes back: never money that was never collected, and never an older overpayment.
  const credit = Math.max(0, Math.min(input.collectedCents, owedBefore) - owedAfter);
  return { items, owedBeforeCents: owedBefore, owedAfterCents: owedAfter, collectedCents: input.collectedCents, creditCents: credit, reviewReasons: [...reasons] };
}
