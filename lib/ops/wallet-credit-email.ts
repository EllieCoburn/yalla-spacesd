/**
 * "$X was added to your Yalla Wallet": one email to the family's primary account email for every
 * credit transaction (a staff credit or adjustment, a cancellation or refund returned as credit, a
 * Yalla-cancelled booking taken as credit, Play Pass funds returned).
 *
 * How it stays one email per transaction:
 * - `recordWalletCredit` runs with the credit itself (same transaction), keyed by the transaction. A retried
 *   request has the same key, so nothing new is recorded.
 * - `sendWalletCreditEmails` sends what's recorded once it's saved: right after admin and Family Portal
 *   actions, and in the daily housekeeping run. Each notice is claimed before sending, so two runs at once
 *   can't both send it. A failed delivery leaves the credit as it is; the attempt is logged in Messages and
 *   retried on the next run (up to 5 attempts).
 *
 * The reason is family-facing and shown exactly as written. Monthly Play Pass allocations aren't included:
 * the Play Pass welcome and renewal emails already say what was added.
 */
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { DB } from "@/lib/db";
import { guardians, messages, walletAllocations, walletCreditNotices, walletExpiryReminders } from "@/lib/db/schema";
import { notifyFamily } from "@/lib/notify";
import { verbatim } from "@/lib/notify/html";
import { daysUntil, issueCredit, PROMO_POLICY, promoDeadlines, usd, walletSummary, type WalletSource } from "@/lib/playpass/wallet";
import { ELIGIBLE_LABEL } from "@/lib/booking/balance-eligibility";
import { fmtDate, todayLA } from "@/lib/time";
import { recordWalletCredit } from "@/lib/playpass/credit-notice";
import { audit, OpsError, type Actor } from "@/lib/audit";

export const MAX_ATTEMPTS = 5;
const CLAIM_MS = 10 * 60_000;

const amount = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export { recordWalletCredit } from "@/lib/playpass/credit-notice";

export { STAFF_CREDIT_SOURCES } from "@/lib/playpass/credit-sources";
import { STAFF_CREDIT_SOURCES } from "@/lib/playpass/credit-sources";

/**
 * Staff giving a family Yalla Wallet credit. The staff member chooses what it is: compensation, a paid-value
 * correction or a refund taken as credit (none of which expire), or a genuinely complimentary promotion (which
 * needs an approval basis and the shown expiry disclosure, and then expires after 24 months without Wallet use).
 * The reason is required and is emailed to the family exactly as written. A resubmitted form has the same key:
 * no second credit or email.
 */
export async function giveWalletCredit(
  db: DB,
  actor: Actor,
  input: { familyId: string; amountCents: number; reason: string; idempotencyKey: string; source?: WalletSource; promoBasis?: string; disclosureShown?: boolean },
) {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new OpsError("invalid", "Enter the credit amount.");
  const reason = input.reason.replace(/\r/g, "").trim();
  if (!reason) throw new OpsError("invalid", "Enter the reason shared with the family. It’s in the email they get.");
  const source = input.source ?? "compensation";
  if (!STAFF_CREDIT_SOURCES.some((x) => x.value === source)) throw new OpsError("invalid", "Choose what this credit is.");
  if (source === "promotional") {
    if (!input.promoBasis?.trim()) throw new OpsError("invalid", "Enter the approval basis for this promotional credit (the promotion or campaign it belongs to).");
    if (!input.disclosureShown) throw new OpsError("invalid", "Confirm the family is shown the expiry disclosure, or choose a classification that doesn’t expire.");
  }
  const key = `courtesy:${input.idempotencyKey}`;
  const added = await db.transaction(async (tx) => {
    const a = await issueCredit(tx, {
      familyId: input.familyId,
      amountCents: input.amountCents,
      sourceRef: key,
      note: reason,
      createdBy: actor.name,
      source,
      promo: source === "promotional" ? { basis: input.promoBasis!.trim(), approvedBy: actor.name } : null,
    });
    // Same transaction: the email is recorded only if the credit is saved.
    if (a) await recordWalletCredit(tx, { familyId: input.familyId, transactionKey: key, amountCents: input.amountCents, reason });
    return a;
  });
  if (added) await audit(db, actor, { action: "billing.courtesy_credit", entityType: "family", entityId: input.familyId, summary: `Yalla Wallet credit of $${(input.amountCents / 100).toFixed(2)} (${STAFF_CREDIT_SOURCES.find((x) => x.value === source)!.label}${source === "promotional" ? `, basis: ${input.promoBasis!.trim()}, expires ${added.expiresOn}` : ""}): ${reason}` });
  return added;
}

