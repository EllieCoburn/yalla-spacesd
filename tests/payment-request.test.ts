/** Staff sending a payment link for a booking that's still on hold: a personal note, "ready to check out", and the hold time. */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { invoiceLines } from "@/lib/db/schema";
import { sendInvoicePaymentLink } from "@/lib/ops/billing";
import { checkoutLabel, createHold, openInvoiceForBooking } from "@/lib/ops/bookings";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);

async function heldCamp() {
  const camp = await program({ kind: "camp", name: "Camp Yalla", priceCents: 16000 });
  // Siblings in different age groups: two sessions on each of two days.
  const days = [];
  for (const n of [5, 6]) days.push(await session(camp.id, { capacity: 8, priceCents: 16000 }, n, "09:00", "15:00"), await session(camp.id, { capacity: 8, priceCents: 16000 }, n, "09:00", "15:00"));
  const f = await family("Hold", [
    { first: "Taia", birth: "2021-06-05" },
    { first: "Isa", birth: "2020-05-01" },
  ]);
  const items = days.map((d, i) => ({ sessionId: d.id, childId: f.children[i % 2].id }));
  const hold = await createHold(db(), owner, { familyId: f.family.id, items, source: "public", acknowledgePaperwork: true });
  return { f, hold };
}

describe("Payment request for a booking on hold", () => {
  it("leads with the staff note, says the spots are saved, and reads as ready to check out", async () => {
    const { f, hold } = await heldCamp();
    const invoiceId = await openInvoiceForBooking(db(), owner, hold.booking.id);
    await db().insert(invoiceLines).values({ invoiceId, kind: "discount", description: "Yalla family discount (25%)", unitCents: -4000, amountCents: -4000 });
    await sendInvoicePaymentLink(db(), owner, invoiceId, "http://test", { note: "We’ve added some extra discounts to your Camp Yalla booking." });
    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "payment_request"), eq(s.messages.familyId, f.family.id)));
    expect(msg.subject).toMatch(/^Your Yalla booking is ready to check out \(invoice INV-/);
    expect(msg.body).toMatch(/^Hi \w+,\n\nWe’ve added some extra discounts to your Camp Yalla booking\.\n\nHere’s invoice INV-/);
    expect(msg.body).toContain("Your spots are saved until");
    // Two days, not four sessions; and more than a sibling discount, so "discounts applied".
    expect(msg.body).toContain("Camp Yalla · 2 days · 2 children (Taia & Isa) · discounts applied");
    expect(msg.body).toContain("$$- Yalla family discount (25%) | −$40.00");
  });

  it("an ordinary invoice keeps the plain subject and no note or hold line", async () => {
    const { f, hold } = await heldCamp();
    const invoiceId = await openInvoiceForBooking(db(), owner, hold.booking.id);
    await db().update(s.bookings).set({ status: "confirmed", holdExpiresAt: null }).where(eq(s.bookings.id, hold.booking.id));
    await sendInvoicePaymentLink(db(), owner, invoiceId, "http://test");
    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "payment_request"), eq(s.messages.familyId, f.family.id)));
    expect(msg.subject).toMatch(/^Payment for invoice INV-/);
    expect(msg.body).not.toContain("spots are saved");
    expect(msg.body).toMatch(/^Hi \w+,\n\nHere’s invoice INV-/);
  });

  it("the booking's open invoice is reused, not duplicated", async () => {
    const { hold } = await heldCamp();
    const a = await openInvoiceForBooking(db(), owner, hold.booking.id);
    const b = await openInvoiceForBooking(db(), owner, hold.booking.id);
    expect(a).toBe(b);
    expect((await checkoutLabel(db(), hold.booking.id)).name).toBe("Camp Yalla · 2 days · 2 children (Taia & Isa) · sibling discount applied");
  });
});
