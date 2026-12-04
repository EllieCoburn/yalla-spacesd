/**
 * Live capacity.
 *
 * A session's used spots =
 *     confirmed booking items
 *   + held items whose checkout hold hasn't expired (and items awaiting approval)
 *   + Club Yalla members whose recurring schedule covers the session
 *   + spots reserved by staff.
 * Effective capacity = capacity + recorded overrides, never above hard capacity.
 * Sessions linked to a shared capacity pool are also limited by everything else in that pool
 * that overlaps in time (e.g. Club Yalla and Yalla Flex sharing a cohort room).
 *
 * Writers lock the affected session and pool rows (SELECT … FOR UPDATE) inside a transaction
 * before reading occupancy, so two families can't take the last spot at the same moment.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Executor, Tx } from "@/lib/db";
import { capacityPools, programs, sessions } from "@/lib/db/schema";

export type Occupancy = {
  booked: number;
  held: number;
  members: number;
  reserved: number;
  used: number;
  /** Of booked + held: children booked by families with an active Yalla Circle membership (fills Circle spots first). */
  circle: number;
};

export type SessionAvailability = {
  sessionId: string;
  capacity: number;
  effectiveCapacity: number;
  hardCapacity: number | null;
  occupancy: Occupancy;
  poolId: string | null;
  poolRemaining: number | null;
  remaining: number;
  /** Spots set aside for Circle families. */
  circleSpots: number;
};

const n = (v: unknown) => Number(v ?? 0);

export async function occupancyFor(db: Executor, sessionIds: string[], now = new Date()): Promise<Map<string, Occupancy>> {
  const out = new Map<string, Occupancy>();
  if (!sessionIds.length) return out;
  const ids = sql`ARRAY[${sql.join(
    sessionIds.map((s) => sql`${s}`),
    sql`, `,
  )}]::text[]`;

  const live = sql`(
        bi.status = 'confirmed'
        OR (bi.status = 'held' AND (
          b.status = 'requested'
          OR (b.status IN ('held', 'pending_payment') AND b.hold_expires_at > ${now.toISOString()}::timestamptz)
        ))
      )`;
  const items = await db.execute<{ session_id: string; booked: number; held: number; circle: number }>(sql`
    SELECT bi.session_id,
      COALESCE(SUM(bi.spots) FILTER (WHERE bi.status = 'confirmed'), 0) AS booked,
      COALESCE(SUM(bi.spots) FILTER (
        WHERE bi.status = 'held' AND (
          b.status = 'requested'
          OR (b.status IN ('held', 'pending_payment') AND b.hold_expires_at > ${now.toISOString()}::timestamptz)
        )
        -- Offers inside an open Flex waitlist spot are counted once, as the spot (below).
        AND NOT EXISTS (SELECT 1 FROM waitlist_chains wc WHERE wc.id = b.waitlist_chain_id AND wc.status = 'open' AND wc.closes_at > ${now.toISOString()}::timestamptz)
      ), 0) AS held,
      COALESCE(SUM(bi.spots) FILTER (WHERE b.circle_member AND ${live}), 0) AS circle
    FROM booking_items bi
    JOIN bookings b ON b.id = bi.booking_id
    WHERE bi.session_id = ANY(${ids})
    GROUP BY bi.session_id`);
  // Flex spots reserved for the waitlist until booking closes for the day.
  const chains = await db.execute<{ session_id: string; spots: number }>(sql`
    SELECT session_id, SUM(spots) AS spots FROM waitlist_chains
    WHERE status = 'open' AND closes_at > ${now.toISOString()}::timestamptz AND session_id = ANY(${ids})
    GROUP BY session_id`);
  const waitlistHeld = new Map([...chains].map((r) => [r.session_id, n(r.spots)]));

  const members = await db.execute<{ session_id: string; members: number }>(sql`
    SELECT s.id AS session_id, COUNT(m.id) AS members
    FROM sessions s
    JOIN memberships m
      ON m.program_id = s.program_id
     AND m.cohort_id = s.cohort_id
     AND EXTRACT(DOW FROM s.local_date)::int = ANY(m.weekdays)
     AND m.starts_on <= s.local_date
     AND (m.ends_on IS NULL OR m.ends_on >= s.local_date)
     AND m.status IN ('active', 'upcoming', 'paused')
     AND (s.starts_at AT TIME ZONE 'America/Los_Angeles')::time < (CASE m.day_length WHEN 'half' THEN TIME '12:00' ELSE TIME '16:30' END)
     AND (s.ends_at AT TIME ZONE 'America/Los_Angeles')::time > TIME '08:30'
    WHERE s.id = ANY(${ids})
      AND NOT EXISTS (
        SELECT 1 FROM membership_exceptions e
        WHERE e.membership_id = m.id AND e.date = s.local_date AND e.releases_spot
      )
    GROUP BY s.id`);

  const reserved = await db.select({ id: sessions.id, reserved: sessions.reservedSpots }).from(sessions).where(inArray(sessions.id, sessionIds));

  for (const r of reserved) out.set(r.id, { booked: 0, held: 0, members: 0, reserved: r.reserved, used: 0, circle: 0 });
  for (const r of items) {
    const o = out.get(r.session_id);
    if (o) {
      o.booked = n(r.booked);
      o.held = n(r.held);
      o.circle = n(r.circle);
    }
  }
  for (const [sid, spots] of waitlistHeld) {
    const o = out.get(sid);
    if (o) o.held += spots;
  }
  for (const r of members) {
    const o = out.get(r.session_id);
    if (o) o.members = n(r.members);
  }
  for (const o of out.values()) o.used = o.booked + o.held + o.members + o.reserved;
  return out;
}

