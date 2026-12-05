/**
 * The one cancellation and refund service. Every way a booked child stops attending goes through here: a family
 * cancelling in the portal, staff cancelling (in time, late, as a courtesy, or because Yalla cancelled), a no-show,
 * an approved exception, and a corrected attendance mark.
 *
 * It re-prices the booking from its historical invoice lines (lib/billing/reconcile-core.ts), writes the difference
 * onto the invoice as labelled adjustment lines, returns what the family is owed to their Yalla Wallet, and records
 * the full before-and-after. All of it happens in one database transaction under a lock on the booking, and a
 * repeated request (same idempotency key) returns the first result instead of crediting again.
 *
 * When the history isn't enough to be sure (an older booking, a disputed payment, a result that would raise what's
 * owed), nothing is credited: the spots are still released, the run is saved as "needs review", and an admin
 * settles it from Billing → Cancellation reviews.
 */
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { bookingItems, bookingReconciliations, bookings, children, invoiceLines, invoices, payments, programs, refunds, sessions } from "@/lib/db/schema";
import { planReconciliation, type CoreItem, type CoreLine, type ItemResult, type Outcome } from "@/lib/billing/reconcile-core";
import { FAMILY_RATE } from "@/lib/booking/family-rate";
import { childDay } from "@/lib/booking/addons";
import { lockFamily } from "@/lib/circle/wallet";
import { recordWalletCredit } from "@/lib/circle/credit-notice";
import { fmtDate, fmtTime } from "@/lib/time";
import { refreshInvoiceStatus, usd } from "./billing";
import { lockSessions } from "./capacity";

export type ChangeOutcome = "released" | "forfeited" | "yalla" | "attending";
export type ReconcileChange = { itemId: string; outcome: ChangeOutcome };
export type RunKind = "cancel" | "no_show" | "exception" | "attendance" | "review_resolution";

/** One line of a cancellation preview, in family words. */
export type PreviewItem = {
  itemId: string;
  child: string;
  /** "Yalla Flex · Monday, January 11" */
  label: string;
  /** "Full day · 8:30am–4:30pm" */
  time: string;
  outcome: Outcome;
  changed: boolean;
  beforeCents: number;
  afterCents: number;
  /** Change to this child's sibling discount or family rate (positive: the discount is smaller). */
  discountChangeCents: number;
};

export type ReconcilePreview = {
  bookingId: string;
  familyId: string;
  reference: string;
  creditCents: number;
  /** What the family keeps paying for a late cancellation or no-show in this change. */
  retainedCents: number;
  owedBeforeCents: number;
  owedAfterCents: number;
  collectedCents: number;
  review: boolean;
  reviewReasons: string[];
  items: PreviewItem[];
  /** The plain-language explanation shown to the family and kept with the wallet credit. */
  familySummary: string;
};

/* ── Loading a booking ── */

async function load(db: Executor, bookingId: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b) throw new OpsError("not_found", "Booking not found.");
  const rows = await db
    .select({ item: bookingItems, session: sessions, program: programs, child: children })
    .from(bookingItems)
    .innerJoin(sessions, eq(sessions.id, bookingItems.sessionId))
    .innerJoin(programs, eq(programs.id, sessions.programId))
    .leftJoin(children, eq(children.id, bookingItems.childId))
    .where(eq(bookingItems.bookingId, bookingId))
    .orderBy(asc(sessions.startsAt), asc(bookingItems.id));
  const invs = await db.select().from(invoices).where(and(eq(invoices.bookingId, bookingId), ne(invoices.status, "void")));
  const invIds = invs.map((i) => i.id);
  const lines = invIds.length ? await db.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, invIds)).orderBy(asc(invoiceLines.createdAt), asc(invoiceLines.id)) : [];
  const pays = invIds.length ? await db.select().from(payments).where(and(inArray(payments.invoiceId, invIds), eq(payments.status, "succeeded"))) : [];
  const [{ back }] = invIds.length
    ? await db
        .select({ back: sql<number>`coalesce(sum(${refunds.amountCents}), 0)::int` })
        .from(refunds)
        .where(and(inArray(refunds.invoiceId, invIds), inArray(refunds.status, ["succeeded", "pending"])))
    : [{ back: 0 }];
  const collected = pays.reduce((s, p) => s + p.amountCents, 0) - back;
  return { booking: b, rows, invoices: invs, lines, payments: pays, collected };
}
type Loaded = Awaited<ReturnType<typeof load>>;

