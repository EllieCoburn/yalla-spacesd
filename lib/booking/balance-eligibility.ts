/**
 * Which programs a balance can pay for.
 *
 * - Yalla Wallet credit: decided by the program's category (its `kind`), never by searching names:
 *   Camp Yalla (camp) and Yalla Happenings (happening, weekend, parents_night) yes; Yalla Flex, Club Yalla and
 *   anything else no. Value returned to the Wallet from a Circle-funded booking follows Circle's rule instead.
 * - Yalla Circle balance (and the member saving): everything a family can book on the website (every program's
 *   sessions and space reservations). Club Yalla tuition is billed separately and isn't a booking.
 *
 * Shared by the server (which enforces it) and the checkout (which explains it).
 */
export type BalanceCategory = "camp_yalla" | "yalla_happenings" | "yalla_flex" | "club_yalla" | "other";

export function balanceCategory(kind: string | null | undefined): BalanceCategory {
  switch (kind) {
    case "camp":
      return "camp_yalla";
    case "happening":
    case "weekend":
    case "parents_night":
      return "yalla_happenings";
    case "drop_in":
      return "yalla_flex";
    case "membership":
      return "club_yalla";
    default:
      return "other";
  }
}

/** Yalla Circle balance pays for any booking (Club Yalla tuition is billed separately, never as a booking). */
export const circleEligible = (kind: string | null | undefined) => !!kind && kind !== "membership";

/** Yalla Wallet credit's eligibility, by program category. */
export const balanceEligible = (kind: string | null | undefined) => {
  const c = balanceCategory(kind);
  return c === "camp_yalla" || c === "yalla_happenings";
};

export const ELIGIBLE_LABEL = "Camp Yalla and Yalla Happenings (including Immersive Play)";

/** Why a balance can't be used, in family-facing words. */
export function ineligibleReason(kind: string | null | undefined) {
  const c = balanceCategory(kind);
  if (c === "yalla_flex") return "Yalla Flex isn’t paid with Yalla Wallet credit.";
  if (c === "club_yalla") return "Club Yalla is billed separately, so Circle balance and Yalla Wallet credit can’t be used.";
  return `Circle balance and Yalla Wallet credit can be used for ${ELIGIBLE_LABEL}.`;
}
