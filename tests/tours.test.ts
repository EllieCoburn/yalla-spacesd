/** Group tours: 4:30pm on the 1st and 3rd Tuesday, a set number of families each, sign-ups close at noon that day. */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { validLinkKey } from "@/lib/links";
import { addTourGuest, cancelTourRegistration, closeTourDate, fillFromWaitlist, groupTourDates, isGroupTourDate, registerForTour, sendTourReminders, tourIcs, tourManagePath, upcomingTours } from "@/lib/ops/tours";
import { db, owner, reset } from "./helpers";

beforeEach(reset);

const NOW = new Date("2026-12-02T18:00:00Z"); // Wed 2 Dec 2026, 10am Pacific
const base = { name: "Jordan Rivera", email: "jordan@example.com", phone: "619-555-0100", childBirth: "2024-03-14", interests: "Club Yalla", baseUrl: "http://test" };
const msgs = async (key: string) => db().select().from(s.messages).where(eq(s.messages.templateKey, key));

describe("Tour dates", () => {
  it("are the 1st and 3rd Tuesday of each month", () => {
    expect(groupTourDates("2026-12-01", "2027-03-31")).toEqual(["2026-12-01", "2026-12-15", "2027-01-05", "2027-01-19", "2027-02-02", "2027-02-16", "2027-03-02", "2027-03-16"]);
    expect(isGroupTourDate("2026-12-15")).toBe(true);
    expect(isGroupTourDate("2026-12-08")).toBe(false); // 2nd Tuesday
    expect(isGroupTourDate("2026-12-16")).toBe(false);
  });

  it("lists the next three months, from today", async () => {
    const tours = await upcomingTours(db(), { now: NOW });
    expect(tours[0]).toMatchObject({ date: "2026-12-15", label: "Tuesday, December 15", capacity: 5, spotsLeft: 5, waitlisted: 0, open: true, waitlistOpen: false });
    expect(tours.map((t) => t.date)).not.toContain("2026-12-01");
    expect(tours.length).toBe(6);
  });
});

describe("Signing up", () => {
  it("confirms by email (with a private cancel link) and tells the team", async () => {
    const r = await registerForTour(db(), { ...base, tourDate: "2026-12-15" }, NOW);
    expect(r.status).toBe("confirmed");
    const [conf] = await msgs("tour_confirmed");
    expect(conf.toAddress).toBe("jordan@example.com");
    expect(conf.subject).toBe("You’re signed up for a Yalla tour on Tuesday, December 15");
    expect(conf.body).toContain("Date: Tuesday, December 15\nTime: 4:30pm");
    // The private cancel link is in the email; the saved copy hides it, like other private links.
    expect(conf.body).toMatch(/please \[cancel your spot\]\([^)]+\) so another family can come/);
    const k = new URL(`http://x${tourManagePath(r.id)}`).searchParams.get("k");
    expect(validLinkKey("tour", r.id, k)).toBe(true);
    expect(validLinkKey("tour", "someone-else", k)).toBe(false);
    expect((await upcomingTours(db(), { now: NOW }))[0]).toMatchObject({ taken: 1, spotsLeft: 4 });
  });

  it("one place per family per date; full tours and the noon cut-off turn people away", async () => {
    await registerForTour(db(), { ...base, tourDate: "2026-12-15" }, NOW);
    await expect(registerForTour(db(), { ...base, email: "JORDAN@example.com", tourDate: "2026-12-15" }, NOW)).rejects.toThrow(/already signed up/);
    for (let i = 1; i < 5; i++) await registerForTour(db(), { ...base, email: `f${i}@example.com`, tourDate: "2026-12-15", notify: false }, NOW);
    // The sixth family goes on the waitlist.
    expect((await registerForTour(db(), { ...base, email: "late@example.com", tourDate: "2026-12-15" }, NOW)).status).toBe("waitlist");
    expect((await upcomingTours(db(), { now: NOW }))[0]).toMatchObject({ spotsLeft: 0, waitlisted: 1, open: false, waitlistOpen: true });
    // Noon on the day (Pacific) closes sign-ups.
    await expect(registerForTour(db(), { ...base, tourDate: "2027-01-05" }, new Date("2027-01-05T20:30:00Z"))).rejects.toThrow(/have closed/);
    await expect(registerForTour(db(), { ...base, tourDate: "2026-12-08" }, NOW)).rejects.toThrow(/tour dates shown/);
    await expect(registerForTour(db(), { ...base, tourDate: "2026-12-01" }, NOW)).rejects.toThrow(/has passed/);
    await expect(registerForTour(db(), { ...base, phone: "12", tourDate: "2027-01-05" }, NOW)).rejects.toThrow(/phone number/);
  });

  it("a family cancelling frees their place", async () => {
    const r = await registerForTour(db(), { ...base, tourDate: "2026-12-15" }, NOW);
    await cancelTourRegistration(db(), r.id, { family: true });
    const [row] = await db().select().from(s.tourRegistrations).where(eq(s.tourRegistrations.id, r.id));
    expect(row).toMatchObject({ status: "cancelled", cancelledBy: "family" });
    expect((await upcomingTours(db(), { now: NOW }))[0].spotsLeft).toBe(5);
    // And they can sign up again.
    await registerForTour(db(), { ...base, tourDate: "2026-12-15" }, NOW);
  });
});

