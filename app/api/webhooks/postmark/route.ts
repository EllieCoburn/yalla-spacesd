import { getDb, isDbConfigured } from "@/lib/db";
import { recordEmailEvent, webhookAuthorized, type PostmarkEvent } from "@/lib/notify/tracking";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Postmark delivery, open and bounce reports (Postmark → Servers → Webhooks), protected by Basic auth. */
export async function POST(req: Request) {
  const secret = process.env.POSTMARK_WEBHOOK_SECRET;
  if (!isDbConfigured() || !secret) return new Response("Email tracking is not configured", { status: 503 });
  if (!webhookAuthorized(req.headers.get("authorization"), secret)) return new Response("Unauthorized", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="postmark"' } });
  const raw = await req.text();
  if (raw.length > 64_000) return new Response("Too large", { status: 413 });
  let event: PostmarkEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const result = await recordEmailEvent(getDb(), event);
  return new Response(result, { status: 200 });
}
