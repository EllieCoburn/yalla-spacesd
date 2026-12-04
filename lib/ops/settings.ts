/**
 * Business policies. Nothing here is assumed: every policy that affects families or money
 * starts with a conservative default and is flagged "needs your decision" until someone at
 * Yalla saves it in Settings → Policies.
 */
import { eq, inArray, sql } from "drizzle-orm";
import { audit, diff, OpsError, type Actor } from "@/lib/audit";
import type { Executor } from "@/lib/db";
import { capacityPools, cohorts, locations, sessions, settings } from "@/lib/db/schema";

type PolicyDef<T> = { label: string; help: string; default: T; decision: boolean; group: string; options?: { value: string; label: string }[] };

export const POLICIES = {
  "booking.holdMinutes": {
    group: "Booking",
    label: "Checkout hold (minutes)",
    help: "How long spots are held while a family completes checkout. Expired holds release automatically. Keep it at 35 or more: Stripe’s payment page stays open for at least 31 minutes, and a family still paying shouldn’t lose their spot.",
    default: 35,
    decision: false,
  } as PolicyDef<number>,
  "tours.groupCapacity": {
    group: "Booking",
    label: "Group tour size (families)",
    help: "How many families can sign up for each group tour (4:30pm on the 1st and 3rd Tuesday). When a tour is full, families can join its waitlist and get the first place that opens.",
    default: 5,
    decision: false,
  } as PolicyDef<number>,
  "notifications.staffEmails": {
    group: "Notifications",
    label: "Send website messages to",
    help: "A shared inbox that gets every team email: bookings, cancellations, website messages and new Family Portal accounts (separate several addresses with commas). To choose which emails a team member gets, use Settings → Staff & roles → Team emails instead. Website messages are also kept in Admin → Inbox.",
    default: "hello@yallaspacesd.com",
    decision: false,
  } as PolicyDef<string>,
  "notifications.flexThankYou": {
    group: "Notifications",
    label: "Send the Yalla Flex first-day thank-you email",
    help: "At about 6pm on a new Flex family’s first day, they get one thank-you from Team Yalla with the BACKTOPLAY10 code (10% off their next Flex booking, once per family). Not sent if the child was marked absent, or if the code has been turned off in Billing → Discounts.",
    default: true,
    decision: false,
  } as PolicyDef<boolean>,
  "notifications.flexWelcome": {
    group: "Notifications",
    label: "Send the Yalla Flex first-day welcome email",
    help: "The evening before a new Flex family’s first visit (about 6pm), they get one welcome letter from Team Yalla with their times, what to bring, door codes, Wi-Fi, Brightwheel, parking and extras. It replaces that evening’s reminder for their Flex day. Families who book later (that evening or the same morning) get it as soon as they book.",
    default: true,
    decision: false,
  } as PolicyDef<boolean>,
  "notifications.campWelcome": {
    group: "Notifications",
    label: "Send the Camp Yalla first-day welcome email",
    help: "The evening before a new camp family’s first camp day (about 6pm), they get one welcome letter from Team Yalla with drop-off and pickup times, what to bring for each child’s age group, the front door code, kiosk check-in, parking and extras. It replaces that evening’s reminder for their camp day. Families who book later (that evening or the same morning) get it as soon as they book.",
    default: true,
    decision: false,
  } as PolicyDef<boolean>,
  "notifications.membershipEmails": {
    group: "Notifications",
    label: "Send membership messages to",
    help: "Club Yalla applications and Circle activity (new members, plan changes, cancellations, pauses and failed payments) are emailed here, and families’ replies to Circle and application emails come here too.",
    default: "membership@yallaspacesd.com",
    decision: false,
  } as PolicyDef<string>,
  "booking.failedPaymentHoldHours": {
    group: "Booking",
    label: "Hold after a failed payment (hours)",
    help: "If a payment fails, the family’s spots stay held this many hours from the time they booked, so they can resolve it.",
    default: 12,
    decision: false,
  } as PolicyDef<number>,
  "booking.creditCutoffHours": {
    group: "Booking",
    label: "Cancellation credit cutoff (hours)",
    help: "Families who cancel at least this many hours before a reservation begins get the amount paid back as Yalla Wallet credit (paid value: it doesn’t expire). Later cancellations and no-shows aren’t credited; staff can still add a courtesy credit for illness.",
    default: 24,
    decision: false,
  } as PolicyDef<number>,
  "booking.yallaCancelBonusPercent": {
    group: "Booking",
    label: "Bonus when a family takes credit after Yalla cancels (%)",
    help: "When Yalla cancels a paid reservation, families choose a full refund or Yalla Wallet credit plus this percentage.",
    default: 5,
    decision: false,
  } as PolicyDef<number>,
  "attendance.lateGraceMinutes": {
    group: "Attendance",
    label: "Late departure grace period (minutes)",
    help: "Minutes after a reserved session ends before a late fee applies.",
    default: 5,
    decision: false,
  } as PolicyDef<number>,
  "attendance.latePeriodMinutes": {
    group: "Attendance",
    label: "Late fee period (minutes)",
    help: "After the grace period, the late fee is charged for each period (or part of one).",
    default: 10,
    decision: false,
  } as PolicyDef<number>,
  "attendance.lateFeeCents": {
    group: "Attendance",
    label: "Late fee per period (cents)",
    help: "The suggested fee for each late period after the grace period. 1000 = $10. Late sign-outs are flagged for an admin to review (Billing → Late sign-outs); nothing is charged unless they approve it.",
    default: 1000,
    decision: false,
  } as PolicyDef<number>,
  "booking.refundOnCancel": {
    group: "Booking",
    label: "Refunds when a booking is cancelled",
    help: "Cancelling never issues a refund by itself. Choose whether staff should be prompted to refund, offer credit, or neither.",
    default: "prompt",
    decision: true,
    options: [
      { value: "prompt", label: "Prompt staff to decide each time" },
      { value: "credit", label: "Suggest account credit" },
      { value: "none", label: "No refund or credit suggested" },
    ],
  } as PolicyDef<string>,
  "membership.absenceReleasesSpot": {
    group: "Club Yalla",
    label: "Absences release the spot for drop-in resale",
    help: "When a member is marked absent ahead of time, may that spot be sold as Yalla Flex?",
    default: false,
    decision: true,
  } as PolicyDef<boolean>,
  "membership.makeupDays": {
    group: "Club Yalla",
    label: "Makeup days",
    help: "Whether members can make up missed days, and how.",
    default: "not_offered",
    decision: true,
    options: [
      { value: "not_offered", label: "Not offered" },
      { value: "same_month", label: "Within the same month, subject to space" },
      { value: "staff_discretion", label: "At staff discretion" },
    ],
  } as PolicyDef<string>,
  "membership.proration": {
    group: "Club Yalla",
    label: "Proration for mid-period starts and changes",
    help: "How the first or changed billing period is charged.",
    default: "none",
    decision: true,
    options: [
      { value: "none", label: "No proration (full period)" },
      { value: "daily", label: "Prorate by scheduled days" },
      { value: "staff_discretion", label: "Staff decide each time" },
    ],
  } as PolicyDef<string>,
  "membership.pause": {
    group: "Club Yalla",
    label: "Membership pauses",
    help: "Yalla’s policy: Club Yalla memberships can’t be paused. When a membership is canceled, the spot goes to the next family on the waitlist. Keep this set to “Not offered”.",
    default: "not_offered",
    decision: true,
    options: [
      { value: "not_offered", label: "Not offered" },
      { value: "hold_spot", label: "Allowed; spot is held (billing continues unless staff adjust)" },
      { value: "release_spot", label: "Allowed; spot may be released" },
    ],
  } as PolicyDef<string>,
  "billing.siblingDiscountPercent": {
    group: "Billing",
    label: "Sibling discount (%)",
    help: "Taken off each additional child booked into the same program on the same day (camp, Yalla Flex, Happenings), across age groups. After Hours uses its family rate instead. 0 = none.",
    default: 10,
    decision: true,
  } as PolicyDef<number>,
  "billing.taxPercent": {
    group: "Billing",
    label: "Tax rate (%)",
    help: "Applied to taxable line items. Confirm with your accountant; childcare is often exempt.",
    default: 0,
    decision: true,
  } as PolicyDef<number>,
  "billing.depositsEnabled": {
    group: "Billing",
    label: "Deposits and installment plans",
    help: "Allow programs with a deposit amount to collect it first and the balance later.",
    default: false,
    decision: true,
  } as PolicyDef<boolean>,
  "waitlist.autoOfferDefault": {
    group: "Waitlist",
    label: "Automatic waitlist offers",
    help: "When a spot opens, automatically offer it to the next eligible family (programs can override).",
    default: false,
    decision: true,
  } as PolicyDef<boolean>,
  "playpass.siblingDiscountWithWallet": {
    group: "Yalla Circle",
    label: "Sibling discount for Circle families",
    help: "Whether the sibling discount (Billing) also applies to Circle-eligible sessions for a family with Circle balance. Off means members pay the published per-child price (and get the Circle member saving on anything beyond their balance instead). The After Hours family rate is part of the published price and always applies.",
    default: false,
    decision: true,
  } as PolicyDef<boolean>,
  "circle.memberDiscountPercent": {
    group: "Yalla Circle",
    label: "Member saving on bookings beyond the balance (%)",
    help: "Circle members pay this much less on whatever their Circle balance doesn’t cover, on anything booked on the website. It never applies to what the balance pays for. 0 turns it off.",
    default: 5,
    decision: false,
  } as PolicyDef<number>,
  "circle.memberDiscountStacks": {
    group: "Yalla Circle",
    label: "Combine the member saving with other discounts",
    help: "On (the default): Circle members always get the member saving on what their balance doesn’t cover, as well as any sibling discount, family rate or code. Off: an item with another discount doesn’t also get it.",
    default: true,
    decision: false,
  } as PolicyDef<boolean>,
  "circle.releaseWeekday": {
    group: "Yalla Circle",
    label: "Weekly calendar release day",
    help: "The day next week’s booking calendar opens to Circle families (Pacific time), for programs set to release weekly in Admin → Yalla Circle → Priority booking.",
    default: "friday",
    decision: false,
    options: ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((d) => ({ value: d, label: d[0].toUpperCase() + d.slice(1) })),
  } as PolicyDef<string>,
  "circle.releaseTime": {
    group: "Yalla Circle",
    label: "Weekly calendar release time (24-hour, Pacific)",
    help: "When the weekly release happens on that day, e.g. 18:00 for 6pm. Circle families can book next week’s days from this moment.",
    default: "18:00",
    decision: false,
  } as PolicyDef<string>,
  "circle.priorityWindowHours": {
    group: "Yalla Circle",
    label: "Circle-only booking window (hours)",
    help: "How long after the weekly release only Circle families can book next week’s days. Everyone else can book once it ends. 0 opens the calendar to everyone at the release.",
    default: 24,
    decision: false,
  } as PolicyDef<number>,
  "circle.designatedReleaseHours": {
    group: "Yalla Circle",
    label: "Release unused Circle spots (hours before the session)",
    help: "Spots set aside for Circle families that are still free this many hours before a session starts become bookable by everyone. 0 keeps them for Circle families until the session starts.",
    default: 48,
    decision: false,
  } as PolicyDef<number>,
  "circle.lowBalanceCents": {
    group: "Yalla Circle",
    label: "Low balance reminder below ($, in cents)",
    help: "When a booking brings a Circle family’s balance below this, they get one gentle reminder (at most once per month). 0 turns it off.",
    default: 5000,
    decision: false,
  } as PolicyDef<number>,
  "security.requireMfaForOwners": {
    group: "Security",
    label: "Require two-step verification for owners",
    help: "Owners must set up an authenticator app before using the portal (enforced on production).",
    default: true,
    decision: false,
  } as PolicyDef<boolean>,
} as const;

