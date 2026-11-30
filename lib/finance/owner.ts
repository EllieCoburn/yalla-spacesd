/**
 * Who can see Finance: exactly one account, the business's core owner. It's named by the FINANCE_OWNER_EMAIL
 * server setting (kept in the hosting settings, never in code), and that account must also hold the Owner role.
 * Nobody else can be given access from inside the portal, whatever their role. If the setting is missing, no one
 * can open Finance.
 */
export function isFinanceOwner(staff: { email: string; roleKey: string } | null | undefined, ownerEmail = process.env.FINANCE_OWNER_EMAIL) {
  const want = (ownerEmail ?? "").trim().toLowerCase();
  if (!staff || !want || !want.includes("@")) return false;
  return staff.roleKey === "owner" && staff.email.trim().toLowerCase() === want;
}
