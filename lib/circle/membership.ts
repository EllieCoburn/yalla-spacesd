/**
 * Yalla Circle: monthly family memberships that fund a prepaid wallet.
 *
 * - Renewals happen on the 1st of every month (America/Los_Angeles). A family joining partway
 *   through a month pays, and receives, the same share of the month: remaining days ÷ days in the
 *   month, counting the day they join. Both amounts are rounded to the cent the same way.
 * - Wallet funds are allocated only from verified provider events (invoice paid), once per paid
 *   invoice. A success page never changes anything.
 * - Plan changes take effect at the next renewal; cancelling stops future renewals. Purchased Circle
 *   value never expires and stays usable after the membership ends (it is separate from the Yalla Wallet).
 */
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { audit, OpsError, type Actor } from "@/lib/audit";
import type { DB, Executor } from "@/lib/db";
import { bookings, families, guardians, playPassCharges, playPassPlans, playPassSubscriptions, walletAllocations, walletEntries } from "@/lib/db/schema";
import { guardianActor, type GuardianContext } from "@/lib/family-auth";
import { notifyFamily } from "@/lib/notify";
import { linkKey } from "@/lib/links";
import { CARE_REQUIRED, careValid, recordCareAnswers, addChild, createFamily, findGuardianByEmail, phoneProblem } from "@/lib/ops/families";
import type { NormalizedEvent } from "@/lib/payments/provider";
import { addDaysISO, fmtDate, fmtTime, todayLA, zonedDateTime } from "@/lib/time";
import { activeMembershipBilling, membershipBillingFor } from "./provider";
import { allocate, lockFamily, usd, walletSummary } from "./wallet";
import { finalMonth } from "./changes";

/** Who membership billing entries are recorded as. */
export const MEMBERSHIP_BILLING = "Yalla Circle billing";
/** The complimentary half of a membership payment's funding: `invoice:<ref>:<BONUS_REF>`. */
export const BONUS_REF = "circle-credit";

/** A Yalla Circle plan (named after its monthly price), as opposed to a legacy Circle version. */
export const isCirclePlan = (plan: { tier: string }) => plan.tier.startsWith("circle-");

/**
 * Split one funding into the family's contribution (purchased value) and Yalla's complimentary Circle credit.
 * The contribution is what was charged for the period; the rest is complimentary. Legacy plans: all purchased.
 */
export function splitAllocation(plan: { tier: string }, allocationCents: number, chargedCents: number) {
  if (!isCirclePlan(plan) || chargedCents <= 0 || chargedCents >= allocationCents) return { purchasedCents: allocationCents, complimentaryCents: 0 };
  return { purchasedCents: chargedCents, complimentaryCents: allocationCents - chargedCents };
}

/** The Circle welcome's extra details: member since, the priority Flex day and time, and (new families) the portal link. */
async function welcomeExtras(db: Executor, sub: Subscription, plan: { priceCents: number; allocationCents: number }, confirmLink?: string) {
  const { releaseConfig } = await import("./priority");
  const cfg = await releaseConfig(db);
  const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][cfg.weekday];
  const base = (await import("@/lib/base-url")).trustedBaseUrl();
  return {
    member_since: fmtDate(sub.startDate, "MMMM yyyy"),
    release_when: `${day}s at ${fmtTime(zonedDateTime("2027-01-01", cfg.time)).replace(":00", "")}`,
    monthly_bonus: usd(plan.allocationCents - plan.priceCents),
    confirm_link: confirmLink ?? "",
    portal_line: confirmLink ? `Open your Family Portal (this confirms your email and signs you in; the link works once, for 7 days): ${confirmLink}` : `Plan your first week: ${base}/portal/circle`,
  };
}

/** The payment provider couldn't open checkout: a clear message for the family instead of an error page. */
function checkoutExpiry(startDate: string, now = Date.now()) {
  const s = Math.floor(now / 1000);
  const midnight = Math.floor(zonedDateTime(addDaysISO(startDate, 1), "00:00").getTime() / 1000);
  return Math.min(s + 24 * 3600 - 60, Math.max(s + 31 * 60, midnight));
}

function checkoutUnavailable(e: unknown): never {
  if (e instanceof OpsError) throw e;
  console.error("[circle checkout unavailable]", (e as Error)?.message?.slice(0, 200));
  throw new OpsError("unavailable", "We couldn’t open secure checkout just now, and nothing was charged. Please try again in a moment, or call us at 619.775.4008 and we’ll help you join.");
}