export type PolicyKey = keyof typeof POLICIES;
type PolicyValue<K extends PolicyKey> = (typeof POLICIES)[K]["default"];

export async function getPolicy<K extends PolicyKey>(db: Executor, key: K): Promise<PolicyValue<K>> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return (row ? row.value : POLICIES[key].default) as PolicyValue<K>;
}

export async function listPolicies(db: Executor) {
  const keys = Object.keys(POLICIES) as PolicyKey[];
  const rows = await db.select().from(settings).where(inArray(settings.key, keys));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return keys.map((key) => {
    const def = POLICIES[key];
    const row = byKey.get(key);
    return {
      key,
      ...def,
      value: row ? row.value : def.default,
      needsDecision: def.decision && !row,
      updatedAt: row?.updatedAt ?? null,
      updatedBy: row?.updatedBy ?? null,
    };
  });
}

export async function setPolicy(db: Executor, actor: Actor, key: PolicyKey, value: unknown) {
  const before = await getPolicy(db, key);
  await db
    .insert(settings)
    .values({ key, value, updatedBy: actor.name })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date(), updatedBy: actor.name } });
  await audit(db, actor, {
    action: "settings.policy",
    entityType: "setting",
    entityId: key,
    summary: `Set “${POLICIES[key].label}”`,
    changes: { [key]: { from: before, to: value } },
  });
}

