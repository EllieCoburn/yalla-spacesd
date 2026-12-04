/**
 * Yalla Circle priority booking: the weekly release (Circle families first, then everyone), Circle spots carved out
 * of real capacity, the unused-spot release, and the release email sent once per week. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { createHold } from "@/lib/ops/bookings";
import { availabilityFor } from "@/lib/ops/capacity";
import { listPublicSessions } from "@/lib/ops/public-booking";
import { setSettingValue } from "@/lib/ops/settings";
import { releaseConfig, releaseFor, remainingFor, weekStartOf } from "@/lib/circle/priority";
import { sendWeeklyRelease } from "@/lib/circle/release";
import { addDaysISO, todayLA, zonedDateTime } from "@/lib/time";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);
afterEach(() => vi.useRealTimers());

/** An active Circle membership without going through billing (priority rules only look at status). */
async function makeMember(familyId: string) {
  const [plan] = await db().insert(s.playPassPlans).values({ tier: "circle-500", name: "Circle 500", priceCents: 50000, allocationCents: 55000, minExperiences: 0 }).returning();
  await db()
    .insert(s.playPassSubscriptions)
    .values({
      familyId,
      planId: plan.id,
      status: "active",
      provider: "test",
      startDate: todayLA(),
      prorationDays: 30,
      monthDays: 30,
      initialChargeCents: 50000,
      initialAllocationCents: 55000,
      termsVersion: "t",
      termsAcceptedAt: new Date(),
      termsAcceptedBy: "test",
    });
}

const hold = (familyId: string, sessionId: string, childId: string, source: "public" | "admin" = "public", now?: Date) =>
  createHold(db(), owner, { familyId, items: [{ sessionId, childId }], source, acknowledgePaperwork: true, now });

describe("release timing", () => {
  it("opens each Monday–Sunday week on the Friday before at 6pm Pacific, to everyone 24 hours later", async () => {
    const cfg = await releaseConfig(db());
    const r = releaseFor("2027-01-13", cfg); // a Wednesday
    expect(r.weekStart).toBe("2027-01-11");
    expect(r.releaseDate).toBe("2027-01-08");
    expect(r.memberOpensAt.toISOString()).toBe(zonedDateTime("2027-01-08", "18:00").toISOString());
    expect(r.publicOpensAt.getTime() - r.memberOpensAt.getTime()).toBe(24 * 3600_000);
    expect(weekStartOf("2027-01-17")).toBe("2027-01-11");
  });

  it("follows the settings: a Thursday 7:30pm release with a 12-hour window", async () => {
    await setSettingValue(db(), "circle.releaseWeekday", "thursday", owner);
    await setSettingValue(db(), "circle.releaseTime", "19:30", owner);
    await setSettingValue(db(), "circle.priorityWindowHours", 12, owner);
    const r = releaseFor("2027-01-13", await releaseConfig(db()));
    expect(r.releaseDate).toBe("2027-01-07");
    expect(r.memberOpensAt.toISOString()).toBe(zonedDateTime("2027-01-07", "19:30").toISOString());
    expect(r.publicOpensAt.getTime() - r.memberOpensAt.getTime()).toBe(12 * 3600_000);
  });
});

describe("weekly release gate", () => {
  async function setup() {
    const p = await program({ kind: "drop_in", slug: "yalla-flex", weeklyRelease: true });
    const day = addDaysISO(weekStartOf(todayLA()), 14 + 2); // a Wednesday two weeks out
    const sess = await session(p.id, { capacity: 4, localDate: day, startsAt: zonedDateTime(day, "08:30"), endsAt: zonedDateTime(day, "16:30") });
    const r = releaseFor(day, await releaseConfig(db()));
    return { p, sess, r };
  }

  it("before the release nobody can book online; staff still can", async () => {
    const { sess, r } = await setup();
    const before = new Date(r.memberOpensAt.getTime() - 60_000);
    const m = await family("Member");
    await makeMember(m.family.id);
    await expect(hold(m.family.id, sess.id, m.children[0].id, "public", before)).rejects.toThrow(/Opens/);
    const g = await family("Guest");
    await expect(hold(g.family.id, sess.id, g.children[0].id, "public", before)).rejects.toThrow(/Opens/);
    await expect(hold(g.family.id, sess.id, g.children[0].id, "admin", before)).resolves.toBeTruthy();
  });

  it("in the Circle window only members can book; afterwards everyone can", async () => {
    const { sess, r } = await setup();
    const during = new Date(r.memberOpensAt.getTime() + 3600_000);
    const after = new Date(r.publicOpensAt.getTime() + 60_000);
    const m = await family("Member");
    await makeMember(m.family.id);
    const g = await family("Guest");
    await expect(hold(g.family.id, sess.id, g.children[0].id, "public", during)).rejects.toThrow(/Circle priority booking/);
    const mh = await hold(m.family.id, sess.id, m.children[0].id, "public", during);
    expect(mh.booking.circleMember).toBe(true);
    await expect(hold(g.family.id, sess.id, g.children[0].id, "public", after)).resolves.toBeTruthy();
  });

  it("the public calendar shows each viewer their own state", async () => {
    const { sess, r } = await setup();
    const during = new Date(r.memberOpensAt.getTime() + 3600_000);
    const guest = (await listPublicSessions(db(), { from: sess.localDate, to: sess.localDate, now: during })).find((x) => x.id === sess.id)!;
    expect(guest.state.state).toBe("closed");
    const member = (await listPublicSessions(db(), { from: sess.localDate, to: sess.localDate, now: during, member: true })).find((x) => x.id === sess.id)!;
    expect(member.state.state).not.toBe("closed");
    expect(member.circleNote).toBe("Circle priority booking");
  });

  it("programs without the weekly release aren't affected", async () => {
    const p = await program({ kind: "drop_in" });
    const sess = await session(p.id, { capacity: 2 });
    const g = await family("Guest");
    await expect(hold(g.family.id, sess.id, g.children[0].id)).resolves.toBeTruthy();
  });
});

