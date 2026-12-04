/**
 * Yalla Circle: page copy and the illustrative months. Prices and monthly credit come from the database (Admin →
 * Yalla Circle → Memberships & pricing) and the booking system's own prices; the defaults below are only used when
 * no database is connected. Nothing here sets a price.
 */
import type { MarkName } from "@/components/brand/marks";

export const PLAN_DEFAULTS = [
  { tier: "circle-250", name: "Circle 250", priceCents: 25000, allocationCents: 27000, badge: null as string | null },
  { tier: "circle-500", name: "Circle 500", priceCents: 50000, allocationCents: 55000, badge: null as string | null },
  { tier: "circle-900", name: "Circle 900", priceCents: 90000, allocationCents: 100000, badge: "Best value" as string | null },
];

/** A motif and a ground for each membership card. */
export const PLAN_LOOK: Record<string, { mark: MarkName; bg: string }> = {
  "circle-250": { mark: "sun", bg: "bg-paper" },
  "circle-500": { mark: "arch", bg: "bg-sand" },
  "circle-900": { mark: "palm", bg: "bg-mist" },
};

/** Who Circle suits (hero and "designed for" strip). */
export const CIRCLE_FOR = [
  "Parents with rotating or unpredictable schedules",
  "Freelancers, founders and remote professionals",
  "Families with more than one child",
  "Families who need the occasional evening or Saturday",
  "Time for appointments, errands or a long run",
  "Care alongside a nanny, school or grandparents",
];

export const WALLET_EXPLAINER =
  "Your Circle balance is one family wallet, in dollars, shared by all your children. Yalla’s complimentary credit is used first. Whatever you’ve contributed never expires, and stays yours if you ever cancel.";

/**
 * The recurring-billing summary families agree to before paying (membership.TERMS_VERSION). Written to the
 * California Automatic Renewal Law (Bus. & Prof. Code §§ 17600–17606): the offer, price, renewal timing, how
 * to cancel and what happens to the balance, shown before payment and confirmed by email afterwards.
 * Review with counsel before launch; bump TERMS_VERSION whenever this wording changes.
 */
export const billingTerms = (p: { name: string; price: string; allocation: string; today: string; firstBalance: string; renewal: string; eligible?: string }) => [
  `Today you’ll pay ${p.today}, and once the payment succeeds ${p.firstBalance} is added to your Circle balance.`,
  `AUTOMATIC RENEWAL: from ${p.renewal}, your ${p.name} membership renews automatically on the 1st of every month until you cancel. ${p.price} is charged to your saved card each month, and ${p.allocation} (your contribution plus Yalla’s complimentary Circle credit) is added to your Circle balance after each successful payment.`,
  "Cancel anytime, online, in your Family Portal (My Circle → End my Circle membership). Automatic renewal stops right away and there are no further charges. Your membership stays active through the period you’ve already paid for.",
  `Your Circle balance can be used for ${p.eligible ?? "anything you book on our website"}, for any of your children, subject to availability. Complimentary Circle credit is used first. The balance you’ve paid for never expires, carries over month to month, and stays yours after you cancel. It’s separate from your Yalla Wallet.`,
  "While your membership is active, everything you book beyond your balance is 5% less, and you get priority booking. Reservations are always subject to availability.",
  "Upgrade anytime, right away. A downgrade starts at your next renewal. You can pause for up to 60 days, starting at least 30 days after you ask.",
  "We’ll email you a confirmation of these terms and how to cancel. If we ever change the price of your membership, we’ll tell you in advance, before it applies.",
];

/* ── "What could your week look like?" ── */

/** A booking in an example week. Day 0 is Monday. Prices and hours come live from the booking system. */
export type WeekItem = { service: "flex-full" | "flex-half" | "weekend" | "evening" | "immersive" | "happening"; day: number };

export const WEEK_SLUG: Record<WeekItem["service"], string> = {
  "flex-full": "yalla-flex",
  "flex-half": "yalla-flex",
  weekend: "yalla-weekends",
  evening: "yalla-after-hours",
  immersive: "immersive-play",
  happening: "yalla-happenings",
};

/** The example child: a three-year-old (Wildflowers), old enough for everything shown, so every example is bookable as is. */
export const WEEK_CHILD = { group: "wildflowers", label: "a three-year-old" };

export const WEEK_SCENARIOS: { key: string; title: string; story: string; items: WeekItem[] }[] = [
  {
    key: "busy",
    title: "The busy workweek",
    story: "A launch, a deadline and a full inbox. Three long days to get it done, and Wednesday morning for everything else.",
    items: [
      { service: "flex-full", day: 0 },
      { service: "flex-full", day: 1 },
      { service: "flex-half", day: 2 },
      { service: "flex-full", day: 3 },
    ],
  },
  {
    key: "breathing",
    title: "A little breathing room",
    story: "Two quiet mornings to catch up, a doctor’s appointment without a toddler in tow, and Friday night out together.",
    items: [
      { service: "flex-half", day: 1 },
      { service: "flex-half", day: 3 },
      { service: "evening", day: 4 },
    ],
  },
  {
    key: "weekend",
    title: "The weekend reset",
    story: "Weekdays are covered. This week, the help you need is a Friday dinner for two, a slow Saturday morning and a Sunday gathering to round it off.",
    items: [
      { service: "evening", day: 4 },
      { service: "weekend", day: 5 },
      { service: "happening", day: 6 },
    ],
  },
  {
    key: "everything",
    title: "A bit of everything",
    story: "A full day to focus, a morning for errands, an evening to yourselves and a Saturday they’ll talk about all week.",
    items: [
      { service: "flex-full", day: 0 },
      { service: "flex-half", day: 2 },
      { service: "evening", day: 4 },
      { service: "immersive", day: 5 },
    ],
  },
];