const childName = (r: Loaded["rows"][number]) => (r.child ? r.child.preferredName || r.child.firstName : "Your booking");
const familyRateLabel = (r: Loaded["rows"][number]) => `${r.program.name} · ${fmtDate(r.session.localDate, "EEE, MMM d")}`;

function coreItems(rows: Loaded["rows"]): CoreItem[] {
  return rows.map((r) => ({
    id: r.item.id,
    childId: r.item.childId,
    childName: childName(r),
    programId: r.program.id,
    siblingEligible: r.program.bookingUnit === "per_child" && r.program.kind !== FAMILY_RATE.kind,
    familyRate: r.program.kind === FAMILY_RATE.kind,
    familyRateLabel: familyRateLabel(r),
    localDate: r.session.localDate,
    priceCents: r.item.priceCents,
    movedFromItemId: r.item.movedFromItemId,
    status: r.item.status,
    attendance: r.item.attendance,
    financialOutcome: r.item.financialOutcome,
  }));
}

function coreLines(lines: Loaded["lines"]): CoreLine[] {
  return lines.map((l) => ({ id: l.id, invoiceId: l.invoiceId, kind: l.kind, amountCents: l.amountCents, bookingItemId: l.bookingItemId, discountType: l.discountType, description: l.description, reconciliationId: l.reconciliationId }));
}

/* ── Planning ── */

function plan(data: Loaded, changes: ReconcileChange[]) {
  const ids = new Set(data.rows.map((r) => r.item.id));
  for (const c of changes) if (!ids.has(c.itemId)) throw new OpsError("not_found", "That booking item isn’t part of this booking.");
  const core = planReconciliation({
    items: coreItems(data.rows),
    lines: coreLines(data.lines),
    collectedCents: data.collected,
    changes: new Map(changes.map((c) => [c.itemId, c.outcome as Outcome])),
  });
  const reasons = [...core.reviewReasons];
  const touched = new Set(changes.map((c) => c.itemId));
  // A child cancelled from a paid booking with no price record of their own (an older move, say): don't guess.
  if (data.invoices.length)
    for (const r of data.rows)
      if (touched.has(r.item.id) && (r.item.priceCents ?? 0) > 0 && (core.items.find((x) => x.itemId === r.item.id)?.chargeCents ?? 0) <= 0)
        reasons.push(`There’s no price record for ${childName(r)}’s ${r.program.name} day, so the credit can’t be worked out from history.`);
  if (data.payments.some((p) => p.disputeStatus && p.disputeStatus !== "won")) reasons.push("A payment on this booking is disputed with the card company.");
  // Tax was charged on the original discounted price: re-pricing a discount would need the tax re-worked too.
  const taxed = data.lines.some((l) => l.kind === "tax" && l.amountCents > 0);
  const discountMoves = core.items.some((x) => x.siblingAfterCents !== x.siblingBeforeCents || x.familyRateAfterCents !== x.familyRateBeforeCents);
  if (taxed && discountMoves) reasons.push("This booking was taxed, and a discount on it changes, so the tax needs to be re-worked by an admin.");
  return { core, reasons: [...new Set(reasons)] };
}

