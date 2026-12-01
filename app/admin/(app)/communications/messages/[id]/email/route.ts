import { eq } from "drizzle-orm";
import { sentEmailHtml } from "@/lib/admin/message-email";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { messages } from "@/lib/db/schema";

/** A sent message opened on its own (new tab), as the designed email the recipient got. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requirePermission("communications.view");
  const { id } = await params;
  const [m] = await getDb().select().from(messages).where(eq(messages.id, String(id).slice(0, 60)));
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(sentEmailHtml(m, { seeMoney: can(staff, "billing.view") }), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
