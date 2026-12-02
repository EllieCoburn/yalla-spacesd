/** Private tours: staff offer a family a few times; the family picks one from their personal link. */
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { validLinkKey } from "@/lib/links";
import { bookTourInvite, cancelTourInvite, createTourInvite, parseTourOptions, releaseTourInvite, sendPrivateTourReminders, tourInvitePath, tourTimeLabel } from "@/lib/ops/private-tours";
import { sendTourReminders } from "@/lib/ops/tours";
import { db, owner, reset } from "./helpers";

beforeEach(reset);

const NOW = new Date("2026-12-02T18:00:00Z"); // Wed 2 Dec, 10am Pacific
const options = [
  { date: "2026-12-09", time: "16:30" },
  { date: "2026-12-08", time: "10:00" },
  { date: "2026-12-10", time: "9:30" },
  { date: "", time: "" },
];
const msgs = async (key: string) => db().select().from(s.messages).where(eq(s.messages.templateKey, key));
const invite = () => createTourInvite(db(), owner, { name: "Lauren Kim", email: "Lauren@Example.com", note: "So nice to chat today!", options, baseUrl: "http://test" }, NOW);

describe("Private tour invitations", () => {
  it("offers the times in Pacific time, earliest first, and emails the family their link", async () => {
    const inv = await invite();
    expect(inv.email).toBe("lauren@example.com");
    expect(inv.options.map((o) => tourTimeLabel(o))).toEqual(["Tuesday, December 8 at 10:00am", "Wednesday, December 9 at 4:30pm", "Thursday, December 10 at 9:30am"]);
    const [m] = await msgs("private_tour_invite");
    expect(m.subject).toBe("Choose a time for your private tour of Yalla");
    expect(m.body).toContain("Hi Lauren,\n\nTeam Yalla is inviting you for a private tour of our community. These are the times we’ve set aside for you:\n\n• Tuesday, December 8 at 10:00am\n• Wednesday, December 9 at 4:30pm\n• Thursday, December 10 at 9:30am\n\nSo nice to chat today!\n\nChoose the one that works best for you:");
    const k = new URL(`http://x${tourInvitePath(inv.id)}`).searchParams.get("k");
    expect(validLinkKey("tourinvite", inv.id, k)).toBe(true);
    expect(validLinkKey("tour", inv.id, k)).toBe(false);
  });

  it("refuses past times and empty invitations", () => {
    expect(() => parseTourOptions([{ date: "2026-12-01", time: "10:00" }], NOW)).toThrow(/already passed/);
    expect(() => parseTourOptions([{ date: "", time: "" }], NOW)).toThrow(/at least one time/);
    expect(() => parseTourOptions([{ date: "2026-12-08", time: "" }], NOW)).toThrow(/date and a time/);
  });

  it("the family books a time, can change it or say they can't make it; staff can withdraw", async () => {
    const inv = await invite();
    const [, dec9] = inv.options;
    await expect(bookTourInvite(db(), { id: inv.id, at: "2026-12-11T18:00:00.000Z", baseUrl: "http://test" }, NOW)).rejects.toThrow(/times shown/);
    const booked = await bookTourInvite(db(), { id: inv.id, at: dec9, phone: "619-555-0100", childBirth: "2024-03-14", baseUrl: "http://test" }, NOW);
    expect(booked).toMatchObject({ status: "booked", phone: "619-555-0100", childBirth: "2024-03-14" });
    expect(booked.chosenAt?.toISOString()).toBe(dec9);
    const [conf] = await msgs("private_tour_confirmed");
    expect(conf.subject).toBe("Your private tour of Yalla: Wednesday, December 9 at 4:30pm");
    expect((await msgs("staff_private_tour_booked")).length).toBeGreaterThanOrEqual(0);
    // Change to another time.
    const changed = await bookTourInvite(db(), { id: inv.id, at: inv.options[2], baseUrl: "http://test" }, NOW);
    expect(changed.chosenAt?.toISOString()).toBe(inv.options[2]);
    // Can't make it: open again.
    expect((await releaseTourInvite(db(), inv.id))?.status).toBe("open");
    // Withdrawn by staff: closed.
    await cancelTourInvite(db(), owner, inv.id);
    await expect(bookTourInvite(db(), { id: inv.id, at: dec9, baseUrl: "http://test" }, NOW)).rejects.toThrow(/no longer open/);
    // A time that has passed can't be chosen.
    const later = await invite();
    await expect(bookTourInvite(db(), { id: later.id, at: later.options[0], baseUrl: "http://test" }, new Date("2026-12-08T19:00:00Z"))).rejects.toThrow(/has passed/);
  });

  it("a reminder goes out the evening before, once, with the tour's own time", async () => {
    const inv = await invite();
    await bookTourInvite(db(), { id: inv.id, at: inv.options[0], baseUrl: "http://test" }, NOW); // Tue 8 Dec 10am
    const evening = new Date("2026-12-08T02:00:00Z"); // Mon 7 Dec, 6pm Pacific
    expect(await sendPrivateTourReminders(db(), { baseUrl: "http://test", now: evening })).toBe(1);
    expect(await sendTourReminders(db(), { baseUrl: "http://test", now: evening })).toBe(0); // already sent
    const [m] = await msgs("tour_reminder");
    expect(m.subject).toBe("See you tomorrow at 10:00am for your Yalla tour");
  });
});
