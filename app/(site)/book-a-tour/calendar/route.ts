import { eq } from "drizzle-orm";
import { trustedBaseUrl } from "@/lib/base-url";
import { getDb, isDbConfigured } from "@/lib/db";
import { tourInvites, tourRegistrations } from "@/lib/db/schema";
import { validLinkKey } from "@/lib/links";
import { privateTourIcs } from "@/lib/ops/private-tours";
import { tourIcs } from "@/lib/ops/tours";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ics = (body: string) =>
  new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="yalla-tour.ics"', "Cache-Control": "private, no-store" } });

/** "Add it to your calendar" from a tour confirmation email (private link): a group tour (r) or a private tour (i). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("k");
  if (!isDbConfigured()) return new Response("Not found", { status: 404 });
  const base = trustedBaseUrl(url.host);
  const inviteId = (url.searchParams.get("i") ?? "").slice(0, 60);
  if (inviteId) {
    if (!validLinkKey("tourinvite", inviteId, key)) return new Response("Not found", { status: 404 });
    const [inv] = await getDb().select().from(tourInvites).where(eq(tourInvites.id, inviteId));
    if (!inv || inv.status !== "booked" || !inv.chosenAt) return new Response("No tour time is booked.", { status: 404 });
    return ics(privateTourIcs({ id: inv.id, chosenAt: inv.chosenAt, minutes: inv.minutes }, base));
  }
  const id = (url.searchParams.get("r") ?? "").slice(0, 60);
  if (!validLinkKey("tour", id, key)) return new Response("Not found", { status: 404 });
  const [r] = await getDb().select().from(tourRegistrations).where(eq(tourRegistrations.id, id));
  if (!r || r.status !== "confirmed") return new Response("This tour sign-up was cancelled.", { status: 404 });
  return ics(tourIcs(r, base));
}
