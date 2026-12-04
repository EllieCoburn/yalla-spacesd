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

export const WALLET_EXPLAINER =
  "Your Circle balance is one family wallet, in dollars, shared by all your children. Yalla’s complimentary credit is used first and is available through the end of the month it’s added. Credit from your membership payments never expires, and stays yours if you ever cancel.";

/**
 * The recurring-billing summary families agree to before paying (membership.TERMS_VERSION). Written to the
 * California Automatic Renewal Law (Bus. & Prof. Code §§ 17600–17606): the offer, price, renewal timing, how
 * to cancel and what happens to the balance, shown before payment and confirmed by email afterwards.
 * Review with counsel before launch; bump TERMS_VERSION whenever this wording changes.
 */
export const billingTerms = (p: { name: string; price: string; allocation: string; today: string; firstBalance: string; renewal: string; eligible?: string }) => [
  `Yalla Circle is a month-to-month membership with no minimum term. Today you’ll pay ${p.today}, and ${p.firstBalance} in monthly Yalla credit is added to your Circle balance when your payment is confirmed.`,
  `AUTOMATIC RENEWAL: from ${p.renewal}, your ${p.name} membership renews automatically on the 1st of every month until you cancel. ${p.price} is charged to your saved card each month, and ${p.allocation} in monthly Yalla credit (your monthly membership plus Yalla’s complimentary credit) is added to your Circle balance with each payment.`,
  "You may cancel at any time with 14 days’ notice, online in your Family Portal (My Circle → End my Circle membership). Your notice begins on the day we receive your request. Your membership stays active through the end of the notice period or the period you’ve already paid for, whichever is later. If your notice runs past the 1st, that month’s charge covers only the remaining notice days, with matching balance added. Nothing is charged after that.",
  `Your Circle balance can be used for ${p.eligible ?? "anything you book on our website"}, for any of your children, subject to availability. Complimentary Yalla credit is used first and is available through the last day of the month it’s added. UNUSED COMPLIMENTARY CREDIT EXPIRES AT THE END OF EACH MONTH. Credit from your membership payments never expires, carries over month to month, and stays yours after you cancel. It’s separate from your Yalla Wallet.`,
  "While your membership is active, everything you book beyond your balance is 5% less, and you get priority Yalla Flex booking. Reservations are always subject to availability.",
  "Upgrade anytime, right away. A downgrade starts at your next renewal. You can pause for up to 60 days, starting at least 30 days after you ask.",
  "We’ll email you a confirmation of these terms and how to cancel. If we ever change the price of your membership, we’ll tell you in advance, before it applies.",
];

/* ── "What could your week look like?" ──
 * Yalla Flex days (full or half) are coworking with onsite childcare: the parent works here all day. Only drop-off
 * sessions (evenings, weekend and Immersive Play) may be written as time away. See CLAUDE.md, "Program attendance". */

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
    story: "A launch, a deadline and a full inbox. Three full workdays in our coworking space and a focused Wednesday morning, with your little one just down the hall.",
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
    story: "Two quiet mornings to catch up on work while your child plays nearby, then Friday night out together while they enjoy an evening at Yalla.",
    items: [
      { service: "flex-half", day: 1 },
      { service: "flex-half", day: 3 },
      { service: "evening", day: 4 },
    ],
  },
  {
    key: "weekend",
    title: "The weekend reset",
    story: "Weekdays are covered. This week, the help you need is a Friday dinner for two, a Saturday morning to yourselves and a Sunday gathering together to round it off.",
    items: [
      { service: "evening", day: 4 },
      { service: "weekend", day: 5 },
      { service: "happening", day: 6 },
    ],
  },
  {
    key: "everything",
    title: "A bit of everything",
    story: "A full workday and a focused morning in our coworking space, an evening to yourselves, and a Saturday they’ll talk about all week while you head out for a long run.",
    items: [
      { service: "flex-full", day: 0 },
      { service: "flex-half", day: 2 },
      { service: "evening", day: 4 },
      { service: "immersive", day: 5 },
    ],
  },
];