function describe(data: Loaded, core: ReturnType<typeof planReconciliation>, changes: ReconcileChange[], review: boolean): { items: PreviewItem[]; summary: string; explanation: string; retained: number } {
  const touched = new Map(changes.map((c) => [c.itemId, c.outcome]));
  const items: PreviewItem[] = core.items.map((x) => {
    const r = data.rows.find((row) => row.item.id === x.itemId)!;
    const day = childDay(r.program, r.session, r.item.addons);
    return {
      itemId: x.itemId,
      child: childName(r),
      label: `${r.session.title ?? r.program.name} · ${fmtDate(r.session.localDate, "EEEE, MMMM d")}`,
      time: `${day.label ? `${day.label} · ` : ""}${fmtTime(day.startsAt)}–${fmtTime(day.endsAt)}`,
      outcome: x.outcome,
      changed: touched.has(x.itemId),
      beforeCents: x.currentCents,
      afterCents: x.finalCents,
      discountChangeCents: x.siblingAfterCents - x.siblingBeforeCents + (x.familyRateAfterCents - x.familyRateBeforeCents),
    };
  });
  const cancelled = items.filter((i) => i.changed);
  const retained = items.filter((i) => i.changed && i.outcome === "forfeited").reduce((s, i) => s + i.afterCents, 0);
  const others = items.filter((i) => !i.changed && i.outcome === "attending" && i.discountChangeCents !== 0);
  const who = [...new Set(cancelled.map((i) => i.child))].join(" and ");
  const what = cancelled.length === 1 ? `${cancelled[0].label}` : `${cancelled.length} reservations`;
  const parts: string[] = [];
  if (review) parts.push(`The spots for ${who} are released. Our team is reviewing the payment on this booking, and we’ll let you know what returns to your Yalla Wallet.`);
  else if (core.creditCents > 0) parts.push(`${usd(core.creditCents)} returns to your Yalla Wallet for ${who}’s ${what}.`);
  else if (cancelled.some((i) => i.outcome === "forfeited")) parts.push(`Because this is outside the cancellation window, no Yalla Wallet credit applies to ${who}’s ${what}.`);
  else parts.push(`Nothing was paid for ${who}’s ${what}, so there’s nothing to return.`);
  const explanation = others.map((o) =>
      o.discountChangeCents > 0
        ? `${o.child} will still be joining us on ${o.label.split(" · ")[1]}. Since ${o.child} will attend without a sibling that day, the ${usd(o.discountChangeCents)} sibling discount no longer applies to ${o.child}’s booking.`
        : `${o.child}’s booking on ${o.label.split(" · ")[1]} now has a ${usd(-o.discountChangeCents)} sibling discount.`,
  ).join(" ");
  return { items, summary: [...parts, explanation].filter(Boolean).join(" "), explanation, retained };
}

/** What a change would do, without changing anything. The same calculation the change itself runs. */
export async function previewReconciliation(db: Executor, bookingId: string, changes: ReconcileChange[]): Promise<ReconcilePreview> {
  const data = await load(db, bookingId);
  const { core, reasons } = plan(data, changes);
  const review = reasons.length > 0;
  const d = describe(data, core, changes, review);
  return {
    bookingId,
    familyId: data.booking.familyId,
    reference: data.booking.reference,
    creditCents: review ? 0 : core.creditCents,
    retainedCents: d.retained,
    owedBeforeCents: core.owedBeforeCents,
    owedAfterCents: core.owedAfterCents,
    collectedCents: core.collectedCents,
    review,
    reviewReasons: reasons,
    items: d.items,
    familySummary: d.summary,
  };
}

/* ── Applying ── */

export type ReconcileResult = { reconciliationId: string; creditCents: number; review: boolean; duplicate: boolean; preview: ReconcilePreview; cancelledSessionIds: string[] };

/** Line text for an item whose price changes. */
/**
 * The Yalla Wallet history line for a credit: "Cancellation credit for Leo’s Camp Yalla · Monday, January 11. Includes
 * a $16.00 sibling discount adjustment to Mila’s remaining booking on Monday, January 11."
 */
export function ledgerNote(items: PreviewItem[], kind: RunKind) {
  const changed = items.filter((i) => i.changed);
  const what = changed.map((i) => `${i.child}’s ${i.label}`).join(" and ");
  const head = kind === "exception" ? `Approved credit for ${what}.` : `Cancellation credit for ${what}.`;
  const adj = items
    .filter((i) => !i.changed && i.outcome === "attending" && i.discountChangeCents > 0)
    .map((i) => `Includes a ${usd(i.discountChangeCents)} sibling discount adjustment to ${i.child}’s remaining booking on ${i.label.split(" · ")[1]}.`);
  return [head, ...adj].join(" ");
}