/* ── Operating hours ── */

export type OperatingHours = { day: number; open: string | null; close: string | null }[];
export const DEFAULT_HOURS: OperatingHours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: day >= 1 && day <= 5 ? "08:00" : null, close: day >= 1 && day <= 5 ? "16:30" : null }));

export async function getOperatingHours(db: Executor): Promise<{ hours: OperatingHours; saved: boolean }> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "operations.hours"));
  return { hours: (row?.value as OperatingHours) ?? DEFAULT_HOURS, saved: !!row };
}

export async function setOperatingHours(db: Executor, actor: Actor, hours: OperatingHours) {
  for (const h of hours) {
    if ((h.open && !h.close) || (!h.open && h.close)) throw new OpsError("invalid", "Give both opening and closing times, or leave both empty for closed days.");
    if (h.open && h.close && h.close <= h.open) throw new OpsError("invalid", "Closing time must be after opening time.");
  }
  await db
    .insert(settings)
    .values({ key: "operations.hours", value: hours, updatedBy: actor.name })
    .onConflictDoUpdate({ target: settings.key, set: { value: hours, updatedAt: new Date(), updatedBy: actor.name } });
  await audit(db, actor, { action: "settings.hours", entityType: "setting", entityId: "operations.hours", summary: "Updated operating hours" });
}

