/**
 * Email tracking from Postmark: delivery, opens and bounces, reported to /api/webhooks/postmark and matched to the
 * sent message by Postmark's MessageID (saved as the message's provider_ref when it was sent).
 *
 * Opens come from a tiny tracking image Postmark adds to each email, so they are a hint, not proof: Apple Mail
 * loads images on the recipient's behalf (an "open" may not mean it was read), and someone who blocks images
 * won't register an open at all. Delivered and bounced are reliable.
 */
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Executor } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { safeEqual } from "@/lib/auth/crypto";

export type PostmarkEvent = {
  RecordType?: string;
  MessageID?: string;
  DeliveredAt?: string;
  ReceivedAt?: string;
  BouncedAt?: string;
  Type?: string;
  Description?: string;
};

const when = (v: string | undefined) => {
  const d = v ? new Date(v) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
};

/**
 * Postmark sends the webhook with the username and password you put in its URL (https://user:password@…), as
 * HTTP Basic auth. The password must equal POSTMARK_WEBHOOK_SECRET.
 */
export function webhookAuthorized(header: string | null, secret: string | undefined) {
  if (!secret || secret.length < 16 || !header?.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  const password = decoded.slice(decoded.indexOf(":") + 1);
  // Compare digests, so different lengths take the same time.
  const h = (s: string) => createHash("sha256").update(s).digest("hex");
  return decoded.includes(":") && safeEqual(h(password), h(secret));
}

/** Records one Postmark event on its message. Unknown messages and event types are ignored (and acknowledged). */
export async function recordEmailEvent(db: Executor, e: PostmarkEvent): Promise<"recorded" | "ignored"> {
  const ref = typeof e.MessageID === "string" ? e.MessageID.slice(0, 100) : "";
  if (!ref) return "ignored";
  const [m] = await db.select({ id: messages.id }).from(messages).where(eq(messages.providerRef, ref)).limit(1);
  if (!m) return "ignored";
  switch (e.RecordType) {
    case "Delivery": {
      const at = when(e.DeliveredAt);
      await db
        .update(messages)
        .set({ deliveredAt: sql`coalesce(${messages.deliveredAt}, ${at.toISOString()}::timestamptz)`, status: sql`case when ${messages.status} = 'sent' then 'delivered' else ${messages.status} end` })
        .where(eq(messages.id, m.id));
      return "recorded";
    }
    case "Open": {
      const at = when(e.ReceivedAt).toISOString();
      await db
        .update(messages)
        .set({
          openCount: sql`${messages.openCount} + 1`,
          firstOpenedAt: sql`least(coalesce(${messages.firstOpenedAt}, ${at}::timestamptz), ${at}::timestamptz)`,
          lastOpenedAt: sql`greatest(coalesce(${messages.lastOpenedAt}, ${at}::timestamptz), ${at}::timestamptz)`,
          // An open means it arrived, even if the delivery report hasn't come in yet.
          status: sql`case when ${messages.status} = 'sent' then 'delivered' else ${messages.status} end`,
        })
        .where(eq(messages.id, m.id));
      return "recorded";
    }
    case "Bounce":
    case "SpamComplaint": {
      const reason = e.RecordType === "SpamComplaint" ? "Marked as spam by the recipient" : `Bounced${e.Type ? ` (${e.Type})` : ""}${e.Description ? `: ${e.Description}` : ""}`;
      await db
        .update(messages)
        .set({ bouncedAt: when(e.BouncedAt), status: "failed", error: reason.slice(0, 300) })
        .where(eq(messages.id, m.id));
      return "recorded";
    }
    default:
      return "ignored";
  }
}