function lineText(p: PreviewItem, kind: RunKind) {
  const who = `${p.child} · ${p.label}`;
  if (p.outcome === "released") return `Cancelled · ${who}`;
  if (p.outcome === "forfeited") return `${kind === "no_show" ? "No-show" : "Late cancellation"} (payment kept) · ${who}`;
  if (p.discountChangeCents > 0) return `Sibling discount removed · ${who}`;
  if (p.discountChangeCents < 0) return `Sibling discount applied · ${who}`;
  return `Price updated · ${who}`;
}

/**
 * Apply a change to a booking: cancel or mark items, re-price, credit the Yalla Wallet, record it. Idempotent on
 * `idempotencyKey`. `expectedCreditCents` (the amount the person confirmed) makes it stop, changing nothing, if the
 * result has changed since the preview.
 */
export async function applyReconciliation(
  db: DB,
  actor: Actor,
  input: {
    bookingId: string;
    changes: ReconcileChange[];
    kind: RunKind;
    reason: string;
    idempotencyKey: string;
    expectedCreditCents?: number;
    /** Items whose attendance should read this afterwards (a no-show, a corrected mark). */
    attendance?: string;
    /** The opening sentence of the family's wallet-credit email, when the caller knows the context better. */
    familyReason?: string;
    now?: Date;
  },
): Promise<ReconcileResult> {
  if (!input.reason.trim()) throw new OpsError("invalid", "Give a reason.");
  if (!input.changes.length) throw new OpsError("invalid", "Choose what to change.");
  const now = input.now ?? new Date();
  const result = await db.transaction(async (tx) => {
    // One change at a time per booking (and per family's balances): a parent and an admin cancelling two siblings
    // at once come out exactly as if one had gone first. The repeat check comes after the lock, so a double click
    // waits for the first request and then finds it.
    const [locked] = await tx.select().from(bookings).where(eq(bookings.id, input.bookingId)).for("update");
    if (!locked) throw new OpsError("not_found", "Booking not found.");
    await lockFamily(tx, locked.familyId);
    const [dup] = await tx.select().from(bookingReconciliations).where(eq(bookingReconciliations.idempotencyKey, input.idempotencyKey));
    if (dup) return { dup, preview: await previewReconciliation(tx, input.bookingId, []), cancelled: [] as string[] };
    const data = await load(tx, input.bookingId);
    const { core, reasons } = plan(data, input.changes);
    const review = reasons.length > 0;
    const d = describe(data, core, input.changes, review);
    const credit = review ? 0 : core.creditCents;
    if (input.expectedCreditCents !== undefined && input.expectedCreditCents !== credit)
      throw new OpsError("amount_changed", `The amount has changed since you looked: ${usd(credit)} would now return to the Yalla Wallet. Please review and confirm again.`, { creditCents: credit });

    const [rec] = await tx
      .insert(bookingReconciliations)
      .values({
        familyId: locked.familyId,
        bookingId: locked.id,
        idempotencyKey: input.idempotencyKey,
        kind: input.kind,
        status: review ? "needs_review" : "applied",
        reason: input.reason.trim().slice(0, 1000),
        actorType: actor.type,
        actorName: actor.name,
        changes: input.changes.map((c) => ({ itemId: c.itemId, outcome: c.outcome, eligible: c.outcome === "released" })),
        snapshot: { items: core.items, preview: d.items } as unknown as Record<string, unknown>,
        collectedCents: core.collectedCents,
        owedBeforeCents: core.owedBeforeCents,
        owedAfterCents: review ? core.owedBeforeCents : core.owedAfterCents,
        creditCents: credit,
        reviewReasons: reasons,
        familySummary: d.summary,
      })
      .returning();

    // The booking records.
    const cancelledSessions: string[] = [];
    const byId = new Map(data.rows.map((r) => [r.item.id, r]));
    const toLock = input.changes.map((c) => byId.get(c.itemId)!.item.sessionId);
    await lockSessions(tx, toLock);
    for (const c of input.changes) {
      const r = byId.get(c.itemId)!;
      const active = r.item.status === "confirmed" || r.item.status === "held";
      const patch: Partial<typeof bookingItems.$inferInsert> = { financialOutcome: review && c.outcome !== "attending" ? "review" : c.outcome === "attending" ? null : c.outcome };
      if (input.kind === "cancel" && active && c.outcome !== "attending") {
        patch.status = "cancelled";
        patch.cancelledAt = now;
        if (c.outcome === "forfeited") patch.attendance = "late_cancel";
        cancelledSessions.push(r.item.sessionId);
      } else if (input.kind === "no_show" && c.outcome === "forfeited") patch.attendance = input.attendance ?? "no_show";
      else if (input.kind === "exception" && active) patch.attendance = "excused";
      else if (input.attendance && c.outcome === "attending") patch.attendance = input.attendance;
      await tx.update(bookingItems).set(patch).where(eq(bookingItems.id, c.itemId));
    }
    if (cancelledSessions.length) {
      const left = await tx
        .select({ id: bookingItems.id })
        .from(bookingItems)
        .where(and(eq(bookingItems.bookingId, locked.id), inArray(bookingItems.status, ["held", "confirmed"])));
      if (!left.length) {
        const { releaseForBooking } = await import("@/lib/circle/wallet");
        await releaseForBooking(tx, locked.id);
        await tx.update(bookings).set({ status: "cancelled", cancelledAt: now, cancelReason: input.reason, updatedAt: now }).where(eq(bookings.id, locked.id));
      } else await tx.update(bookings).set({ updatedAt: now }).where(eq(bookings.id, locked.id));
    }

    if (!review) {
      // The invoice: one labelled line per item whose price changes, on the invoice that charged it.
      const homeInvoice = (itemId: string) => {
        const chain = new Set<string>([itemId]);
        for (let cur = byId.get(itemId)?.item.movedFromItemId; cur && !chain.has(cur); cur = byId.get(cur)?.item.movedFromItemId) chain.add(cur);
        return data.lines.find((l) => (l.kind === "charge" || l.kind === "fee") && l.bookingItemId && chain.has(l.bookingItemId))?.invoiceId ?? data.invoices[0]?.id;
      };
      const adds = core.items
        .filter((x) => x.finalCents !== x.currentCents)
        .map((x) => {
          const p = d.items.find((i) => i.itemId === x.itemId)!;
          const amount = x.finalCents - x.currentCents;
          return { invoiceId: homeInvoice(x.itemId)!, kind: "adjustment", description: lineText(p, input.kind), unitCents: amount, amountCents: amount, bookingItemId: x.itemId, discountType: "reconciliation", reconciliationId: rec.id, createdBy: actor.name };
        });
      if (adds.some((a) => !a.invoiceId)) throw new OpsError("invalid", "This booking has no invoice to adjust.");
      if (adds.length) await tx.insert(invoiceLines).values(adds);

      // The Yalla Wallet: what the cancelled items were paid with comes back first (balance value to the grant it
      // came from, card payments as paid Wallet credit). Never a card refund for a family's own cancellation.
      if (credit > 0) {
        const { returnPaid } = await import("./credits");
        const lowered = core.items.filter((x: ItemResult) => x.finalCents < x.currentCents).map((x) => x.itemId);
        await returnPaid(tx as unknown as DB, actor, {
          bookingId: locked.id,
          amountCents: credit,
          key: `recon:${rec.id}`,
          reason: ledgerNote(d.items, input.kind),
          to: "wallet",
          walletEmail: false,
          reduceAmountOwed: false,
          bookingItemIds: lowered.length ? lowered : undefined,
        });
        await recordWalletCredit(tx, { familyId: locked.familyId, transactionKey: `recon:${rec.id}`, amountCents: credit, reason: input.familyReason ? [input.familyReason, d.explanation].filter(Boolean).join(" ") : d.summary });
      }
      await rebalance(tx, data.invoices.map((i) => i.id), rec.id, actor.name);
      for (const inv of data.invoices) await refreshInvoiceStatus(tx, inv.id);
    }

    const { event } = await import("./bookings");
    await event(tx, locked.id, actor, `reconciled_${input.kind}`, { reconciliationId: rec.id, credit, review, items: input.changes.length });
    await audit(tx, actor, {
      action: review ? "booking.reconcile_review" : "booking.reconcile",
      entityType: "booking",
      entityId: locked.id,
      summary: `${locked.reference}: ${input.reason.trim()}. ${review ? `Waiting for review (${reasons.join(" ")})` : `${usd(credit)} to the Yalla Wallet; now owed ${usd(core.owedAfterCents)} (was ${usd(core.owedBeforeCents)}).`}`,
    });
    return { dup: rec, preview: null, cancelled: [...new Set(cancelledSessions)], data, core, d, review, credit };
  });

  if (result.preview) {
    // A repeat of a request already handled: nothing more happens.
    return { reconciliationId: result.dup.id, creditCents: 0, review: result.dup.status === "needs_review", duplicate: true, preview: result.preview, cancelledSessionIds: [] };
  }
  // Outside the transaction: open card checkouts for the old amount close, and a freed Flex spot is offered on.
  if (result.cancelled.length) {
    const { closePendingCheckouts } = await import("./billing");
    await closePendingCheckouts(
      db,
      result.data!.invoices.map((i) => i.id),
    );
    const { nudgeWaitlist } = await import("./waitlist-chain");
    await nudgeWaitlist(db, result.cancelled);
  }
  const preview: ReconcilePreview = {
    bookingId: input.bookingId,
    familyId: result.data!.booking.familyId,
    reference: result.data!.booking.reference,
    creditCents: result.credit!,
    retainedCents: result.d!.retained,
    owedBeforeCents: result.core!.owedBeforeCents,
    owedAfterCents: result.core!.owedAfterCents,
    collectedCents: result.core!.collectedCents,
    review: result.review!,
    reviewReasons: result.dup.reviewReasons,
    items: result.d!.items,
    familySummary: result.d!.summary,
  };
  return { reconciliationId: result.dup.id, creditCents: result.credit!, review: result.review!, duplicate: false, preview, cancelledSessionIds: result.cancelled };
}