export async function availabilityFor(db: Executor, sessionIds: string[], now = new Date()): Promise<Map<string, SessionAvailability>> {
  const result = new Map<string, SessionAvailability>();
  if (!sessionIds.length) return result;
  const rows = await db.select().from(sessions).where(inArray(sessions.id, sessionIds));

  const overrides = await db.execute<{ session_id: string; extra: number }>(sql`
    SELECT session_id, COALESCE(SUM(extra_spots), 0) AS extra FROM capacity_overrides
    WHERE session_id IN (${sql.join(
      sessionIds.map((s) => sql`${s}`),
      sql`, `,
    )}) GROUP BY session_id`);
  const extra = new Map(overrides.map((o) => [o.session_id, n(o.extra)]));

  // Pool neighbours: other sessions in the same pool that overlap in time.
  const pooled = rows.filter((r) => r.capacityPoolId);
  const neighbours = new Map<string, string[]>();
  let poolCaps = new Map<string, number>();
  if (pooled.length) {
    const poolIds = [...new Set(pooled.map((r) => r.capacityPoolId!))];
    poolCaps = new Map((await db.select().from(capacityPools).where(inArray(capacityPools.id, poolIds))).map((p) => [p.id, p.capacity]));
    // Every live session in these pools across the time span, in one query; overlaps worked out here.
    const from = new Date(Math.min(...pooled.map((s) => s.startsAt.getTime())));
    const to = new Date(Math.max(...pooled.map((s) => s.endsAt.getTime())));
    const inPools = await db
      .select({ id: sessions.id, poolId: sessions.capacityPoolId, startsAt: sessions.startsAt, endsAt: sessions.endsAt })
      .from(sessions)
      .where(
        and(
          inArray(sessions.capacityPoolId, poolIds),
          sql`${sessions.status} <> 'cancelled'`,
          sql`${sessions.startsAt} < ${to.toISOString()}::timestamptz`,
          sql`${sessions.endsAt} > ${from.toISOString()}::timestamptz`,
        ),
      );
    for (const s of pooled)
      neighbours.set(
        s.id,
        inPools.filter((o) => o.poolId === s.capacityPoolId && o.startsAt < s.endsAt && o.endsAt > s.startsAt).map((o) => o.id),
      );
  }
  const allIds = [...new Set([...sessionIds, ...[...neighbours.values()].flat()])];
  const occ = await occupancyFor(db, allIds, now);

  for (const s of rows) {
    const o = occ.get(s.id)!;
    const effective = Math.min(s.capacity + (extra.get(s.id) ?? 0), s.hardCapacity ?? Number.POSITIVE_INFINITY);
    let remaining = effective - o.used;
    let poolRemaining: number | null = null;
    if (s.capacityPoolId) {
      const used = (neighbours.get(s.id) ?? []).reduce((sum, id) => sum + (occ.get(id)?.used ?? 0), 0);
      poolRemaining = (poolCaps.get(s.capacityPoolId) ?? 0) - used;
      remaining = Math.min(remaining, poolRemaining);
    }
    result.set(s.id, {
      sessionId: s.id,
      capacity: s.capacity,
      effectiveCapacity: effective,
      hardCapacity: s.hardCapacity,
      occupancy: o,
      poolId: s.capacityPoolId,
      poolRemaining,
      remaining: Math.max(remaining, 0),
      // Never more than the session's own capacity: Circle spots are part of it, not extra.
      circleSpots: Math.max(0, Math.min(s.circleSpots, effective)),
    });
  }
  return result;
}