describe("Calling off a date", () => {
  it("cancels everyone on it, emails them a link to choose another date, and stops new sign-ups", async () => {
    await registerForTour(db(), { ...base, tourDate: "2026-12-15", notify: false }, NOW);
    await registerForTour(db(), { ...base, email: "b@example.com", tourDate: "2026-12-15", notify: false }, NOW);
    const n = await closeTourDate(db(), owner, { date: "2026-12-15", reason: "We’re closed for the holidays", baseUrl: "http://test" });
    expect(n).toBe(2);
    const sent = await msgs("tour_cancelled");
    expect(sent).toHaveLength(2);
    expect(sent[0].body).toContain("cancel the group tour on Tuesday, December 15. We’re closed for the holidays.");
    expect(sent[0].body).toContain("http://test/book-a-tour");
    expect((await upcomingTours(db(), { now: NOW }))[0]).toMatchObject({ closed: true, open: false, closedReason: "We’re closed for the holidays" });
    await expect(registerForTour(db(), { ...base, email: "c@example.com", tourDate: "2026-12-15" }, NOW)).rejects.toThrow(/not holding a tour/);
  });
});

describe("Reminders", () => {
  it("go out the evening before, once", async () => {
    await registerForTour(db(), { ...base, tourDate: "2026-12-15", notify: false }, NOW);
    const cancelled = await registerForTour(db(), { ...base, email: "x@example.com", tourDate: "2026-12-15", notify: false }, NOW);
    await cancelTourRegistration(db(), cancelled.id, { family: true });
    const evening = new Date("2026-12-15T02:00:00Z"); // Mon 14 Dec, 6pm Pacific
    expect(await sendTourReminders(db(), { baseUrl: "http://test", now: evening })).toBe(1);
    expect(await sendTourReminders(db(), { baseUrl: "http://test", now: evening })).toBe(0);
    const [m] = await msgs("tour_reminder");
    expect(m.subject).toBe("See you tomorrow at 4:30pm for your Yalla tour");
    expect(await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "tour_reminder"), eq(s.messages.toAddress, "x@example.com")))).toHaveLength(0);
    // Not the evening before a tour: nothing.
    expect(await sendTourReminders(db(), { baseUrl: "http://test", now: new Date("2026-12-10T02:00:00Z") })).toBe(0);
  });
});

it("calendar invite starts at 4:30pm Pacific", () => {
  const ics = tourIcs({ id: "abc", tourDate: "2026-12-15" }, "http://test");
  expect(ics).toContain("DTSTART:20261216T003000Z");
  expect(ics).toContain("DTEND:20261216T011500Z");
});