/**
 * After re-pricing, one of a booking's invoices can be overpaid while another (a later price difference, say) still
 * has a balance. The overpayment settles it, with a matching pair of lines, so no invoice shows money owed that the
 * family has in fact paid.
 */
async function rebalance(tx: Executor, invoiceIds: string[], reconciliationId: string, by: string) {
  if (invoiceIds.length < 2) return;
  const { invoiceTotals } = await import("./billing");
  const totals = await invoiceTotals(tx, invoiceIds);
  const nums = new Map((await tx.select({ id: invoices.id, number: invoices.number }).from(invoices).where(inArray(invoices.id, invoiceIds))).map((i) => [i.id, i.number]));
  const over = [...totals.values()].filter((t) => t.balance < 0).map((t) => ({ id: t.invoiceId, left: -t.balance }));
  const owing = [...totals.values()].filter((t) => t.balance > 0).map((t) => ({ id: t.invoiceId, left: t.balance }));
  for (const o of over)
    for (const w of owing) {
      const t = Math.min(o.left, w.left);
      if (t <= 0) continue;
      await tx.insert(invoiceLines).values([
        { invoiceId: o.id, kind: "adjustment", description: `Applied to invoice ${nums.get(w.id)}`, unitCents: t, amountCents: t, discountType: "transfer", reconciliationId, createdBy: by },
        { invoiceId: w.id, kind: "adjustment", description: `Paid from invoice ${nums.get(o.id)}`, unitCents: -t, amountCents: -t, discountType: "transfer", reconciliationId, createdBy: by },
      ]);
      o.left -= t;
      w.left -= t;
    }
}

