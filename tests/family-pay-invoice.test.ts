/**
 * Families paying what's left on an invoice themselves (Family Portal "Pay" and "Try again" after leaving checkout),
 * and the failed-payment email pointing back to a link that works.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { adjustWallet } from "@/lib/circle/wallet";
import { payInvoiceOnline } from "@/lib/ops/billing";
import { confirmBooking, createHold, openInvoiceForBooking } from "@/lib/ops/bookings";
import { processEvent } from "@/lib/payments/webhooks";
import { db, family, owner, program, reset, session } from "./helpers";

beforeEach(reset);

async function confirmedUnpaid() {
  const p = await program({ kind: "camp", name: "Camp Yalla", priceCents: 16000 });
  const sess = await session(p.id, { capacity: 4, priceCents: 16000 }, 7, "09:00", "15:00");
  const f = await family("Payer");
  const hold = await createHold(db(), owner, { familyId: f.family.id, items: [{ sessionId: sess.id, childId: f.children[0].id }], source: "admin", acknowledgePaperwork: true });
  await confirmBooking(db(), owner, hold.booking.id, { reason: "Staff confirmed, bill later", notify: false });
  const invoiceId = await openInvoiceForBooking(db(), owner, hold.booking.id);
  return { f, booking: hold.booking, invoiceId };
}

const family_ = (f: { guardian?: { id: string } }) => ({ type: "family" as const, id: f.guardian?.id ?? "g", name: "Parent" });

describe("Family pays an open invoice", () => {
  it("opens one checkout for the balance and reuses it when they come back", async () => {
    const { f, invoiceId } = await confirmedUnpaid();
    const a = await payInvoiceOnline(db(), family_(f), invoiceId, "http://test");
    expect(a.paidInFull).toBe(false);
    expect(a.url).toBeTruthy();
    const b = await payInvoiceOnline(db(), family_(f), invoiceId, "http://test");
    expect(b.url).toBe(a.url);
    const pending = await db().select().from(s.payments).where(and(eq(s.payments.invoiceId, invoiceId), eq(s.payments.status, "pending")));
    expect(pending).toHaveLength(1);
    expect(pending[0].amountCents).toBe(16000);
  });

  it("uses the Yalla Wallet first and needs no card when it covers the balance", async () => {
    const { f, invoiceId } = await confirmedUnpaid();
    await adjustWallet(db(), owner, { familyId: f.family.id, amountCents: 20000, note: "Credit", idempotencyKey: "test-credit" });
    const r = await payInvoiceOnline(db(), family_(f), invoiceId, "http://test");
    expect(r.paidInFull).toBe(true);
    expect(r.url).toBeNull();
    const [inv] = await db().select().from(s.invoices).where(eq(s.invoices.id, invoiceId));
    expect(inv.status).toBe("paid");
  });

  it("starts a fresh checkout after a failed card, and the failure email links back to a retry", async () => {
    const { f, invoiceId } = await confirmedUnpaid();
    const first = await payInvoiceOnline(db(), family_(f), invoiceId, "http://test");
    const [pay] = await db().select().from(s.payments).where(eq(s.payments.status, "pending"));
    await processEvent(db(), "test", { id: "evt_fail", type: "payment.failed", checkoutRef: pay.checkoutRef!, reason: "card declined" });

    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "payment_failed"), eq(s.messages.familyId, f.family.id)));
    expect(msg.body).toContain("card declined");
    expect(msg.body).not.toContain("—");
    expect(msg.body).not.toContain("saved until"); // confirmed booking: nothing is on hold
    expect(msg.body).toContain("[Try your payment again]("); // the link itself is private, so the saved copy hides it

    const again = await payInvoiceOnline(db(), family_(f), invoiceId, "http://test");
    expect(again.url).toBeTruthy();
    expect(again.url).not.toBe(first.url);
  });
});
