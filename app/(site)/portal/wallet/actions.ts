"use server";

import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { submitEnquiry } from "@/lib/ops/enquiries";
import { CASH_REDEMPTION_LIMIT_CENTS, cashRedeemable, usd } from "@/lib/playpass/wallet";
import { getGuardian, requestContext } from "../session";

/**
 * A family asking to take a covered balance under $15 as cash (Cal. Civ. Code § 1749.5(b)(2)). It goes to the
 * team's inbox with the amount; staff pay it out and record it (Admin → Play Passes → the family → Redeem for cash).
 */
export async function requestCashAction() {
  const g = await getGuardian();
  if (!g) redirect("/portal?signin=1&next=/portal/wallet");
  const db = getDb();
  const cents = await cashRedeemable(db, g.familyId);
  if (cents <= 0 || cents >= CASH_REDEMPTION_LIMIT_CENTS) redirect("/portal/wallet?cash=unavailable");
  const { baseUrl, ip } = await requestContext();
  try {
    await submitEnquiry(db, {
      kind: "question",
      name: `${g.firstName} ${g.lastName}`.trim(),
      email: g.email,
      details: [
        { label: "Request", value: `Cash redemption of our balance under ${usd(CASH_REDEMPTION_LIMIT_CENTS)}` },
        { label: "Covered balance (Play Pass + paid Yalla Wallet value)", value: usd(cents) },
      ],
      familyId: g.familyId,
      ip: ip ?? null,
      baseUrl,
    });
  } catch {
    redirect("/portal/wallet?cash=error");
  }
  redirect("/portal/wallet?cash=requested");
}
