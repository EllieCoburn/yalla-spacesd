import "server-only";
/**
 * Who can see Finance. It holds personal as well as business finances, so it's off for every staff member until an
 * owner turns it on for that specific person (Settings → Staff & roles). Role permissions never grant it, and every
 * finance page, loader and action checks it on the server.
 */
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { audit, OpsError, type Actor } from "@/lib/audit";
import { getStaff, requireStaff } from "@/lib/auth/session";
import { staffActor, staffReady, type StaffContext } from "@/lib/auth/staff";
import type { Executor } from "@/lib/db";
import { staffUsers } from "@/lib/db/schema";

export async function setFinanceAccess(db: Executor, actor: Actor, staffId: string, on: boolean) {
  const [u] = await db.update(staffUsers).set({ financeAccess: on }).where(eq(staffUsers.id, staffId)).returning();
  if (!u) throw new OpsError("not_found", "Staff member not found.");
  await audit(db, actor, { action: on ? "finance.access_granted" : "finance.access_removed", entityType: "staff", entityId: staffId, summary: `Finance access ${on ? "turned on" : "turned off"} for ${u.name}` });
  return u;
}

/** For finance pages: signed in, two-step verified, and Finance turned on for this person. */
export async function requireFinance(): Promise<StaffContext> {
  const staff = await requireStaff();
  if (!staff.financeAccess) redirect("/admin/forbidden?need=finance");
  return staff;
}

/** For finance server actions. Throws (never redirects) so the caller gets a clear message. */
export async function financeActor(): Promise<{ staff: StaffContext; actor: Actor }> {
  const staff = await getStaff();
  if (!staff || !staffReady(staff)) throw new OpsError("auth", "Your session has ended. Please sign in again.");
  if (!staff.financeAccess) throw new OpsError("forbidden", "Finance isn’t turned on for your account.");
  return { staff, actor: staffActor(staff) };
}
