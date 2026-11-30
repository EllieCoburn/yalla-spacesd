import "server-only";
/**
 * Finance holds personal as well as business finances, so only the single core owner account can see it (see
 * ./owner.ts). Every finance page, loader and action checks this on the server; there is no way to grant it to
 * anyone else from inside the portal.
 */
import { redirect } from "next/navigation";
import { OpsError, type Actor } from "@/lib/audit";
import { getStaff, requireStaff } from "@/lib/auth/session";
import { staffActor, staffReady, type StaffContext } from "@/lib/auth/staff";
import { isFinanceOwner } from "./owner";

/** For finance pages: signed in, two-step verified, and the core owner account. */
export async function requireFinance(): Promise<StaffContext> {
  const staff = await requireStaff();
  if (!isFinanceOwner(staff)) redirect("/admin/forbidden?need=finance");
  return staff;
}

/** For finance server actions. Throws (never redirects) so the caller gets a clear message. */
export async function financeActor(): Promise<{ staff: StaffContext; actor: Actor }> {
  const staff = await getStaff();
  if (!staff || !staffReady(staff)) throw new OpsError("auth", "Your session has ended. Please sign in again.");
  if (!isFinanceOwner(staff)) throw new OpsError("forbidden", "Finance is only available to the business owner’s account.");
  return { staff, actor: staffActor(staff) };
}