describe("Circle spots", () => {
  it("are part of capacity: non-members can book only the rest; members can use them", async () => {
    const p = await program({ kind: "drop_in" });
    const sess = await session(p.id, { capacity: 3, circleSpots: 2 }, 10);
    const g1 = await family("Guest1");
    const g2 = await family("Guest2");
    await hold(g1.family.id, sess.id, g1.children[0].id);
    await expect(hold(g2.family.id, sess.id, g2.children[0].id)).rejects.toThrow(/set aside for Yalla Circle families/);
    const m1 = await family("M1");
    const m2 = await family("M2");
    await makeMember(m1.family.id);
    await makeMember(m2.family.id);
    await hold(m1.family.id, sess.id, m1.children[0].id);
    await hold(m2.family.id, sess.id, m2.children[0].id);
    // Three children booked on a three-spot session: full for everyone, never overbooked.
    const a = (await availabilityFor(db(), [sess.id])).get(sess.id)!;
    expect(a.remaining).toBe(0);
    expect(a.occupancy.circle).toBe(2);
    const m3 = await family("M3");
    await makeMember(m3.family.id);
    await expect(hold(m3.family.id, sess.id, m3.children[0].id)).rejects.toThrow(/fully booked/);
  });

  it("a member's booking fills a Circle spot first, so it isn't counted twice", async () => {
    const p = await program({ kind: "drop_in" });
    const sess = await session(p.id, { capacity: 4, circleSpots: 2 }, 10);
    const m = await family("Member");
    await makeMember(m.family.id);
    await hold(m.family.id, sess.id, m.children[0].id);
    const a = (await availabilityFor(db(), [sess.id])).get(sess.id)!;
    const cfg = await releaseConfig(db());
    // 3 left in all; one Circle spot still kept, so 2 for non-members.
    expect(a.remaining).toBe(3);
    expect(remainingFor(sess, a, { member: false }, cfg)).toBe(2);
    expect(remainingFor(sess, a, { member: true }, cfg)).toBe(3);
  });

  it("unused Circle spots open to everyone from the unused-spot release (48 hours by default)", async () => {
    const p = await program({ kind: "drop_in" });
    const sess = await session(p.id, { capacity: 1, circleSpots: 1 }, 10);
    const g = await family("Guest");
    const early = new Date(sess.startsAt.getTime() - 72 * 3600_000);
    const late = new Date(sess.startsAt.getTime() - 47 * 3600_000);
    await expect(hold(g.family.id, sess.id, g.children[0].id, "public", early)).rejects.toThrow(/set aside/);
    await expect(hold(g.family.id, sess.id, g.children[0].id, "public", late)).resolves.toBeTruthy();
  });

  it("can never exceed the session's capacity", async () => {
    const p = await program({ kind: "drop_in" });
    const sess = await session(p.id, { capacity: 2, circleSpots: 9 }, 10);
    const a = (await availabilityFor(db(), [sess.id])).get(sess.id)!;
    expect(a.circleSpots).toBe(2);
  });
});

describe("release email", () => {
  it("goes to each active member once per week, only after the release and only when a program releases weekly", async () => {
    const m = await family("Member");
    await makeMember(m.family.id);
    const r = releaseFor(addDaysISO(weekStartOf(todayLA()), 7), await releaseConfig(db()));
    const after = new Date(r.memberOpensAt.getTime() + 60_000);
    // No weekly-release program yet: nothing.
    expect((await sendWeeklyRelease(db(), { baseUrl: "http://test", now: after })).sent).toBe(0);
    await program({ kind: "drop_in", slug: "yalla-flex", weeklyRelease: true });
    expect((await sendWeeklyRelease(db(), { baseUrl: "http://test", now: new Date(r.memberOpensAt.getTime() - 60_000) })).sent).toBe(0);
    expect((await sendWeeklyRelease(db(), { baseUrl: "http://test", now: after })).sent).toBe(1);
    expect((await sendWeeklyRelease(db(), { baseUrl: "http://test", now: after })).sent).toBe(0);
    const sent = await db().select().from(s.messages).where(eq(s.messages.templateKey, "circle_week_release"));
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toMatch(/^Your priority Flex booking is open · /);
    expect(sent[0].body).toContain("/portal?next=%2Fbook%3Foffering%3Ddrop_in");
  });
});

describe("priority is for Yalla Flex only", () => {
  it("other programs are never gated, even with the weekly release switched on", async () => {
    const { releaseGate, releaseConfig } = await import("@/lib/circle/priority");
    const cfg = await releaseConfig(db());
    const camp = await program({ kind: "camp", slug: "camp-yalla", weeklyRelease: true });
    const flex = await program({ kind: "drop_in", slug: "yalla-flex", weeklyRelease: true });
    const far = { localDate: "2030-01-15" };
    expect(releaseGate(far, camp, { member: false }, cfg)).toBeNull();
    expect(releaseGate(far, flex, { member: false }, cfg)).not.toBeNull();
    const { setWeeklyRelease, setCircleSpots } = await import("@/lib/circle/admin");
    await expect(setWeeklyRelease(db(), owner, camp.id, true)).rejects.toThrow(/Yalla Flex only/);
    await expect(setCircleSpots(db(), owner, { programId: camp.id, from: "2030-01-01", to: "2030-01-31", weekdays: [1], spots: 2 })).rejects.toThrow(/Yalla Flex only/);
  });
});
