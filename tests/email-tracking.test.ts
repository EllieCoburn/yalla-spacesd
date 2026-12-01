/** Postmark delivery, open and bounce reports recorded on the sent message, behind Basic auth. */
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/lib/db/schema";
import { recordEmailEvent, webhookAuthorized } from "@/lib/notify/tracking";
import { POST } from "@/app/api/webhooks/postmark/route";
import { db, family, reset } from "./helpers";

beforeEach(reset);

const SECRET = "test-webhook-secret-0123456789";
const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

async function sent(ref: string) {
  const f = await family("Track");
  const [m] = await db()
    .insert(s.messages)
    .values({ templateKey: "payment_request", familyId: f.family.id, toAddress: "a@example.com", subject: "Hi", body: "Hi", mode: "live", status: "sent", providerRef: ref, sentAt: new Date() })
    .returning();
  return m;
}
const get = async (id: string) => (await db().select().from(s.messages).where(eq(s.messages.id, id)))[0];

describe("Email tracking", () => {
  it("delivery, then opens: first and last time, and how many", async () => {
    const m = await sent("pm-1");
    await recordEmailEvent(db(), { RecordType: "Delivery", MessageID: "pm-1", DeliveredAt: "2026-12-01T22:10:05Z" });
    let r = await get(m.id);
    expect(r.status).toBe("delivered");
    expect(r.deliveredAt?.toISOString()).toBe("2026-12-01T22:10:05.000Z");
    await recordEmailEvent(db(), { RecordType: "Open", MessageID: "pm-1", ReceivedAt: "2026-12-01T22:42:00Z" });
    await recordEmailEvent(db(), { RecordType: "Open", MessageID: "pm-1", ReceivedAt: "2026-12-02T08:00:00Z" });
    r = await get(m.id);
    expect(r.openCount).toBe(2);
    expect(r.firstOpenedAt?.toISOString()).toBe("2026-12-01T22:42:00.000Z");
    expect(r.lastOpenedAt?.toISOString()).toBe("2026-12-02T08:00:00.000Z");
  });

  it("an open before the delivery report still counts as delivered; a bounce marks it failed with the reason", async () => {
    const a = await sent("pm-2");
    await recordEmailEvent(db(), { RecordType: "Open", MessageID: "pm-2" });
    expect((await get(a.id)).status).toBe("delivered");
    const b = await sent("pm-3");
    await recordEmailEvent(db(), { RecordType: "Bounce", MessageID: "pm-3", Type: "HardBounce", Description: "The address doesn't exist." });
    const r = await get(b.id);
    expect(r.status).toBe("failed");
    expect(r.bouncedAt).not.toBeNull();
    expect(r.error).toBe("Bounced (HardBounce): The address doesn't exist.");
  });

  it("ignores events for messages it didn't send", async () => {
    expect(await recordEmailEvent(db(), { RecordType: "Open", MessageID: "someone-else" })).toBe("ignored");
    expect(await recordEmailEvent(db(), { RecordType: "Open" })).toBe("ignored");
  });

  it("the webhook needs the right password, and isn't open when no secret is set", async () => {
    expect(webhookAuthorized(basic("yalla", SECRET), SECRET)).toBe(true);
    expect(webhookAuthorized(basic("yalla", "wrong-password-0000000000"), SECRET)).toBe(false);
    expect(webhookAuthorized(null, SECRET)).toBe(false);
    expect(webhookAuthorized(basic("yalla", SECRET), undefined)).toBe(false);

    const m = await sent("pm-4");
    const req = (auth?: string) =>
      new Request("http://test/api/webhooks/postmark", { method: "POST", headers: auth ? { authorization: auth } : {}, body: JSON.stringify({ RecordType: "Open", MessageID: "pm-4" }) });
    const prev = process.env.POSTMARK_WEBHOOK_SECRET;
    try {
      delete process.env.POSTMARK_WEBHOOK_SECRET;
      expect((await POST(req(basic("yalla", SECRET)))).status).toBe(503);
      process.env.POSTMARK_WEBHOOK_SECRET = SECRET;
      expect((await POST(req())).status).toBe(401);
      expect((await POST(req(basic("yalla", "nope-nope-nope-nope-nope")))).status).toBe(401);
      expect((await get(m.id)).openCount).toBe(0);
      expect((await POST(req(basic("yalla", SECRET)))).status).toBe(200);
      expect((await get(m.id)).openCount).toBe(1);
    } finally {
      if (prev === undefined) delete process.env.POSTMARK_WEBHOOK_SECRET;
      else process.env.POSTMARK_WEBHOOK_SECRET = prev;
    }
  });
});