/** Send recorded wallet-credit emails that haven't gone out yet. Returns how many were sent. */
export async function sendWalletCreditEmails(db: DB, opts: { baseUrl: string; now?: Date; limit?: number } = { baseUrl: "" }) {
  const now = opts.now ?? new Date();
  // Claim a batch: unsent, not being sent by someone else right now, attempts left.
  const claimed = await db
    .update(walletCreditNotices)
    .set({ claimedAt: now, attempts: sql`${walletCreditNotices.attempts} + 1` })
    // The claim conditions are repeated on the row itself: Postgres re-checks them after waiting for a concurrent
    // claim, so two runs at once can't both claim (and send) the same notice.
    .where(
      and(
        isNull(walletCreditNotices.sentAt),
        or(isNull(walletCreditNotices.claimedAt), lt(walletCreditNotices.claimedAt, new Date(now.getTime() - CLAIM_MS))),
        inArray(
        walletCreditNotices.id,
        db
          .select({ id: walletCreditNotices.id })
          .from(walletCreditNotices)
          .where(
            and(
              isNull(walletCreditNotices.sentAt),
              lt(walletCreditNotices.attempts, MAX_ATTEMPTS),
              or(isNull(walletCreditNotices.claimedAt), lt(walletCreditNotices.claimedAt, new Date(now.getTime() - CLAIM_MS))),
            ),
          )
          .orderBy(asc(walletCreditNotices.createdAt))
          .limit(opts.limit ?? 25),
        ),
      ),
    )
    .returning();
  let sent = 0;
  for (const n of claimed) {
    try {
      const [primary] = await db
        .select()
        .from(guardians)
        .where(eq(guardians.familyId, n.familyId))
        .orderBy(sql`${guardians.isPrimary} desc`, asc(guardians.createdAt))
        .limit(1);
      if (!primary) throw new Error("No guardian on file");
      const balance = (await walletSummary(db, n.familyId)).creditCents;
      const terms = await creditTerms(db, n.transactionKey);
      const [messageId] = await notifyFamily(db, {
        key: "wallet_credit",
        familyId: n.familyId,
        guardianIds: [primary.id],
        vars: {
          parent_first_name: primary.firstName,
          credit_amount: amount(n.amountCents),
          credit_reason: verbatim(n.reason),
          credit_terms: terms,
          wallet_balance: amount(balance),
          link: `${opts.baseUrl}/portal/wallet`,
        },
        related: { type: "wallet_credit", id: n.id },
      });
      if (!messageId) throw new Error("No recipient for this family");
      const [m] = await db.select({ status: messages.status, error: messages.error }).from(messages).where(eq(messages.id, messageId));
      if (m?.status === "failed") {
        // Logged in Messages as failed; the credit stays. Try again on the next run.
        await db.update(walletCreditNotices).set({ messageId, lastError: (m.error ?? "Delivery failed").slice(0, 300), claimedAt: null }).where(eq(walletCreditNotices.id, n.id));
        continue;
      }
      await db.update(walletCreditNotices).set({ sentAt: new Date(), messageId, lastError: null }).where(eq(walletCreditNotices.id, n.id));
      sent++;
    } catch (e) {
      await db
        .update(walletCreditNotices)
        .set({ lastError: (e as Error).message?.slice(0, 300) ?? "Failed", claimedAt: null })
        .where(eq(walletCreditNotices.id, n.id));
      console.error("[wallet credit email failed]", (e as Error).message?.slice(0, 160));
    }
  }
  return sent;
}

/**
 * Wallet credits for a family that never had an email (e.g. added before this email existed), by ledger
 * entry id. A credit counts as emailed if a notice exists for that entry, or one for the same amount was
 * recorded within a few minutes of it.
 */
export async function creditsWithoutEmail(db: DB, familyId: string, entries: { id: string; amountCents: number; kind: string; createdAt: Date }[]) {
  const credits = entries.filter((e) => e.amountCents > 0 && (e.kind === "credit" || e.kind === "adjustment" || e.kind === "booking_refund"));
  if (!credits.length) return new Set<string>();
  const notices = await db.select().from(walletCreditNotices).where(eq(walletCreditNotices.familyId, familyId));
  const near = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) < 10 * 60_000;
  return new Set(
    credits
      .filter((e) => !notices.some((n) => n.transactionKey === `entry:${e.id}` || (n.amountCents === e.amountCents && near(n.createdAt, e.createdAt))))
      .map((e) => e.id),
  );
}

/** Staff sending the "added to your Yalla Wallet" email for a credit that didn't get one. Once per credit. */
export async function emailForCredit(db: DB, input: { familyId: string; entryId: string; reason: string }) {
  const { walletEntries } = await import("@/lib/db/schema");
  const [e] = await db.select().from(walletEntries).where(eq(walletEntries.id, input.entryId));
  if (!e || e.familyId !== input.familyId || e.amountCents <= 0) throw new OpsError("not_found", "That credit isn’t on this family’s wallet.");
  const reason = input.reason.replace(/\r/g, "").trim();
  if (!reason) throw new OpsError("invalid", "Enter the reason shared with the family. It’s in the email they get.");
  const row = await recordWalletCredit(db, { familyId: input.familyId, transactionKey: `entry:${e.id}`, amountCents: e.amountCents, reason });
  if (!row) throw new OpsError("invalid", "An email for this credit was already sent.");
  return row;
}

