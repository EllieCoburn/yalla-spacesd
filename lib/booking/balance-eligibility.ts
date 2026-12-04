/**
 * Which programs a balance can pay for.
 *
 * - Yalla Wallet credit: decided by the program's category (its `kind`), never by searching names:
 *   Camp Yalla (camp) and Yalla Happenings (happening, weekend, parents_night) yes; Yalla Flex, Club Yalla and
 *   anything else no. Value returned to the Wallet from a Circle-funded booking follows Circle's rule instead.
 * - Yalla Circle balance: set per program in Admin → Yalla Circle → Eligible services, with per-session overrides
 *   (`circleEligible` below). Yalla Flex, Camp Yalla, Weekend Play, After Hours and Immersive Play start on.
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

/**
 * Yalla Circle balance is configured per program in Admin → Yalla Circle → Eligible services (both switches on),
 * with an optional per-session override (e.g. one Yalla Happening). Nothing is eligible unless an administrator turned it on.
 */
export const circleEligible = (r: { own: boolean | null; program: boolean; redeem: boolean }) => r.own ?? (r.program && r.redeem);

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
