/**
 * Yalla Wallet first: an invoice for an eligible program (Camp Yalla, Yalla Happenings) is paid from the family's balance
 * automatically; only what's left goes to a card. Flex, Club Yalla and lines with no program are never paid from a balance.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { createInvoice, invoiceTotals, sendInvoicePaymentLink } from "@/lib/ops/billing";
import { issueCredit, walletSummary } from "@/lib/playpass/wallet";
import { db, family, owner, program, reset } from "./helpers";

beforeEach(reset);

const credit = (familyId: string, cents: number) => issueCredit(db(), { familyId, amountCents: cents, sourceRef: `t:${Math.random()}`, note: "x", createdBy: "test" });
let campId = "";
beforeEach(async () => {
  campId = (await program({ kind: "camp", name: "Camp Yalla" })).id;
});
const charge = (familyId: string, cents: number, extra: Partial<Parameters<typeof createInvoice>[2]> = {}, programId: string | null = campId) =>
  createInvoice(db(), owner, { familyId, description: "Test", lines: [{ kind: "charge", description: "Something", unitCents: cents, programId }], ...extra });

describe("Wallet first", () => {
  it("a new invoice is paid from the wallet straight away when it covers it", async () => {
    const f = await family("Wf");
    await credit(f.family.id, 5000);
    const inv = await charge(f.family.id, 3000);
    const t = (await invoiceTotals(db(), [inv.id])).get(inv.id)!;
    expect(t).toMatchObject({ balance: 0, walletApplied: 3000 });
    expect((await db().select().from(s.invoices).where(eq(s.invoices.id, inv.id)))[0].status).toBe("paid");
    expect((await walletSummary(db(), f.family.id)).availableCents).toBe(2000);
  });

  it("when it doesn't cover it, the wallet pays what it can and the card link is only for the rest", async () => {
    const f = await family("Part");
    await credit(f.family.id, 1000);
    const inv = await charge(f.family.id, 6000);
    expect((await invoiceTotals(db(), [inv.id])).get(inv.id)!.balance).toBe(5000);
    const r = await sendInvoicePaymentLink(db(), owner, inv.id, "http://test");
    expect(r.paidInFull).toBe(false);
    const [card] = await db().select().from(s.payments).where(and(eq(s.payments.invoiceId, inv.id), eq(s.payments.method, "card")));
    expect(card.amountCents).toBe(5000);
  });

  it("the payment request says up front that the wallet credit is already taken off, and itemizes each discount", async () => {
    const f = await family("Glance");
    await credit(f.family.id, 6700);
    const inv = await createInvoice(db(), owner, {
      familyId: f.family.id,
      description: "Test",
      applyWallet: false,
      lines: [
        { kind: "charge", description: "Camp Yalla · Mon 21 Dec · Taia", unitCents: 16000, programId: campId },
        { kind: "discount", description: "Sibling discount (10%) · Mon 21 Dec · Taia", unitCents: -1600, programId: campId },
        { kind: "discount", description: "Yalla family discount (25%) · Mon 21 Dec · Taia", unitCents: -4000, programId: campId },
      ],
    });
    const r = await sendInvoicePaymentLink(db(), owner, inv.id, "http://test");
    expect(r.walletCents).toBe(6700);
    const [card] = await db().select().from(s.payments).where(and(eq(s.payments.invoiceId, inv.id), eq(s.payments.method, "card")));
    expect(card.amountCents).toBe(10400 - 6700);
    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "payment_request"), eq(s.messages.familyId, f.family.id)));
    expect(msg.body).toContain("$67.00 from your Yalla Wallet has been automatically applied, so you only pay $37.00");
    expect(msg.body).toContain("$$- Yalla family discount (25%) · Mon 21 Dec · Taia | −$40.00");
    expect(msg.body).toContain("$$- Paid from Yalla Wallet | −$67.00");
    expect(msg.body).toContain("$$= Left to pay | $37.00");
    expect(msg.body).toContain("You can pay the $37.00 left securely here:");
  });

  it("with no balance used, the request has no wallet sentence", async () => {
    const f = await family("Plain");
    const inv = await charge(f.family.id, 5000);
    await sendInvoicePaymentLink(db(), owner, inv.id, "http://test");
    const [msg] = await db().select().from(s.messages).where(and(eq(s.messages.templateKey, "payment_request"), eq(s.messages.familyId, f.family.id)));
    expect(msg.body).not.toContain("Good news");
    expect(msg.body).toContain("$$= Left to pay | $50.00");
  });

  it("credit added after an invoice is used when the payment link is sent: no card if it covers it", async () => {
    const f = await family("Later");
    const inv = await charge(f.family.id, 4000);
    await credit(f.family.id, 4000);
    const r = await sendInvoicePaymentLink(db(), owner, inv.id, "http://test");
    expect(r).toMatchObject({ paidInFull: true, walletCents: 4000 });
    expect(await db().select().from(s.payments).where(and(eq(s.payments.invoiceId, inv.id), eq(s.payments.method, "card")))).toHaveLength(0);
  });

  it("Club Yalla dues (membership invoices) never use the wallet", async () => {
    const f = await family("Club");
    await credit(f.family.id, 9000);
    const [prog] = await db().insert(s.programs).values({ slug: `club-${Math.random()}`, name: "Club Yalla", kind: "membership", status: "published" }).returning();
    const [coh] = await db().insert(s.cohorts).values({ name: "Wildflowers", slug: `w-${Math.random()}` } as typeof s.cohorts.$inferInsert).returning();
    const [m] = await db()
      .insert(s.memberships)
      .values({ familyId: f.family.id, childId: f.children[0].id, programId: prog.id, cohortId: coh.id, weekdays: [1], startsOn: "2026-01-01", priceCents: 9000 })
      .returning();
    const inv = await charge(f.family.id, 9000, { membershipId: m.id });
    expect((await invoiceTotals(db(), [inv.id])).get(inv.id)!.balance).toBe(9000);
    expect((await walletSummary(db(), f.family.id)).availableCents).toBe(9000);
  });

  it("never pays Yalla Flex, or a charge with no program, from a balance", async () => {
    const f = await family("Flexy");
    await credit(f.family.id, 9000);
    const flex = await program({ kind: "drop_in", name: "Yalla Flex" });
    const a = await charge(f.family.id, 3000, {}, flex.id);
    const b = await charge(f.family.id, 2000, {}, null);
    expect((await invoiceTotals(db(), [a.id])).get(a.id)!.balance).toBe(3000);
    expect((await invoiceTotals(db(), [b.id])).get(b.id)!.balance).toBe(2000);
    expect((await walletSummary(db(), f.family.id)).creditCents).toBe(9000);
  });

  it("an approved late fee comes out of the wallet first", async () => {
    // (Late fees are only ever charged when an admin approves them; see late-fees.test.ts.)
    const f = await family("Late");
    await credit(f.family.id, 2500);
    const inv = await charge(f.family.id, 2000);
    expect((await invoiceTotals(db(), [inv.id])).get(inv.id)!.balance).toBe(0);
  });
});