/* ── Locations, cohorts & capacity pools ── */

export async function saveLocation(db: Executor, actor: Actor, input: { id?: string; name: string; address?: string | null; arrivalInstructions?: string | null; active: boolean }) {
  if (!input.name.trim()) throw new OpsError("invalid", "Name the location.");
  const values = { name: input.name.trim(), address: input.address?.trim() || null, arrivalInstructions: input.arrivalInstructions?.trim() || null, active: input.active };
  if (input.id) {
    const [before] = await db.select().from(locations).where(eq(locations.id, input.id));
    await db.update(locations).set(values).where(eq(locations.id, input.id));
    await audit(db, actor, { action: "settings.location", entityType: "location", entityId: input.id, summary: `Updated location ${values.name}`, changes: diff(before ?? {}, values) });
  } else {
    const [l] = await db.insert(locations).values(values).returning();
    await audit(db, actor, { action: "settings.location", entityType: "location", entityId: l.id, summary: `Added location ${values.name}` });
  }
}

export async function saveCohort(
  db: Executor,
  actor: Actor,
  input: { id?: string; name: string; minAgeMonths?: number | null; maxAgeMonths?: number | null; ratio?: string | null; maxSize?: number | null; locationId?: string | null; sortOrder?: number; active: boolean },
) {
  if (!input.name.trim()) throw new OpsError("invalid", "Name the cohort.");
  if (input.minAgeMonths != null && input.maxAgeMonths != null && input.maxAgeMonths < input.minAgeMonths) throw new OpsError("invalid", "The maximum age must be at least the minimum age.");
  if (input.ratio && !/^\d+:\d+$/.test(input.ratio)) throw new OpsError("invalid", "Write ratios like 1:4.");
  const values = {
    name: input.name.trim(),
    minAgeMonths: input.minAgeMonths ?? null,
    maxAgeMonths: input.maxAgeMonths ?? null,
    ratio: input.ratio || null,
    maxSize: input.maxSize ?? null,
    locationId: input.locationId || null,
    sortOrder: input.sortOrder ?? 0,
    active: input.active,
  };
  if (input.id) {
    const [before] = await db.select().from(cohorts).where(eq(cohorts.id, input.id));
    await db.update(cohorts).set(values).where(eq(cohorts.id, input.id));
    await audit(db, actor, { action: "settings.cohort", entityType: "cohort", entityId: input.id, summary: `Updated cohort ${values.name}`, changes: diff(before ?? {}, values) });
  } else {
    const [c] = await db.insert(cohorts).values(values).returning();
    await audit(db, actor, { action: "settings.cohort", entityType: "cohort", entityId: c.id, summary: `Added cohort ${values.name}` });
  }
}

