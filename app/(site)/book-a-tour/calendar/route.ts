import { eq } from "drizzle-orm";
import { trustedBaseUrl } from "@/lib/base-url";
import { getDb, isDbConfigured } from "@/lib/db";
import { tourRegistrations } from "@/lib/db/schema";
import { validLinkKey } from "@/lib/links";
import { tourIcs } from "@/lib/ops/tours";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Add it to your calendar" from the tour confirmation email (private link). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = (url.searchParams.get("r") ?? "").slice(0, 60);
  if (!isDbConfigured() || !validLinkKey("tour", id, url.searchParams.get("k"))) return new Response("Not found", { status: 404 });
  const [r] = await getDb().select().from(tourRegistrations).where(eq(tourRegistrations.id, id));
  if (!r || r.status !== "confirmed") return new Response("This tour sign-up was cancelled.", { status: 404 });
  return new Response(tourIcs(r, trustedBaseUrl(url.host)), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="yalla-tour.ics"', "Cache-Control": "private, no-store" },
  });
}
