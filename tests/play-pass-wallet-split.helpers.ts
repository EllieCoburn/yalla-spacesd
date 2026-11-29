/** Test-only helper: the open invoice for a held booking (created the way checkout creates it, without spending). */
import { and, eq, ne } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { createInvoice } from "@/lib/ops/billing";
import { db, owner } from "./helpers";

export async function invoiceForBookingForTest(bookingId: string) {
  const [existing] = await db().select().from(s.invoices).where(and(eq(s.invoices.bookingId, bookingId), ne(s.invoices.status, "void")));
  if (existing) return existing.id;
  const [b] = await db().select().from(s.bookings).where(eq(s.bookings.id, bookingId));
  const items = await db().select().from(s.bookingItems).where(eq(s.bookingItems.bookingId, bookingId));
  const inv = await createInvoice(db(), owner, {
    familyId: b.familyId,
    bookingId,
    description: `Booking ${b.reference}`,
    lines: items.map((i) => ({ kind: "charge" as const, description: "Session", unitCents: i.priceCents ?? 0, bookingItemId: i.id })),
    applyWallet: false,
  });
  return inv.id;
}
