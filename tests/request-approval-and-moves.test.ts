/**
 * Approving a booking request emails the family a way to pay, a declined request says why, and moving a child keeps
 * their extras (late stay, half day, Early Bird).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { confirmBooking, createHold, decideRequest, moveItem, STAFF_LINK_HOLD_HOURS } from "@/lib/ops/bookings";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);

async function request() {
  const p = await program({ kind: "camp", name: "Camp Yalla", priceCents: 16000, bookingMode: "request" });
  const sess = await session(p.id, { capacity: 4, priceCents: 16000 }, 7, "09:00", "15:00");
  const f = await family("Ask");
  const hold = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: sess.id, childId: f.children[0].id }], source: "public", acknowledgePaperwork: true });
  expect(hold.booking.status).toBe("requested");
  return { f, booking: hold.booking };
}

const bookingRow = async (id: string) => (await db().select().from(s.bookings).where(eq(s.bookings.id, id)))[0];

describe("Booking requests", () => {
  it("approving emails the family a payment link and holds the spots while it works", async () => {
    const { f, booking } = await request();
    const r = await decideRequest(db(), owner, booking.id, true, "We’d love to have you.", { baseUrl: "http://test" });
    expect(r.outcome).toBe("link_sent");
    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "payment_request"), eq(s.messages.familyId, f.family.id)));
    expect(msg.body).toContain("We’d love to have you.");
    const after = await bookingRow(booking.id);
    expect(after.status).toBe("held");
    expect(after.holdExpiresAt!.getTime() - Date.now()).toBeGreaterThan((STAFF_LINK_HOLD_HOURS - 0.1) * 3600_000);
  });

  it("declining emails the family with the note and says nothing was charged", async () => {
    const { f, booking } = await request();
    const r = await decideRequest(db(), owner, booking.id, false, "That week is full for this age group");
    expect(r.outcome).toBe("declined");
    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "booking_cancellation"), eq(s.messages.familyId, f.family.id)));
    expect(msg.body).toContain("That week is full for this age group.");
    expect(msg.body).toContain("Nothing was charged for this request.");
  });
});

describe("Moving a booked child", () => {
  it("keeps their extras on the new day", async () => {
    const p = await program({ kind: "camp", name: "Camp Yalla", priceCents: 16000 });
    const a = await session(p.id, { capacity: 4, priceCents: 16000 }, 7, "09:00", "15:00");
    const b = await session(p.id, { capacity: 4, priceCents: 16000 }, 8, "09:00", "15:00");
    const f = await family("Move");
    const hold = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: a.id, childId: f.children[0].id, addons: ["late"] }], source: "admin", acknowledgePaperwork: true });
    await confirmBooking(db(), owner, hold.booking.id, { reason: "Test", notify: false });
    const [item] = await db().select().from(s.bookingItems).where(eq(s.bookingItems.bookingId, hold.booking.id));
    expect(item.addons).toEqual(["late"]);
    await moveItem(db(), owner, { itemId: item.id, targetSessionId: b.id, notify: false });
    const [moved] = await db().select().from(s.bookingItems).where(and(eq(s.bookingItems.bookingId, hold.booking.id), eq(s.bookingItems.sessionId, b.id)));
    expect(moved.addons).toEqual(["late"]);
    expect(moved.priceCents).toBe(item.priceCents);
  });
});