/** Best-effort send after an action that may have added credit; never fails the action. */
export async function flushWalletCreditEmails(db: DB, baseUrl: string) {
  try {
    const [pending] = await db.select({ id: walletCreditNotices.id }).from(walletCreditNotices).where(and(isNull(walletCreditNotices.sentAt), lt(walletCreditNotices.attempts, MAX_ATTEMPTS))).limit(1);
    if (pending) await sendWalletCreditEmails(db, { baseUrl });
  } catch (e) {
    console.error("[wallet credit email flush failed]", (e as Error).message?.slice(0, 160));
  }
}

/** The family-facing terms for a credit: where it can be used and, only for promotional credit, its deadline. */
async function creditTerms(db: DB, transactionKey: string) {
  const [g] = await db.select().from(walletAllocations).where(eq(walletAllocations.sourceRef, transactionKey));
  const use = `Use it toward ${ELIGIBLE_LABEL}.`;
  if (g && g.expiryPolicy === PROMO_POLICY && g.expiresOn) {
    const d = fmtDate(g.expiresOn, "MMMM d, yyyy");
    return `${use}\n\n${verbatim(`THIS PROMOTIONAL CREDIT EXPIRES ON ${d.toUpperCase()} IF YOUR YALLA WALLET IS NOT USED BEFORE THEN.`)}\n\nIt expires only after 24 months without using your Yalla Wallet on a booking; each time you use it, the date moves to 24 months later.`;
  }
  return `${use} This credit doesn’t expire.`;
}

const THRESHOLDS = [60, 30];

/**
 * 60- and 30-day reminders about promotional Wallet credit that can expire (daily job). Facts are worked out at
 * send time: the amount still left and the current deadline. Sent once per family, deadline and threshold; a
 * deadline that moved later (the Wallet was used) gets its own reminders when they fall due. Nothing is sent for
 * paid, spent or non-expiring credit, and only the promotional amount is named.
 */
export async function sendPromoExpiryReminders(db: DB, opts: { baseUrl: string; today?: string }) {
  const today = opts.today ?? todayLA();
  const rows = await promoDeadlines(db, today, Math.max(...THRESHOLDS));
  const families = [...new Set(rows.map((r) => r.a.familyId))];
  let sent = 0;
  for (const familyId of families) {
    const w = await walletSummary(db, familyId, today);
    for (const { expiresOn, cents } of w.promoExpiries) {
      const days = daysUntil(expiresOn, today);
      // The tightest threshold reached (30 before 60). A window already passed isn't sent late.
      const threshold = THRESHOLDS.filter((t) => days <= t).sort((a, b) => a - b)[0];
      if (threshold == null || cents <= 0) continue;
      const [claim] = await db.insert(walletExpiryReminders).values({ familyId, expiresOn, thresholdDays: threshold, amountCents: cents }).onConflictDoNothing().returning();
      if (!claim) continue;
      const [primary] = await db.select().from(guardians).where(eq(guardians.familyId, familyId)).orderBy(sql`${guardians.isPrimary} desc`, asc(guardians.createdAt)).limit(1);
      if (!primary) continue;
      const other = w.creditCents - cents;
      const d = fmtDate(expiresOn, "MMMM d, yyyy");
      const [messageId] = await notifyFamily(db, {
        key: "wallet_promo_expiry",
        familyId,
        guardianIds: [primary.id],
        vars: {
          parent_first_name: primary.firstName,
          promo_amount: amount(cents),
          expires_on: d,
          expires_on_caps: d.toUpperCase(),
          days_left: countdown(expiresOn, today) === "expires today" ? "it expires today" : `in ${countdown(expiresOn, today)}`,
          other_balance_note: other > 0 ? `The rest of your Yalla Wallet (${usd(other)}) is not promotional credit and doesn’t expire.` : "",
          link: `${opts.baseUrl}/portal/wallet`,
        },
        related: { type: "wallet_expiry", id: claim.id },
      });
      await db.update(walletExpiryReminders).set({ messageId: messageId ?? null, sentAt: new Date() }).where(eq(walletExpiryReminders.id, claim.id));
      sent++;
    }
  }
  return sent;
}

/** The countdown wording for a deadline: "expires today", "1 day", "42 days". */
export function countdown(expiresOn: string, today = todayLA()) {
  const d = daysUntil(expiresOn, today);
  return d <= 0 ? "expires today" : `${d} ${d === 1 ? "day" : "days"}`;
}