/** The reconciliation history of a booking, newest first (admin booking page). */
export async function bookingReconciliationHistory(db: Executor, bookingId: string) {
  const { desc } = await import("drizzle-orm");
  return db.select().from(bookingReconciliations).where(eq(bookingReconciliations.bookingId, bookingId)).orderBy(desc(bookingReconciliations.createdAt));
}

/* ── Review queue ── */

/** Cancellations waiting for an admin, oldest first (Billing → Cancellation reviews). */
export async function reconciliationReviews(db: Executor) {
  const { families } = await import("@/lib/db/schema");
  return db
    .select({ r: bookingReconciliations, reference: bookings.reference, familyName: families.name })
    .from(bookingReconciliations)
    .innerJoin(bookings, eq(bookings.id, bookingReconciliations.bookingId))
    .innerJoin(families, eq(families.id, bookingReconciliations.familyId))
    .where(eq(bookingReconciliations.status, "needs_review"))
    .orderBy(asc(bookingReconciliations.createdAt));
}

/**
 * An admin settles a cancellation the engine couldn't be sure about.
 *
 * - "retry" runs the calculation again (after the data was fixed, a dispute closed, and so on). If it now applies, the
 *   credit goes to the Yalla Wallet as usual and the review is closed. If it still can't, the review stays open.
 * - "settle" records the admin's own amount: the items are frozen at what's on the invoice, and that amount (never
 *   more than is left to return) goes to the Yalla Wallet as a discretionary adjustment, recorded separately from
 *   policy credits.
 */