/** Bump whenever billingTerms changes. Members under an earlier version keep the terms they agreed to (see changes.ts). */
export const TERMS_VERSION = "2026-12-04-circle-terms-v3";
/** Terms agreed before complimentary credit expired at month end. Those members' complimentary credit doesn't expire. */
export const PRE_BONUS_EXPIRY_TERMS = new Set(["2026-11-draft", "2026-11-notice", "2026-12-05-yalla-circle", "2026-12-04-circle-14-day-notice", "2026-12-04-circle-terms-v2"]);
/** The last day of the month `date` falls in. */
const lastOfMonth = (date: string) => {
  const [y, m] = date.split("-").map(Number);
  return `${date.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const WEBHOOK: Actor = { type: "webhook", name: "Payment provider" };

export type Plan = typeof playPassPlans.$inferSelect;
export type Subscription = typeof playPassSubscriptions.$inferSelect;

/* ── Plans & proration ── */

export async function offeredPlans(db: Executor) {
  return db.select().from(playPassPlans).where(eq(playPassPlans.active, true)).orderBy(playPassPlans.sortOrder);
}

export async function planById(db: Executor, id: string) {
  const [p] = await db.select().from(playPassPlans).where(eq(playPassPlans.id, id));
  return p ?? null;
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const firstOfNextMonth = (date: string) => {
  const [y, m] = date.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};
/** a × n ÷ d, rounded half up, in whole cents (deterministic integer arithmetic). */
const share = (cents: number, n: number, d: number) => Math.floor((2 * cents * n + d) / (2 * d));

/** The first month for someone joining on `date`: the same fraction for the charge and the allocation. */
/**
 * The day a membership joined now starts. Normally today, but in the last half hour of a day it's tomorrow, so a
 * checkout finished after midnight still charges exactly what the join page showed (and never anchors to a past 1st).
 */
export function circleStartDate(now = new Date()) {
  const today = todayLA(now);
  const minutesLeft = (zonedDateTime(addDaysISO(today, 1), "00:00").getTime() - now.getTime()) / 60000;
  return minutesLeft < 35 ? addDaysISO(today, 1) : today;
}

export function proration(plan: { priceCents: number; allocationCents: number }, date: string) {
  const [y, m, d] = date.split("-").map(Number);
  const monthDays = daysInMonth(y, m);
  const remainingDays = monthDays - d + 1;
  const full = remainingDays === monthDays;
  return {
    startDate: date,
    remainingDays,
    monthDays,
    full,
    chargeCents: full ? plan.priceCents : share(plan.priceCents, remainingDays, monthDays),
    allocationCents: full ? plan.allocationCents : share(plan.allocationCents, remainingDays, monthDays),
    nextRenewalOn: firstOfNextMonth(date),
  };
}

/* ── Reading ── */

export async function openSubscription(db: Executor, familyId: string) {
  const [s] = await db
    .select()
    .from(playPassSubscriptions)
    .where(and(eq(playPassSubscriptions.familyId, familyId), inArray(playPassSubscriptions.status, ["pending", "active", "past_due"])));
  return s ?? null;
}

/** Everything a family's Circle page shows. */
export async function familyPlayPass(db: Executor, familyId: string) {
  const [sub] = await db
    .select()
    .from(playPassSubscriptions)
    .where(and(eq(playPassSubscriptions.familyId, familyId), ne(playPassSubscriptions.status, "abandoned")))
    .orderBy(desc(playPassSubscriptions.createdAt))
    .limit(1);
  const plan = sub ? await planById(db, sub.planId) : null;
  const nextPlan = sub?.nextPlanId ? await planById(db, sub.nextPlanId) : null;
  const wallet = await walletSummary(db, familyId);
  const activity = await db.select().from(walletEntries).where(eq(walletEntries.familyId, familyId)).orderBy(desc(walletEntries.createdAt)).limit(30);
  const charges = sub ? await db.select().from(playPassCharges).where(eq(playPassCharges.familyId, familyId)).orderBy(desc(playPassCharges.createdAt)).limit(24) : [];
  return { sub: sub ?? null, plan, nextPlan, wallet, activity, charges };
}

/* ── Signup ── */

export async function startSignup(db: DB, g: GuardianContext, input: { tier: string; acceptTerms: boolean; baseUrl: string }) {
  if (!g.canViewBilling) throw new OpsError("forbidden", "Only a guardian who manages billing can start a Circle membership.");
  if (!input.acceptTerms) throw new OpsError("terms", "Please confirm you agree to the monthly billing terms.");
  const [plan] = await db
    .select()
    .from(playPassPlans)
    .where(and(eq(playPassPlans.tier, input.tier), eq(playPassPlans.active, true)));
  if (!plan) throw new OpsError("not_found", "That Circle isn’t offered right now.");
  const billing = activeMembershipBilling();

  // One Circle per family. A checkout that was started and left is closed so it can't complete later.
  const open = await openSubscription(db, g.familyId);
  if (open && open.status !== "pending") throw new OpsError("exists", "Your family already has a Circle membership. You can change it under My Circle.");
  if (open) {
    if (open.checkoutRef) await membershipBillingFor(open.provider).expireCheckout?.(open.checkoutRef);
    await db.update(playPassSubscriptions).set({ status: "abandoned", updatedAt: new Date() }).where(eq(playPassSubscriptions.id, open.id));
  }

  const p = proration(plan, circleStartDate());
  const price = await billing.ensurePrice(plan).catch(checkoutUnavailable);
  if (price.save) await db.update(playPassPlans).set(price.save).where(eq(playPassPlans.id, plan.id));
  const [prev] = await db
    .select({ customerRef: playPassSubscriptions.customerRef })
    .from(playPassSubscriptions)
    .where(and(eq(playPassSubscriptions.familyId, g.familyId), eq(playPassSubscriptions.provider, billing.name), sql`${playPassSubscriptions.customerRef} is not null`))
    .limit(1);

  let sub: Subscription;
  try {
    [sub] = await db
      .insert(playPassSubscriptions)
      .values({
        familyId: g.familyId,
        planId: plan.id,
        status: "pending",
        provider: billing.name,
        startDate: p.startDate,
        prorationDays: p.remainingDays,
        monthDays: p.monthDays,
        initialChargeCents: p.chargeCents,
        initialAllocationCents: p.allocationCents,
        nextRenewalOn: p.nextRenewalOn,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(),
        termsAcceptedBy: g.guardianId,
        customerRef: prev?.customerRef ?? null,
      })
      .returning();
  } catch {
    throw new OpsError("exists", "A Circle membership is already being set up for your family. Please refresh the page.");
  }
  const checkout = await billing
    .createCheckout({
    subscriptionId: sub.id,
    familyId: g.familyId,
    plan,
    priceRef: price.priceRef,
    // Always anchored to the next 1st (San Diego midnight), with the first month (full or prorated) charged once today,
    // so renewals land on the 1st even when someone joins on the 1st and finishes checkout late in the day.
    firstChargeCents: p.chargeCents,
    anchor: Math.floor(zonedDateTime(p.nextRenewalOn, "00:00").getTime() / 1000),
    customerEmail: g.email,
    customerRef: prev?.customerRef ?? null,
    successUrl: `${input.baseUrl}/circle/welcome?ref=${sub.id}&k=${linkKey("playpass", sub.id)}`,
    cancelUrl: `${input.baseUrl}/circle/join?plan=${plan.tier}&cancelled=1`,
    // Checkout closes at the start date's midnight (at least 30 minutes, at most 24 hours from now), so it can't be
    // finished on a later day than the amounts were worked out for.
    expiresAt: checkoutExpiry(p.startDate),
    idempotencyKey: `playpass-checkout:${sub.id}`,
    })
    .catch(checkoutUnavailable);
  await db.update(playPassSubscriptions).set({ checkoutRef: checkout.checkoutRef, updatedAt: new Date() }).where(eq(playPassSubscriptions.id, sub.id));
  await audit(db, guardianActor(g), { action: "playpass.signup_started", entityType: "family", entityId: g.familyId, summary: `Started ${plan.name} (${usd(p.chargeCents)} today)` });
  return { url: billing.name === "test" ? `${input.baseUrl}${checkout.url}` : checkout.url, subscriptionId: sub.id };
}

/**
 * A family new to Yalla buying a Circle membership on the website. Their Family Portal opens once the first
 * payment goes through (the purchase is their way in), so until then the family record has no portal
 * access. Someone already in the portal is asked to sign in instead.
 */
export async function startGuestSignup(
  db: DB,
  input: { tier: string; acceptTerms: boolean; baseUrl: string; guardian: { firstName: string; lastName: string; email: string; phone?: string }; children: { firstName: string; lastName: string; birthDate: string; allergies?: string | null; medications?: string | null }[] },
) {
  const email = input.guardian.email.trim().toLowerCase();
  if (!input.guardian.firstName.trim() || !input.guardian.lastName.trim()) throw new OpsError("invalid", "Enter your first and last name.");
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new OpsError("invalid", "Enter a valid email address.");
  const phoneIssue = phoneProblem(input.guardian.phone);
  if (phoneIssue) throw new OpsError("invalid", phoneIssue);
  const today = todayLA();
  const kids = input.children.filter((c) => c.firstName.trim() || c.lastName.trim() || c.birthDate);
  if (!kids.length) throw new OpsError("invalid", "Add at least one child with their first name, last name and date of birth.");
  for (const c of kids) {
    if (!c.firstName.trim() || !c.lastName.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(c.birthDate)) throw new OpsError("invalid", "Add each child’s first name, last name and date of birth.");
    if (c.birthDate > today) throw new OpsError("invalid", `${c.firstName.trim()}’s date of birth is in the future.`);
    if (!careValid(c.allergies) || !careValid(c.medications)) throw new OpsError("invalid", CARE_REQUIRED);
  }
  if (!input.acceptTerms) throw new OpsError("terms", "Please confirm you agree to the monthly billing terms.");
  const existing = await findGuardianByEmail(db, email);
  // An email already on file belongs to that family: they sign in to join, so nobody can add children to someone else's
  // family or change its details from this public form. The one exception is retrying an online sign-up that never
  // finished: a family with only unfinished Circle checkouts, no bookings, and the same name.
  if (existing && (existing.portalAccess || existing.passwordHash)) throw new OpsError("sign_in", "This email is already part of a Yalla family. Please sign in to add Yalla Circle to your account.");
  if (existing && !(await unfinishedCircleGuest(db, existing, input.guardian))) {
    throw new OpsError("sign_in", "This email is already part of a Yalla family. To add Yalla Circle, please call us at 619.775.4008 or email hello@yallaspacesd.com and we’ll set up your Family Portal sign-in.");
  }
  const actor = { type: "system" as const, name: "Circle sign-up (website)" };
  let g: typeof guardians.$inferSelect;
  if (existing) {
    g = existing;
    await db.update(guardians).set({ phone: input.guardian.phone!.trim() }).where(eq(guardians.id, existing.id));
  }
  else {
    const made = await createFamily(db, actor, { guardian: { firstName: input.guardian.firstName.trim(), lastName: input.guardian.lastName.trim(), email, phone: input.guardian.phone, portalAccess: false } });
    g = made.guardian;
  }
  for (const c of kids) {
    const { child } = await addChild(db, actor, g.familyId, { firstName: c.firstName.trim(), lastName: c.lastName.trim(), birthDate: c.birthDate });
    await recordCareAnswers(db, actor, child.id, { allergies: c.allergies ?? "", medications: c.medications ?? "" });
  }
  const [f] = await db.select().from(families).where(eq(families.id, g.familyId));
  const ctx: GuardianContext = { sessionId: "guest", guardianId: g.id, familyId: g.familyId, familyName: f.name, firstName: g.firstName, lastName: g.lastName, email: g.email, canBook: true, canViewBilling: true, canViewSensitive: true, emailVerified: false, hasPassword: false };
  return startSignup(db, ctx, { tier: input.tier, acceptTerms: input.acceptTerms, baseUrl: input.baseUrl });
}

/** A family created by an online Circle sign-up that never completed: only pending or abandoned Circle checkouts, no
 * bookings, and the person retrying gives the same first and last name. */
async function unfinishedCircleGuest(db: DB, g: typeof guardians.$inferSelect, input: { firstName: string; lastName: string }) {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (!same(g.firstName, input.firstName) || !same(g.lastName, input.lastName)) return false;
  const subs = await db.select({ status: playPassSubscriptions.status }).from(playPassSubscriptions).where(eq(playPassSubscriptions.familyId, g.familyId));
  if (!subs.length || subs.some((x) => x.status !== "pending" && x.status !== "abandoned")) return false;
  const [b] = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.familyId, g.familyId)).limit(1);
  return !b;
}

/* ── Member changes (all take effect from the next renewal) ── */

async function memberSub(db: Executor, g: GuardianContext) {
  if (!g.canViewBilling) throw new OpsError("forbidden", "Only a guardian who manages billing can change the Circle membership.");
  const sub = await openSubscription(db, g.familyId);
  if (!sub || sub.status === "pending" || !sub.subscriptionRef) throw new OpsError("not_found", "There’s no active Circle to change.");
  return sub;
}

export async function setRenewal(db: DB, g: GuardianContext, renew: boolean) {
  const sub = await memberSub(db, g);
  await membershipBillingFor(sub.provider).setCancelAtPeriodEnd(sub.subscriptionRef!, !renew);
  await db.update(playPassSubscriptions).set({ cancelAtPeriodEnd: !renew, updatedAt: new Date() }).where(eq(playPassSubscriptions.id, sub.id));
  const plan = await planById(db, sub.planId);
  await audit(db, guardianActor(g), { action: renew ? "playpass.renewal_resumed" : "playpass.renewal_cancelled", entityType: "family", entityId: sub.familyId, summary: renew ? "Circle will renew again" : `Circle set to end after ${fmtDate(sub.nextRenewalOn ?? todayLA(), "MMMM d")}` });
  await notifyFamily(db, {
    key: "playpass_change",
    familyId: sub.familyId,
    vars: {
      change_summary: renew
        ? `Your ${plan?.name} membership will keep renewing on the 1st of each month.`
        : `Your ${plan?.name} membership won’t renew. It stays active until ${fmtDate(addMonthEnd(sub.nextRenewalOn), "EEEE, MMMM d")}, and your remaining balance stays in your wallet.`,
    },
    related: { type: "family", id: sub.familyId },
  });
}

const addMonthEnd = (renewOn: string | null) => {
  const d = new Date(`${renewOn ?? todayLA()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

export async function changePlan(db: DB, g: GuardianContext, tier: string) {
  const sub = await memberSub(db, g);
  const [plan] = await db
    .select()
    .from(playPassPlans)
    .where(and(eq(playPassPlans.tier, tier), eq(playPassPlans.active, true)));
  if (!plan) throw new OpsError("not_found", "That Circle isn’t offered right now.");
  const current = await planById(db, sub.planId);
  const billing = membershipBillingFor(sub.provider);
  const next = plan.id === sub.planId ? null : plan;
  const price = await billing.ensurePrice(next ?? current!);
  if (price.save) await db.update(playPassPlans).set(price.save).where(eq(playPassPlans.id, (next ?? current!).id));
  await billing.changePrice(sub.subscriptionRef!, price.priceRef);
  await db.update(playPassSubscriptions).set({ nextPlanId: next?.id ?? null, updatedAt: new Date() }).where(eq(playPassSubscriptions.id, sub.id));
  await audit(db, guardianActor(g), { action: "playpass.plan_change", entityType: "family", entityId: sub.familyId, summary: next ? `Circle changes from ${current?.name} to ${next.name} on ${sub.nextRenewalOn}` : `Kept ${current?.name}` });
  await notifyFamily(db, {
    key: "playpass_change",
    familyId: sub.familyId,
    vars: {
      change_summary: next
        ? `From ${fmtDate(sub.nextRenewalOn ?? todayLA(), "EEEE, MMMM d")}, your Circle membership will be ${next.name}: ${usd(next.priceCents)} a month with ${usd(next.allocationCents)} to spend. Nothing changes before then.`
        : `Your Circle membership stays ${current?.name}: ${usd(current!.priceCents)} a month with ${usd(current!.allocationCents)} to spend.`,
    },
    related: { type: "family", id: sub.familyId },
  });
}

export async function billingPortalUrl(db: Executor, g: GuardianContext, returnUrl: string) {
  const sub = await memberSub(db, g);
  if (!sub.customerRef) return null;
  return membershipBillingFor(sub.provider).portalUrl(sub.customerRef, returnUrl);
}

/* ── Verified provider events ── */

async function findSub(db: Executor, by: { localId?: string; subscriptionRef?: string | null; checkoutRef?: string }) {
  if (by.localId) {
    const [s] = await db.select().from(playPassSubscriptions).where(eq(playPassSubscriptions.id, by.localId));
    if (s) return s;
  }
  if (by.subscriptionRef) {
    const [s] = await db.select().from(playPassSubscriptions).where(eq(playPassSubscriptions.subscriptionRef, by.subscriptionRef));
    if (s) return s;
  }
  if (by.checkoutRef) {
    const [s] = await db.select().from(playPassSubscriptions).where(eq(playPassSubscriptions.checkoutRef, by.checkoutRef));
    if (s) return s;
  }
  return null;
}

type MembershipEvent = Extract<NormalizedEvent, { type: `membership.${string}` }>;

export async function applyMembershipEvent(db: DB, evt: MembershipEvent): Promise<string> {
  switch (evt.type) {
    case "membership.checkout_completed": {
      const sub = await findSub(db, { localId: evt.localId, checkoutRef: evt.checkoutRef });
      if (!sub) throw new Error(`Unknown Circle checkout ${evt.checkoutRef}`);
      let status = sub.status;
      if (sub.status === "abandoned") {
        // Paid after starting a newer checkout: keep it only if nothing else is open; otherwise staff resolve it.
        const other = await openSubscription(db, sub.familyId);
        if (other) {
          await audit(db, WEBHOOK, { action: "playpass.duplicate_checkout", entityType: "family", entityId: sub.familyId, summary: "A second Circle checkout completed. Cancel and refund one of them in Stripe." });
          return "duplicate checkout flagged";
        }
        status = "pending";
      }
      await db
        .update(playPassSubscriptions)
        .set({ customerRef: evt.customerRef ?? sub.customerRef, subscriptionRef: evt.subscriptionRef ?? sub.subscriptionRef, status, updatedAt: new Date() })
        .where(eq(playPassSubscriptions.id, sub.id));
      return "checkout recorded";
    }

    case "membership.invoice_paid": {
      const sub0 = await findSub(db, { localId: evt.localId, subscriptionRef: evt.subscriptionRef });
      if (!sub0) throw new Error(`Unknown Circle subscription ${evt.subscriptionRef ?? evt.localId}`);
      const res = await db.transaction(async (tx) => {
        await lockFamily(tx, sub0.familyId);
        const [sub] = await tx.select().from(playPassSubscriptions).where(eq(playPassSubscriptions.id, sub0.id)).for("update");
        const [already] = await tx.select().from(playPassCharges).where(eq(playPassCharges.invoiceRef, evt.invoiceRef));
        if (already?.status === "paid" || already?.status === "refunded" || already?.status === "disputed") return null;
        const today = todayLA();
        // Renewal: a downgrade whose 30-day notice has ended takes effect now. An upgrade or a
        // reactivation after a pause pays for the plan recorded with its charge.
        let planId = sub.planId;
        const downgradeDue = !sub.downgradeEffectiveOn || sub.downgradeEffectiveOn <= today;
        const switched = evt.reason === "renewal" && !!sub.nextPlanId && downgradeDue;
        if (switched) planId = sub.nextPlanId!;
        const special = (evt.reason === "upgrade" || evt.reason === "resume") && already?.planId ? already : null;
        if (special) planId = special.planId!;
        const plan = (await planById(tx, planId))!;
        const initial = evt.reason === "initial";
        // A cancellation whose notice runs into this month: the final month is prorated through the end date. Renewals
        // that fall in a pause add nothing.
        const final = evt.reason === "renewal" && sub.cancelEffectiveOn && sub.cancelEffectiveOn.slice(0, 7) === today.slice(0, 7) ? finalMonth(plan, sub.cancelEffectiveOn) : null;
        const inPause = evt.reason === "renewal" && !!sub.pauseStartsOn && !!sub.resumeOn && today >= sub.pauseStartsOn && today < sub.resumeOn;
        const allocation = initial
          ? sub.initialAllocationCents
          : special
            ? (special.allocationCents ?? 0)
            : evt.reason === "renewal" && !inPause
              ? (final?.allocationCents ?? plan.allocationCents)
              : 0;
        const expected = initial ? sub.initialChargeCents : special ? special.amountCents : (final?.chargeCents ?? plan.priceCents);
        if (evt.reason !== "other" && evt.amountCents !== expected)
          await audit(tx, WEBHOOK, { action: "playpass.amount_mismatch", entityType: "family", entityId: sub.familyId, summary: `Provider collected ${usd(evt.amountCents)} for a ${usd(expected)} Circle membership charge` });
        if (already) await tx.update(playPassCharges).set({ status: "paid", amountCents: evt.amountCents, failureReason: null, updatedAt: new Date() }).where(eq(playPassCharges.id, already.id));
        else
          await tx.insert(playPassCharges).values({
            subscriptionId: sub.id,
            familyId: sub.familyId,
            invoiceRef: evt.invoiceRef,
            chargeRef: evt.chargeRef ?? null,
            reason: initial ? "initial" : evt.reason === "other" ? "other" : evt.reason,
            amountCents: evt.amountCents,
            status: "paid",
            periodStart: initial ? sub.startDate : today.slice(0, 8) + "01",
          });
        if (allocation > 0) {
          const what = initial
            ? `${plan.name} · ${sub.prorationDays === sub.monthDays ? "first month" : `first ${sub.prorationDays} days`}`
            : evt.reason === "upgrade"
              ? `Upgrade to ${plan.name} · rest of ${fmtDate(today, "MMMM")}`
              : evt.reason === "resume"
                ? `${plan.name} · back from your pause`
                : final
                  ? `${plan.name} · final ${final.days} days`
                  : `${plan.name} · ${fmtDate(today, "MMMM yyyy")}`;
          // Yalla Circle: what the family paid, and Yalla's complimentary Circle credit on top, as two grants
          // (complimentary credit is spent first). Legacy plans keep the single grant they were sold with.
          const { purchasedCents, complimentaryCents } = splitAllocation(plan, allocation, expected);
          const base = {
            familyId: sub.familyId,
            account: "play_pass" as const,
            subscriptionId: sub.id,
            planId,
            kind: initial ? ("initial" as const) : ("renewal" as const),
            periodStart: initial ? sub.startDate : special ? today : today.slice(0, 8) + "01",
            createdBy: MEMBERSHIP_BILLING,
          };
          // Purchased value: only from this verified, successful membership payment (once per invoice).
          await allocate(tx, { ...base, source: "membership_payment", amountCents: purchasedCents, sourceRef: `invoice:${evt.invoiceRef}`, note: `${what} · from your membership` });
          if (complimentaryCents > 0)
            await allocate(tx, { ...base, source: "membership_bonus", paidOrigin: false, bonusExpiresOn: PRE_BONUS_EXPIRY_TERMS.has(sub.termsVersion) ? null : lastOfMonth(initial ? sub.startDate : today), amountCents: complimentaryCents, sourceRef: `invoice:${evt.invoiceRef}:${BONUS_REF}`, note: `${what} · Circle credit from Yalla` });
        }
        await tx
          .update(playPassSubscriptions)
          .set({
            planId,
            nextPlanId: switched || evt.reason === "upgrade" ? null : sub.nextPlanId,
            downgradeEffectiveOn: evt.reason === "upgrade" ? null : sub.downgradeEffectiveOn,
            status: "active",
            nextRenewalOn: firstOfNextMonth(initial && sub.startDate > today ? sub.startDate : today),
            lastPaymentFailedAt: null,
            lastFailureReason: null,
            updatedAt: new Date(),
          })
          .where(eq(playPassSubscriptions.id, sub.id));
        await audit(tx, WEBHOOK, { action: initial ? "playpass.activated" : "playpass.renewed", entityType: "family", entityId: sub.familyId, summary: `${plan.name}: ${usd(evt.amountCents)} paid, ${usd(allocation)} added to the wallet` });
        return { sub, plan, allocation, initial, upgraded: evt.reason === "upgrade" && planId !== sub.planId, finalEndOn: final ? sub.cancelEffectiveOn : null };
      });
      if (!res) return "already processed";
      // An upgrade is paid: bill the new price from the next 1st.
      if (res.upgraded && res.sub.subscriptionRef) {
        const billing = membershipBillingFor(res.sub.provider);
        const price = await billing.ensurePrice(res.plan);
        if (price.save) await db.update(playPassPlans).set(price.save).where(eq(playPassPlans.id, res.plan.id));
        await billing.changePrice(res.sub.subscriptionRef, price.priceRef);
      }
      // Remember which card payment this was, so a later refund or dispute can be matched.
      if (!evt.chargeRef) {
        const ref = await membershipBillingFor(res.sub.provider).paymentRefForInvoice(evt.invoiceRef).catch(() => null);
        if (ref) await db.update(playPassCharges).set({ chargeRef: ref }).where(eq(playPassCharges.invoiceRef, evt.invoiceRef));
      }
      // A first Circle payment is a new family's way into the Family Portal: open it before anything else can fail.
      let confirmLink: string | undefined;
      if (res.initial) {
        try {
          const { welcomeNewClient } = await import("@/lib/family-auth");
          const { trustedBaseUrl } = await import("@/lib/base-url");
          confirmLink = (await welcomeNewClient(db, res.sub.familyId, trustedBaseUrl(), "playpass"))?.confirmLink;
        } catch (e) {
          console.error("[portal welcome failed]", (e as Error).message?.slice(0, 160));
        }
      }
      // The final, prorated month is paid: end the membership on its last day (within this period, so nothing is prorated).
      if (res.finalEndOn && res.sub.subscriptionRef) {
        await membershipBillingFor(res.sub.provider)
          .scheduleEnd(res.sub.subscriptionRef, Math.floor(zonedDateTime(addDaysISO(res.finalEndOn, 1), "00:00").getTime() / 1000))
          .catch((e) => console.error("[circle final end failed]", (e as Error).message?.slice(0, 160)));
      }
      // The receipt email. The payment is already recorded, so a problem here is logged rather than failing the webhook
      // (a retry would find the payment processed and skip this step).
      try {
      const w = await walletSummary(db, res.sub.familyId);
      await notifyFamily(db, {
        key: res.initial ? "playpass_welcome" : "playpass_renewal",
        familyId: res.sub.familyId,
        vars: {
          plan: res.plan.name,
          amount: usd(evt.amountCents),
          added: usd(res.allocation),
          balance: usd(w.passCents),
          monthly_price: usd(res.plan.priceCents),
          monthly_allocation: usd(res.plan.allocationCents),
          next_renewal: fmtDate(firstOfNextMonth(res.initial && res.sub.startDate > todayLA() ? res.sub.startDate : todayLA()), "EEEE, MMMM d"),
          month: fmtDate(todayLA(), "MMMM"),
          eligible_services: await (await import("./catalog")).eligibleServicesLabel(db),
          portal_link: `${(await import("@/lib/base-url")).trustedBaseUrl()}/portal/circle`,
          ...(res.initial ? await welcomeExtras(db, res.sub, res.plan, confirmLink) : {}),
        },
        related: { type: "family", id: res.sub.familyId },
      });
      } catch (e) {
        console.error("[circle payment email failed]", (e as Error).message?.slice(0, 160));
        await audit(db, WEBHOOK, { action: "playpass.email_failed", entityType: "family", entityId: res.sub.familyId, summary: `The ${res.initial ? "welcome" : "renewal"} email for a Circle payment couldn’t be sent` }).catch(() => undefined);
      }
      return "membership payment recorded";
    }

    case "membership.invoice_failed": {
      const sub = await findSub(db, { localId: evt.localId, subscriptionRef: evt.subscriptionRef });
      if (!sub) throw new Error(`Unknown Circle subscription ${evt.subscriptionRef ?? evt.localId}`);
      const [already] = await db.select().from(playPassCharges).where(eq(playPassCharges.invoiceRef, evt.invoiceRef));
      if (already?.status === "paid") return "already paid";
      if (already) await db.update(playPassCharges).set({ status: "failed", failureReason: evt.reason, updatedAt: new Date() }).where(eq(playPassCharges.id, already.id));
      else
        await db.insert(playPassCharges).values({ subscriptionId: sub.id, familyId: sub.familyId, invoiceRef: evt.invoiceRef, reason: sub.status === "pending" ? "initial" : "renewal", amountCents: evt.amountCents, status: "failed", failureReason: evt.reason });
      // A first payment that fails never activates; a renewal that fails leaves funds already paid untouched.
      if (sub.status === "active") await db.update(playPassSubscriptions).set({ status: "past_due", updatedAt: new Date() }).where(eq(playPassSubscriptions.id, sub.id));
      await db.update(playPassSubscriptions).set({ lastPaymentFailedAt: new Date(), lastFailureReason: evt.reason }).where(eq(playPassSubscriptions.id, sub.id));
      await audit(db, WEBHOOK, { action: "playpass.payment_failed", entityType: "family", entityId: sub.familyId, summary: `Circle payment of ${usd(evt.amountCents)} failed: ${evt.reason}` });
      if (sub.status !== "pending")
        await notifyFamily(db, { key: "playpass_payment_failed", familyId: sub.familyId, vars: { amount: usd(evt.amountCents), reason: evt.reason }, related: { type: "family", id: sub.familyId } });
      return "membership failure recorded";
    }

    case "membership.subscription_updated": {
      const sub = await findSub(db, { localId: evt.localId, subscriptionRef: evt.subscriptionRef });
      if (!sub) return "ignored";
      const status = evt.ended
        ? sub.status === "pending" || sub.status === "abandoned"
          ? "abandoned"
          : "canceled"
        : evt.status === "active" || evt.status === "trialing"
          ? sub.status === "pending"
            ? "pending" // activates when its first invoice is paid
            : "active"
          : evt.status === "past_due" || evt.status === "unpaid"
            ? "past_due"
            : evt.status === "canceled"
              ? "canceled"
              : evt.status === "incomplete_expired"
                ? "abandoned"
                : sub.status;
      await db
        .update(playPassSubscriptions)
        .set({ status, cancelAtPeriodEnd: evt.cancelAtPeriodEnd, subscriptionRef: sub.subscriptionRef ?? evt.subscriptionRef, canceledAt: status === "canceled" ? (sub.canceledAt ?? new Date()) : sub.canceledAt, updatedAt: new Date() })
        .where(eq(playPassSubscriptions.id, sub.id));
      if (status === "canceled" && sub.status !== "canceled") {
        await audit(db, WEBHOOK, { action: "playpass.ended", entityType: "family", entityId: sub.familyId, summary: "Circle ended. Remaining wallet funds are kept." });
        await notifyFamily(db, {
          key: "playpass_change",
          familyId: sub.familyId,
          vars: { change_summary: "Your Circle membership has ended and won’t renew. Any remaining balance stays in your wallet for Yalla experiences." },
          related: { type: "family", id: sub.familyId },
        });
      }
      return "membership status synced";
    }

    case "membership.charge_refunded":
      return reverseMembershipCharge(db, { paymentRef: evt.paymentRef, refundedTotalCents: evt.amountCents, kind: "refund" });
  }
}

/**
 * A refunded or lost-dispute membership payment takes back the matching share of the wallet
 * allocation it funded (once, however many times the event arrives). If the funds were already
 * spent, the balance can go below zero; that's shown to staff rather than hidden.
 */
export async function reverseMembershipCharge(db: DB, input: { paymentRef: string; refundedTotalCents: number; kind: "refund" | "dispute" }) {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(playPassCharges).where(eq(playPassCharges.chargeRef, input.paymentRef)).for("update");
    if (!c) return "ignored";
    const newly = Math.min(input.refundedTotalCents, c.amountCents) - c.refundedCents;
    if (newly <= 0) return "already reversed";
    await lockFamily(tx, c.familyId);
    const grants = await tx.select().from(walletAllocations).where(inArray(walletAllocations.sourceRef, [`invoice:${c.invoiceRef}`, `invoice:${c.invoiceRef}:${BONUS_REF}`]));
    const total = Math.min(input.refundedTotalCents, c.amountCents);
    // The same share of the contribution and of the complimentary Circle credit it brought.
    for (const alloc of grants) {
      // Share of the allocation matching the share of the payment returned (same rounding as proration).
      const shouldBeReversed = share(alloc.amountCents, total, c.amountCents);
      const [done] = await tx
        .select({ n: sql<number>`coalesce(-sum(${walletEntries.amountCents}), 0)::int` })
        .from(walletEntries)
        .where(and(eq(walletEntries.allocationId, alloc.id), eq(walletEntries.kind, "payment_reversal")));
      const take = shouldBeReversed - done.n;
      if (take > 0)
        await tx.insert(walletEntries).values({
          familyId: c.familyId,
          allocationId: alloc.id,
          kind: "payment_reversal",
          amountCents: -take,
          note: `${input.kind === "refund" ? "Membership payment refunded" : "Membership payment disputed"} (${usd(total)} of ${usd(c.amountCents)})`,
          createdBy: MEMBERSHIP_BILLING,
          idempotencyKey: `reversal:${c.id}:${total}${alloc.source === "membership_bonus" ? ":bonus" : ""}`,
        });
      if (total >= c.amountCents) await tx.update(walletAllocations).set({ reversedAt: new Date() }).where(eq(walletAllocations.id, alloc.id));
    }
    await tx
      .update(playPassCharges)
      .set({ refundedCents: total, status: input.kind === "dispute" ? "disputed" : "refunded", updatedAt: new Date() })
      .where(eq(playPassCharges.id, c.id));
    const w = await walletSummary(tx, c.familyId);
    await audit(tx, WEBHOOK, {
      action: "playpass.payment_reversed",
      entityType: "family",
      entityId: c.familyId,
      summary: `Membership payment ${input.kind === "refund" ? "refunded" : "lost in a dispute"}: ${usd(newly)}. Wallet adjusted to match${w.balanceCents < 0 ? `; balance is now ${usd(w.balanceCents)}` : ""}.`,
    });
    return "membership reversal recorded";
  });
}

/** A dispute on a membership payment: flagged when opened, reversed only if lost. */
export async function membershipDispute(db: DB, input: { paymentRef: string; status: string; amountCents?: number }) {
  const [c] = await db.select().from(playPassCharges).where(eq(playPassCharges.chargeRef, input.paymentRef));
  if (!c) return "ignored";
  if (input.status === "lost") return reverseMembershipCharge(db, { paymentRef: input.paymentRef, refundedTotalCents: input.amountCents ?? c.amountCents, kind: "dispute" });
  await db.update(playPassCharges).set({ status: input.status === "won" ? "paid" : "disputed", updatedAt: new Date() }).where(eq(playPassCharges.id, c.id));
  await audit(db, WEBHOOK, { action: "playpass.dispute", entityType: "family", entityId: c.familyId, summary: `Membership payment dispute: ${input.status}` });
  return "membership dispute recorded";
}

/** Family name and primary guardian (admin lists). */
export async function familyLabel(db: Executor, familyId: string) {
  const [f] = await db.select().from(families).where(eq(families.id, familyId));
  const [g] = await db.select().from(guardians).where(and(eq(guardians.familyId, familyId), eq(guardians.isPrimary, true)));
  return { name: f?.name ?? "", email: g?.email ?? "" };
}
