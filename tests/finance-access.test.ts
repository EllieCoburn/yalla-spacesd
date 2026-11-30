/** Finance is for one account only: the core owner named by FINANCE_OWNER_EMAIL, holding the Owner role. */
import { describe, expect, it } from "vitest";
import { isFinanceOwner } from "@/lib/finance/owner";

const OWNER = "core.owner@example.com";

describe("Who can see Finance", () => {
  it("is the named account with the Owner role, and nobody else", () => {
    expect(isFinanceOwner({ email: OWNER, roleKey: "owner" }, OWNER)).toBe(true);
    expect(isFinanceOwner({ email: " Core.Owner@Example.com ", roleKey: "owner" }, OWNER)).toBe(true);
    // Another owner-role account, or every other role, is refused.
    expect(isFinanceOwner({ email: "second.owner@example.com", roleKey: "owner" }, OWNER)).toBe(false);
    for (const roleKey of ["ops", "billing", "educator", "admin"]) expect(isFinanceOwner({ email: "someone@example.com", roleKey }, OWNER)).toBe(false);
    // The named email on a lesser role (e.g. after a role change) is refused too.
    expect(isFinanceOwner({ email: OWNER, roleKey: "ops" }, OWNER)).toBe(false);
  });

  it("is closed to everyone when the owner isn't named", () => {
    expect(isFinanceOwner({ email: OWNER, roleKey: "owner" }, undefined)).toBe(false);
    expect(isFinanceOwner({ email: OWNER, roleKey: "owner" }, "")).toBe(false);
    expect(isFinanceOwner({ email: "", roleKey: "owner" }, "")).toBe(false);
    expect(isFinanceOwner(null, OWNER)).toBe(false);
  });
});
