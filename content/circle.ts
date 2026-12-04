/**
 * Yalla Circle: page copy. Prices and monthly allocations come from the database (Admin →
 * Yalla Circle); the defaults below are only used when no database is connected.
 */
import type { MarkName } from "@/components/brand/marks";

export const PLAN_DEFAULTS = [
  { tier: "play", name: "Play", priceCents: 12000, allocationCents: 13500, minExperiences: 2 },
  { tier: "gather", name: "Gather", priceCents: 18000, allocationCents: 20000, minExperiences: 3 },
  { tier: "belong", name: "Belong", priceCents: 24000, allocationCents: 27000, minExperiences: 4 },
];

/** A motif and a soft background for each card; all three are meant to feel equally welcoming. */
export const PLAN_LOOK: Record<string, { mark: MarkName; bg: string }> = {
  play: { mark: "sun", bg: "bg-mist" },
  gather: { mark: "arch", bg: "bg-sand" },
  belong: { mark: "palm", bg: "bg-paper" },
};

export const WALLET_EXPLAINER =
  "Your Circle balance is purchased value you spend on Camp Yalla and Yalla Happenings (including Immersive Play): share it between your children and book whatever fits your family’s schedule. It never expires, and it’s separate from your Yalla Wallet.";

/**
 * The recurring-billing summary families agree to before paying (membership.TERMS_VERSION). Written to the
 * California Automatic Renewal Law (Bus. & Prof. Code §§ 17600–17606): the offer, price, renewal timing, how
 * to cancel and what happens to the balance, shown before payment and confirmed by email afterwards.
 */
export const billingTerms = (p: { name: string; price: string; allocation: string; today: string; firstBalance: string; renewal: string }) => [
  `Today you’ll pay ${p.today}, and once the payment succeeds ${p.firstBalance} is added to your Circle balance.`,
  `AUTOMATIC RENEWAL: from ${p.renewal}, your ${p.name} membership renews automatically on the 1st of every month until you cancel. ${p.price} is charged to your saved card each month, and ${p.allocation} is added to your Circle balance after each successful payment.`,
  "Cancel anytime, online, in your Family Portal (Circle → End my Circle membership). Automatic renewal stops right away and there are no further charges; your Circle membership stays active through the period you’ve already paid for.",
  "Circle balance you’ve paid for never expires, carries over month to month, and stays yours after you cancel. It can be used for Camp Yalla and Yalla Happenings (not Yalla Flex or Club Yalla) and is spent oldest first. It’s separate from your Yalla Wallet.",
  "Upgrade anytime, right away; a downgrade starts at your next renewal. You can pause for up to 60 days, starting at least 30 days after you ask.",
  "We’ll email you a confirmation of these terms and how to cancel. If we ever change the price of your membership, we’ll tell you in advance, before it applies.",
];