/** Changing a pool's capacity affects live availability, so it's audited as a capacity change. */
export async function savePool(db: Executor, actor: Actor, input: { id?: string; name: string; capacity: number; locationId?: string | null; description?: string | null }) {
  if (!input.name.trim()) throw new OpsError("invalid", "Name the capacity pool.");
  if (!Number.isInteger(input.capacity) || input.capacity < 1) throw new OpsError("invalid", "Capacity must be a whole number of at least 1.");
  const values = { name: input.name.trim(), capacity: input.capacity, locationId: input.locationId || null, description: input.description?.trim() || null };
  if (input.id) {
    const [before] = await db.select().from(capacityPools).where(eq(capacityPools.id, input.id));
    await db.update(capacityPools).set(values).where(eq(capacityPools.id, input.id));
    await audit(db, actor, {
      action: "capacity.pool",
      entityType: "capacity_pool",
      entityId: input.id,
      summary: `Updated capacity pool ${values.name}${before && before.capacity !== values.capacity ? ` (capacity ${before.capacity} → ${values.capacity})` : ""}`,
      changes: diff(before ?? {}, values),
    });
  } else {
    const [p] = await db.insert(capacityPools).values(values).returning();
    await audit(db, actor, { action: "capacity.pool", entityType: "capacity_pool", entityId: p.id, summary: `Added capacity pool ${values.name} (${values.capacity})` });
  }
}

export async function poolUsage(db: Executor) {
  const rows = await db
    .select({ poolId: sessions.capacityPoolId, n: sql<number>`count(*)::int` })
    .from(sessions)
    .where(sql`${sessions.capacityPoolId} IS NOT NULL AND ${sessions.localDate} >= current_date`)
    .groupBy(sessions.capacityPoolId);
  return new Map(rows.map((r) => [r.poolId!, r.n]));
}

export async function setSettingValue(db: Executor, key: string, value: unknown, actor: Actor) {
  await db
    .insert(settings)
    .values({ key, value, updatedBy: actor.name })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date(), updatedBy: actor.name } });
}
