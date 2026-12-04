/**
 * Real hours for the "What could your week look like?" planner: for each program, the session times it most often
 * runs in the coming weeks (from the booking system, never typed in). A program with no upcoming sessions is left
 * out, so the planner never shows something that can't be booked.
 */
import { and, eq, gte, lte } from "drizzle-orm";
import type { Executor } from "@/lib/db";
import { programs, sessions } from "@/lib/db/schema";
import { addonsFor } from "@/lib/booking/addons";
import { addDaysISO, todayLA } from "@/lib/time";
import { attendanceOf } from "@/lib/programs/attendance";
import type { PriceBook } from "./catalog";
import type { WeekBlock, WeekExample } from "@/components/circle/WeekPlanner";
import { WEEK_CHILD, WEEK_SCENARIOS, WEEK_SLUG, type WeekItem } from "@/content/circle";

export type ProgramHours = { slug: string; name: string; start: string; end: string; halfEnd: string | null; weekdays: number[] };

const hm = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

export async function programHours(db: Executor, slugs: string[]): Promise<Record<string, ProgramHours>> {
  const today = todayLA();
  const rows = await db
    .select({ slug: programs.slug, name: programs.name, kind: programs.kind, startsAt: sessions.startsAt, endsAt: sessions.endsAt, localDate: sessions.localDate })
    .from(sessions)
    .innerJoin(programs, eq(programs.id, sessions.programId))
    .where(and(gte(sessions.localDate, today), lte(sessions.localDate, addDaysISO(today, 56)), eq(programs.status, "published")));
  const out: Record<string, ProgramHours> = {};
  for (const slug of slugs) {
    const mine = rows.filter((r) => r.slug === slug);
    if (!mine.length) continue;
    // The most common start and end; ties go to the earliest start (a morning session).
    const count = new Map<string, number>();
    for (const r of mine) count.set(`${hm(r.startsAt)}-${hm(r.endsAt)}`, (count.get(`${hm(r.startsAt)}-${hm(r.endsAt)}`) ?? 0) + 1);
    const [best] = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const [start, end] = best[0].split("-");
    const half = addonsFor(mine[0].kind, slug).find((a) => a.dayLength === "half" && a.endsAfterStartMinutes);
    const [h, m] = start.split(":").map(Number);
    const halfEnd = half ? `${String(Math.floor((h * 60 + m + half.endsAfterStartMinutes!) / 60)).padStart(2, "0")}:${String((h * 60 + m + half.endsAfterStartMinutes!) % 60).padStart(2, "0")}` : null;
    const weekdays = [...new Set(mine.map((r) => (new Date(`${r.localDate}T12:00:00Z`).getUTCDay() + 6) % 7))].sort();
    out[slug] = { slug, name: mine[0].name, start, end, halfEnd, weekdays };
  }
  return out;
}


const TITLE: Record<WeekItem["service"], string> = {
  "flex-full": "Yalla Flex · full day",
  "flex-half": "Yalla Flex · half day",
  weekend: "Weekend Play",
  evening: "After Hours",
  immersive: "Immersive Play",
  happening: "Yalla Happenings",
};
const TONE: Record<WeekItem["service"], WeekBlock["tone"]> = { "flex-full": "full", "flex-half": "half", weekend: "weekend", evening: "evening", immersive: "immersive", happening: "happening" };
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const clock = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}${h >= 12 ? "pm" : "am"}`;
};

/**
 * The example weeks, priced at today's rates for the example child and placed at the programs' real hours. A booking
 * whose program isn't on the calendar that weekday right now is left out, and a week needs two bookings to show.
 */
export function resolveWeeks(book: PriceBook, hours: Record<string, ProgramHours>): WeekExample[] {
  const child = book.flex?.find((g) => g.key === WEEK_CHILD.group);
  return WEEK_SCENARIOS.map((sc) => ({
    key: sc.key,
    title: sc.title,
    story: sc.story,
    blocks: sc.items.flatMap((it): WeekBlock[] => {
      const slug = WEEK_SLUG[it.service];
      const h = hours[slug];
      if (!h || !h.weekdays.includes(it.day)) return [];
      const flex = it.service === "flex-full" || it.service === "flex-half";
      const svc = book.services.find((x) => x.slug === slug);
      const cents = flex ? (it.service === "flex-full" ? child?.fullCents : child?.halfCents) : svc?.cents;
      if (cents == null) return [];
      const start = toMin(h.start);
      const end = it.service === "flex-half" && h.halfEnd ? toMin(h.halfEnd) : toMin(h.end);
      return [{ day: it.day, title: TITLE[it.service], time: `${clock(start)} – ${clock(end)}`, start, end, cents, tone: TONE[it.service], attend: attendanceOf(slug), href: svc?.href ?? (flex ? "/programs/yalla-flex" : "/book") }];
    }),
  })).filter((w) => w.blocks.length >= 2);
}