describe("Staff adding a family", () => {
  it("works for a full or past tour, without an email address, and sends nothing", async () => {
    for (let i = 0; i < 5; i++) await registerForTour(db(), { ...base, email: `f${i}@example.com`, tourDate: "2026-12-15", notify: false }, NOW);
    const r = await addTourGuest(db(), owner, { tourDate: "2026-12-15", name: "Smith family" });
    expect(r).toMatchObject({ email: "", source: "staff", addedBy: owner.name, status: "confirmed" });
    await addTourGuest(db(), owner, { tourDate: "2026-12-01", name: "Past family", email: "past@example.com" });
    await expect(addTourGuest(db(), owner, { tourDate: "2026-12-01", name: "Again", email: "PAST@example.com" })).rejects.toThrow(/already on this tour/);
    await expect(addTourGuest(db(), owner, { tourDate: "2026-12-08", name: "Wrong day" })).rejects.toThrow(/isn’t a group tour date/);
    expect(await db().select().from(s.messages)).toHaveLength(0);
    // Calling the date off emails the 5 who signed up online, and skips the family with no address.
    expect(await closeTourDate(db(), owner, { date: "2026-12-15", baseUrl: "http://test" })).toBe(6);
    const sent = await msgs("tour_cancelled");
    expect(sent).toHaveLength(5);
    expect(sent.every((m) => m.toAddress.endsWith("@example.com"))).toBe(true);
  });
});

describe("Waitlist", () => {
  it("full tours take a waitlist; when a place frees up, the first family on it gets the place and an email", async () => {
    const regs = [];
    for (let i = 0; i < 5; i++) regs.push(await registerForTour(db(), { ...base, email: `f${i}@example.com`, tourDate: "2026-12-15", notify: false }, NOW));
    const w1 = await registerForTour(db(), { ...base, name: "Wait One", email: "w1@example.com", tourDate: "2026-12-15" }, NOW);
    const w2 = await registerForTour(db(), { ...base, name: "Wait Two", email: "w2@example.com", tourDate: "2026-12-15", notify: false }, new Date(NOW.getTime() + 1000));
    expect([w1.status, w2.status]).toEqual(["waitlist", "waitlist"]);
    const [wl] = await msgs("tour_waitlisted");
    expect(wl.subject).toBe("You’re on the waitlist for the Yalla tour on Tuesday, December 15");
    await expect(registerForTour(db(), { ...base, email: "w1@example.com", tourDate: "2026-12-15" }, NOW)).rejects.toThrow(/already signed up/);

    // A confirmed family cancels: Wait One moves up and is emailed; Wait Two keeps waiting.
    await cancelTourRegistration(db(), regs[0].id, { family: true }, { baseUrl: "http://test", now: NOW });
    const row = async (id: string) => (await db().select().from(s.tourRegistrations).where(eq(s.tourRegistrations.id, id)))[0];
    expect((await row(w1.id)).status).toBe("confirmed");
    expect((await row(w2.id)).status).toBe("waitlist");
    const [opened] = await msgs("tour_spot_opened");
    expect(opened.toAddress).toBe("w1@example.com");
    expect(opened.subject).toBe("Good news: you’re booked for the Yalla tour on Tuesday, December 15");
    // Someone leaving the waitlist doesn't move anyone.
    await cancelTourRegistration(db(), w2.id, { family: true }, { baseUrl: "http://test", now: NOW });
    expect(await msgs("tour_spot_opened")).toHaveLength(1);
    // After the tour has started, nobody is moved up.
    const w3 = await registerForTour(db(), { ...base, email: "w3@example.com", tourDate: "2026-12-15", notify: false }, NOW);
    await cancelTourRegistration(db(), regs[1].id, { family: true }, { baseUrl: "http://test", now: new Date("2026-12-16T01:00:00Z") });
    expect((await row(w3.id)).status).toBe("waitlist");
    expect(await fillFromWaitlist(db(), "2026-12-15", { baseUrl: "http://test", now: NOW })).toBe(1);
  });

  it("the waitlist closes with sign-ups at noon on the day", async () => {
    for (let i = 0; i < 5; i++) await registerForTour(db(), { ...base, email: `f${i}@example.com`, tourDate: "2026-12-15", notify: false }, NOW);
    await expect(registerForTour(db(), { ...base, email: "late@example.com", tourDate: "2026-12-15" }, new Date("2026-12-15T21:00:00Z"))).rejects.toThrow(/have closed/);
  });
});
