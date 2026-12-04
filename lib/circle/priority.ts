/**
 * Yalla Circle priority booking.
 *
 * Weekly release (programs with `weeklyRelease` on): each week (Monday to Sunday) opens at the release moment
 * before it — by default Friday 6:00pm Pacific — to families with an active Circle membership, and to everyone
 * once the Circle-only window ends (24 hours by default). Before the release, nobody can book that week online.
 *
 * Circle spots (`sessions.circleSpots`): part of a session's real capacity, set aside for Circle families. A family
 * without an active membership can book only what's left outside them, until the unused-spot release (48 hours
 * before the session by default), when unused Circle spots become available to everyone. Circle families' own
 * bookings fill the Circle spots first, so nothing is ever counted twice or overbooked.
 *
 * Staff bookings (Admin) are never limited by either rule. Every time and setting is in Settings → Yalla Circle.
 *
 * Priority applies to Yalla Flex only (PRIORITY_PROGRAMS), the program in highest demand. Other programs never have a
 * Circle-only window or Circle spots, whatever their settings say. Add a program here if that ever changes.
 */
import type { Executor } from "@/lib/db";
import { getPolicy } from "@/lib/ops/settings";
import { addDaysISO, fmtDate, fmtTime, todayLA, weekdayOf, zonedDateTime } from "@/lib/time";

/** Programs with Circle priority booking: Yalla Flex. */
export const PRIORITY_PROGRAMS = new Set(["yalla-flex"]);
export const hasPriority = (slug: string | null | undefined) => !!slug && PRIORITY_PROGRAMS.has(slug);

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

export type ReleaseConfig = { weekday: number; time: string; windowHours: number; unusedReleaseHours: number };

export async function releaseConfig(db: Executor): Promise<ReleaseConfig> {
  const day = String(await getPolicy(db, "circle.releaseWeekday")).toLowerCase();
  const time = String(await getPolicy(db, "circle.releaseTime"));
  return {
    weekday: Math.max(0, WEEKDAYS.indexOf(day as (typeof WEEKDAYS)[number])),
    time: /^\d{1,2}:\d{2}$/.test(time) ? time.padStart(5, "0") : "18:00",
    windowHours: Math.max(0, Number(await getPolicy(db, "circle.priorityWindowHours")) || 0),
    unusedReleaseHours: Math.max(0, Number(await getPolicy(db, "circle.designatedReleaseHours")) || 0),
  };
}

/** The Monday of the week a date falls in (weeks run Monday to Sunday). */
export const weekStartOf = (localDate: string) => addDaysISO(localDate, -((weekdayOf(localDate) + 6) % 7));

/** When a week opens: to Circle families at the release, and to everyone after the Circle-only window. */
export function releaseFor(localDate: string, cfg: ReleaseConfig) {
  const monday = weekStartOf(localDate);
  // The configured weekday in the days before that Monday (a Monday release means the Monday a week earlier).
  const back = (1 - cfg.weekday + 7) % 7 || 7;
  const releaseDate = addDaysISO(monday, -back);
  const memberOpensAt = zonedDateTime(releaseDate, cfg.time);
  return { weekStart: monday, releaseDate, memberOpensAt, publicOpensAt: new Date(memberOpensAt.getTime() + cfg.windowHours * 3600_000) };
}

/** A short "Friday 6:00pm" for family-facing text. */
export const whenLabel = (d: Date) => `${fmtDate(todayLA(d), "EEEE, MMMM d")} at ${fmtTime(d)}`;

/**
 * Whether a family may book a session online yet. Null = yes; otherwise a reason and when it opens to them.
 * Only programs with the weekly release on are affected.
 */
export function releaseGate(
  session: { localDate: string },
  program: { weeklyRelease: boolean; slug: string },
  viewer: { member: boolean },
  cfg: ReleaseConfig,
  now = new Date(),
): { reason: string; opensAt: Date; circleFirst: boolean } | null {
  if (!program.weeklyRelease || !hasPriority(program.slug)) return null;
  const r = releaseFor(session.localDate, cfg);
  if (now >= r.publicOpensAt) return null;
  if (viewer.member && now >= r.memberOpensAt) return null;
  if (now < r.memberOpensAt)
    return { reason: `Opens ${whenLabel(r.memberOpensAt)}${cfg.windowHours > 0 ? " for Circle families" : ""}`, opensAt: viewer.member ? r.memberOpensAt : r.publicOpensAt, circleFirst: cfg.windowHours > 0 };
  return { reason: `Circle priority booking · opens to everyone ${whenLabel(r.publicOpensAt)}`, opensAt: r.publicOpensAt, circleFirst: true };
}

/**
 * Spots a family without an active membership can't take right now: the session's unused Circle spots, until the
 * unused-spot release. Members are never limited by this.
 */
export function circleProtected(session: { startsAt: Date }, avail: { circleSpots: number; occupancy: { circle: number } }, cfg: ReleaseConfig, now = new Date()) {
  if (avail.circleSpots <= 0) return 0;
  if (cfg.unusedReleaseHours > 0 && session.startsAt.getTime() - now.getTime() <= cfg.unusedReleaseHours * 3600_000) return 0;
  if (cfg.unusedReleaseHours === 0 && now >= session.startsAt) return 0;
  return Math.max(0, avail.circleSpots - avail.occupancy.circle);
}

/** What a family can book on a session: all that's left for members, less unused Circle spots for everyone else. */
export function remainingFor(session: { startsAt: Date }, avail: { remaining: number; circleSpots: number; occupancy: { circle: number } }, viewer: { member: boolean }, cfg: ReleaseConfig, now = new Date()) {
  if (viewer.member) return avail.remaining;
  return Math.max(0, avail.remaining - circleProtected(session, avail, cfg, now));
}