/** Locks sessions and their pools in a stable order. Call at the start of any capacity-changing transaction. */
export async function lockSessions(tx: Tx, sessionIds: string[]) {
  const ids = [...new Set(sessionIds)].sort();
  if (!ids.length) return [];
  const locked = await tx.select().from(sessions).where(inArray(sessions.id, ids)).orderBy(sessions.id).for("update");
  const poolIds = [...new Set(locked.map((s) => s.capacityPoolId).filter(Boolean) as string[])].sort();
  if (poolIds.length) await tx.select({ id: capacityPools.id }).from(capacityPools).where(inArray(capacityPools.id, poolIds)).orderBy(capacityPools.id).for("update");
  return locked;
}

/* ── Public availability state ── */

export type PublicState =
  | { state: "available"; remaining: number | null }
  | { state: "limited"; remaining: number; showCount: boolean }
  | { state: "full"; waitlist: boolean }
  | { state: "closed"; reason: string }
  | { state: "not_offered" };

/**
 * Camp Yalla and Happenings (not Yalla Flex, Club Yalla or private events) stop taking bookings ahead
 * of time, so the team is never surprised by a class it has to staff: a session nobody has booked shows
 * Full 24 hours before it starts, and one with at least one booking stays open until 30 minutes before.
 * Families can still join the waitlist. Staff can always book from Admin.
 */
export const AUTO_FULL = { emptyMinutes: 24 * 60, bookedMinutes: 30 } as const;
export const autoFullApplies = (p: { kind: string; slug: string }) => !["drop_in", "membership", "private_event"].includes(p.kind) && p.slug !== "yalla-flex";

/** Why a session reads as full ahead of time, or null. `occupied` = children booked or being paid for. */
export function autoFullReason(session: { startsAt: Date }, program: { kind: string; slug: string }, occupied: number, now = new Date()): string | null {
  if (!autoFullApplies(program)) return null;
  const lead = session.startsAt.getTime() - now.getTime();
  if (occupied <= 0 && lead < AUTO_FULL.emptyMinutes * 60_000) return "No one booked within 24 hours of the start";
  if (lead < AUTO_FULL.bookedMinutes * 60_000) return "Within 30 minutes of the start";
  return null;
}

export function publicState(
  session: { status: string; startsAt: Date; bookingOpensAt: Date | null; bookingClosesAt: Date | null },
  program: Pick<typeof programs.$inferSelect, "status" | "showRemaining" | "lowAvailabilityThreshold" | "waitlistEnabled" | "minNoticeMinutes" | "advanceBookingDays" | "kind" | "slug">,
  remaining: number,
  now = new Date(),
  /** Children booked or being paid for. Given, the ahead-of-time Full rule applies (see AUTO_FULL). */
  occupied?: number | null,
): PublicState {
  if (session.status === "cancelled" || program.status === "archived" || program.status === "draft") return { state: "not_offered" };
  if (session.status === "closed") return { state: "closed", reason: "Closed" };
  if (program.status === "paused") return { state: "closed", reason: "Booking paused" };
  if (session.bookingOpensAt && now < session.bookingOpensAt) return { state: "closed", reason: "Booking not yet open" };
  if (session.bookingClosesAt && now >= session.bookingClosesAt) return { state: "closed", reason: "Booking closed" };
  if (occupied != null && autoFullReason(session, program, occupied, now)) return { state: "full", waitlist: program.waitlistEnabled };
  if (session.startsAt.getTime() - now.getTime() < program.minNoticeMinutes * 60_000) return { state: "closed", reason: "Booking closed" };
  if (program.advanceBookingDays != null && session.startsAt.getTime() - now.getTime() > program.advanceBookingDays * 86400_000)
    return { state: "closed", reason: "Not yet open for booking" };
  if (remaining <= 0) return { state: "full", waitlist: program.waitlistEnabled };
  if (remaining <= program.lowAvailabilityThreshold) return { state: "limited", remaining, showCount: program.showRemaining };
  return { state: "available", remaining: program.showRemaining ? remaining : null };
}
