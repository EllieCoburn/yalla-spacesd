import { safeEqual } from "@/lib/auth/crypto";
import { getDb, isDbConfigured } from "@/lib/db";
import { trustedBaseUrl } from "@/lib/base-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Friday evening (Vercel Cron, 01:00 UTC Saturday = 6pm Pacific in daylight time): the "Priority Flex booking is
 * open" email to Circle families. In standard time the evening run (02:00 UTC = 6pm) sends it instead. Sending is
 * recorded once per week, so running both, or running twice, never sends twice.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !isDbConfigured()) return new Response("Cron is not configured", { status: 503 });
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`)) return new Response("Unauthorized", { status: 401 });
  const { sendWeeklyRelease } = await import("@/lib/circle/release");
  const r = await sendWeeklyRelease(getDb(), { baseUrl: trustedBaseUrl(new URL(req.url).host) });
  return Response.json({ circleRelease: r.sent, week: r.week });
}
