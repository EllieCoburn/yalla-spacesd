/**
 * Staff "send a payment link" for a booking: one path from the booking page, the New booking form and Billing.
 * The family is always emailed, the spots stay held for as long as the link works, and paying confirms the booking.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { createHold, sendBookingPaymentLink, STAFF_LINK_HOLD_HOURS } from "@/lib/ops/bookings";
import { processEvent } from "@/lib/payments/webhooks";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);

async function staffHold(daysAhead = 7) {
  const p = await program({ kind: "camp", name: "Camp Yalla", priceCents: 16000 });
  const sess = await session(p.id, { capacity: 4, priceCents: 16000 }, daysAhead, "09:00", "15:00");
  const f = await family("Link");
  const hold = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: sess.id, childId: f.children[0].id }], source: "admin", acknowledgePaperwork: true });
  return { f, sess, booking: hold.booking };
}

const bookingRow = async (id: string) => (await db().select().from(s.bookings).where(eq(s.bookings.id, id)))[0];

describe("Staff payment link for a booking on hold", () => {
  it("emails the family with the staff note and holds the spots for as long as the link works", async () => {
    const { f, booking } = await staffHold();
    expect(booking.holdExpiresAt!.getTime() - Date.now()).toBeLessThan(60 * 60_000); // the short checkout hold
    const before = Date.now();
    await sendBookingPaymentLink(db(), owner, booking.id, "http://test", { note: "Here’s your camp day." });

    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "payment_request"), eq(s.messages.familyId, f.family.id)));
    expect(msg).toBeTruthy();
    expect(msg.body).toContain("Here’s your camp day.");
    expect(msg.body).toContain("Your spots are saved until");

    const after = await bookingRow(booking.id);
    expect(after.status).toBe("held");
    const heldFor = after.holdExpiresAt!.getTime() - before;
    expect(heldFor).toBeGreaterThan((STAFF_LINK_HOLD_HOURS - 0.1) * 3600_000);
    expect(heldFor).toBeLessThanOrEqual(STAFF_LINK_HOLD_HOURS * 3600_000 + 5_000);

    const events = await db().select().from(s.bookingEvents).where(eq(s.bookingEvents.bookingId, booking.id));
    expect(events.some((e) => e.type === "payment_link_sent")).toBe(true);
  });

  it("never holds past the first session's start", async () => {
    const { booking, sess } = await staffHold(1);
    // Move the session to start in two hours: the hold must end by then, not 23 hours from now.
    const startsAt = new Date(Date.now() + 2 * 3600_000);
    await db().update(s.sessions).set({ startsAt, endsAt: new Date(startsAt.getTime() + 3600_000) }).where(eq(s.sessions.id, sess.id));
    await sendBookingPaymentLink(db(), owner, booking.id, "http://test");
    const after = await bookingRow(booking.id);
    expect(after.holdExpiresAt!.getTime()).toBeLessThanOrEqual(startsAt.getTime());
  });

  it("confirms the booking when the family pays the link", async () => {
    const { booking } = await staffHold();
    await sendBookingPaymentLink(db(), owner, booking.id, "http://test");
    const [pay] = await db().select().from(s.payments).where(eq(s.payments.status, "pending"));
    await processEvent(db(), "test", { id: "evt_link_paid", type: "payment.succeeded", checkoutRef: pay.checkoutRef!, providerRef: "test_pi", amountCents: pay.amountCents });
    expect((await bookingRow(booking.id)).status).toBe("confirmed");
  });

  it("refuses once the hold has ended, instead of sending a link that can't work", async () => {
    const { booking } = await staffHold();
    await db().update(s.bookings).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(s.bookings.id, booking.id));
    await expect(sendBookingPaymentLink(db(), owner, booking.id, "http://test")).rejects.toThrow(/hold on these spots has ended/);
    expect(await db().select().from(s.messages).where(eq(s.messages.templateKey, "payment_request"))).toHaveLength(0);
  });
});