export async function resolveReconciliationReview(db: DB, actor: Actor, input: { id: string; action: "retry" | "settle"; creditCents?: number; note: string }) {
  if (!input.note.trim()) throw new OpsError("invalid", "Add a note explaining the decision.");
  const [rec] = await db.select().from(bookingReconciliations).where(eq(bookingReconciliations.id, input.id));
  if (!rec) throw new OpsError("not_found", "Review not found.");
  if (rec.status !== "needs_review") return { resolved: true, creditCents: 0 };
  const changes = rec.changes.map((c) => ({ itemId: c.itemId, outcome: c.outcome as ChangeOutcome }));
  const close = async (ex: Executor, note: string) =>
    ex.update(bookingReconciliations).set({ status: "resolved", resolvedBy: actor.name, resolvedAt: new Date(), resolutionNote: note }).where(and(eq(bookingReconciliations.id, rec.id), eq(bookingReconciliations.status, "needs_review")));

  if (input.action === "retry") {
    // Check first, so a retry that still can't be calculated leaves this one review open rather than adding another.
    const check = await previewReconciliation(db, rec.bookingId, changes);
    if (check.review) return { resolved: false, creditCents: 0, reasons: check.reviewReasons };
    // The items now say "review"; re-run from what was originally decided for them.
    await db.update(bookingItems).set({ financialOutcome: null }).where(and(inArray(bookingItems.id, changes.map((c) => c.itemId)), eq(bookingItems.financialOutcome, "review")));
    const r = await applyReconciliation(db, actor, { bookingId: rec.bookingId, changes, kind: "review_resolution", reason: `Review retried: ${input.note}`, idempotencyKey: `review:${rec.id}:${Date.now()}` });
    if (r.review) return { resolved: false, creditCents: 0, reasons: r.preview.reviewReasons };
    await close(db, `Recalculated: ${usd(r.creditCents)} returned. ${input.note}`);
    return { resolved: true, creditCents: r.creditCents };
  }

  const amount = Math.round(input.creditCents ?? 0);
  if (!Number.isInteger(amount) || amount < 0) throw new OpsError("invalid", "Enter an amount of $0 or more.");
  const { returnableCents, returnPaid } = await import("./credits");
  const left = await returnableCents(db, { bookingId: rec.bookingId });
  if (amount > left) throw new OpsError("invalid", `Only ${usd(left)} is left to return on this booking.`);
  await db.update(bookingItems).set({ financialOutcome: "settled" }).where(inArray(bookingItems.id, changes.map((c) => c.itemId)));
  let credited = 0;
  if (amount > 0) {
    const r = await returnPaid(db, actor, {
      bookingId: rec.bookingId,
      amountCents: amount,
      key: `review-settle:${rec.id}`,
      reason: `Manual settlement (discretionary): ${input.note}`,
      to: "wallet",
      bookingItemIds: changes.map((c) => c.itemId),
      familyReason: "Team Yalla reviewed the payment on your cancelled booking and returned this amount to your Yalla Wallet.",
    });
    credited = r.total;
  }
  await close(db, `Settled manually: ${usd(credited)} to the Yalla Wallet. ${input.note}`);
  await audit(db, actor, { action: "billing.reconciliation_settled", entityType: "booking", entityId: rec.bookingId, summary: `Cancellation review settled manually: ${usd(credited)} to the Yalla Wallet (${input.note})` });
  return { resolved: true, creditCents: credited };
}
