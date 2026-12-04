/**
 * Yalla Circle: page copy and the illustrative months. Prices and monthly credit come from the database (Admin →
 * Yalla Circle → Memberships & pricing) and the booking system's own prices; the defaults below are only used when
 * no database is connected. Nothing here sets a price.
 */
import type { MarkName } from "@/components/brand/marks";
import type { CareKind } from "@/lib/circle/calculator";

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
  "Your Circle balance is one family wallet, in dollars, shared by all your children. Yalla’s complimentary credit is used first, then what you’ve contributed. The balance you’ve paid for never expires and stays yours if you cancel. It’s separate from your Yalla Wallet.";

/**
 * The recurring-billing summary families agree to before paying (membership.TERMS_VERSION). Written to the
 * California Automatic Renewal Law (Bus. & Prof. Code §§ 17600–17606): the offer, price, renewal timing, how
 * to cancel and what happens to the balance, shown before payment and confirmed by email afterwards.
 * Review with counsel before launch; bump TERMS_VERSION whenever this wording changes.
 */
export const billingTerms = (p: { name: string; price: string; allocation: string; today: string; firstBalance: string; renewal: string; eligible?: string }) => [
  `Today you’ll pay ${p.today}, and once the payment succeeds ${p.firstBalance} is added to your Circle balance.`,
  `AUTOMATIC RENEWAL: from ${p.renewal}, your ${p.name} membership renews automatically on the 1st of every month until you cancel. ${p.price} is charged to your saved card each month, and ${p.allocation} (your contribution plus Yalla’s complimentary Circle credit) is added to your Circle balance after each successful payment.`,
  "Cancel anytime, online, in your Family Portal (My Circle → End my Circle membership). Automatic renewal stops right away and there are no further charges; your membership stays active through the period you’ve already paid for.",
  `Your Circle balance can be used for ${p.eligible ?? "the services Yalla marks as Circle-eligible"}, for any of your children, subject to availability. Complimentary Circle credit is used first. The balance you’ve paid for never expires, carries over month to month, and stays yours after you cancel. It’s separate from your Yalla Wallet. It isn’t used for Club Yalla tuition.`,
  "While your membership is active, eligible care beyond your balance is 5% less, and you get priority booking. Reservations are always subject to availability.",
  "Upgrade anytime, right away; a downgrade starts at your next renewal. You can pause for up to 60 days, starting at least 30 days after you ask.",
  "We’ll email you a confirmation of these terms and how to cancel. If we ever change the price of your membership, we’ll tell you in advance, before it applies.",
];

/* ── Illustrative months ── */

/**
 * A service in an example month. `flex` uses the chosen age group's live Flex rate; the others use the live price of
 * the program with that slug. An example whose service isn't Circle-eligible right now is left out automatically.
 */
export type ScenarioItem = { service: "flex-full" | "flex-half" | "weekend" | "evening" | "immersive" | "camp"; qty: number; child?: 0 | 1; week?: number[] };

export const SERVICE_SLUG: Record<Exclude<ScenarioItem["service"], "flex-full" | "flex-half">, string> = {
  weekend: "yalla-weekends",
  evening: "yalla-after-hours",
  immersive: "immersive-play",
  camp: "camp-yalla",
};

export const SERVICE_KIND: Record<ScenarioItem["service"], CareKind> = {
  "flex-full": "weekday-full",
  "flex-half": "weekday-half",
  weekend: "weekend",
  evening: "evening",
  immersive: "immersive",
  camp: "camp",
};

export type Scenario = {
  key: string;
  title: string;
  who: string;
  /** Children in the example: Flex age group key (lib/booking/flex FLEX_GROUPS) and a name for the calendar. */
  children: { name: string; group: string }[];
  /** What the family books on each membership. */
  byTier: Record<string, ScenarioItem[]>;
};

export const SCENARIOS: Scenario[] = [
  {
    key: "workweek",
    title: "The flexible workweek",
    who: "A parent whose deadlines move. Full days when work is heavy, mornings when it isn’t.",
    children: [{ name: "Ava", group: "saplings" }],
    byTier: {
      "circle-250": [
        { service: "flex-full", qty: 1 },
        { service: "flex-half", qty: 2 },
      ],
      "circle-500": [
        { service: "flex-full", qty: 3 },
        { service: "flex-half", qty: 1 },
      ],
      "circle-900": [
        { service: "flex-full", qty: 4 },
        { service: "flex-half", qty: 1 },
        { service: "weekend", qty: 2 },
      ],
    },
  },
  {
    key: "weekend",
    title: "The weekend family",
    who: "Weekdays are covered. Saturdays and the odd evening out are where Yalla fits.",
    children: [{ name: "Leo", group: "wildflowers" }],
    byTier: {
      "circle-250": [
        { service: "weekend", qty: 3 },
        { service: "evening", qty: 1 },
        { service: "immersive", qty: 1 },
      ],
      "circle-500": [
        { service: "weekend", qty: 4 },
        { service: "evening", qty: 3 },
        { service: "immersive", qty: 3 },
      ],
      "circle-900": [
        { service: "weekend", qty: 4 },
        { service: "evening", qty: 4 },
        { service: "immersive", qty: 4 },
        { service: "flex-full", qty: 2 },
      ],
    },
  },
  {
    key: "siblings",
    title: "The sibling household",
    who: "Two children, two ages, one wallet. Different days, sometimes the same one.",
    children: [
      { name: "Mila", group: "saplings" },
      { name: "Theo", group: "wildflowers" },
    ],
    byTier: {
      "circle-250": [
        { service: "flex-half", qty: 1, child: 0 },
        { service: "weekend", qty: 1, child: 0 },
        { service: "flex-half", qty: 1, child: 1 },
        { service: "weekend", qty: 1, child: 1 },
      ],
      "circle-500": [
        { service: "flex-full", qty: 1, child: 0 },
        { service: "flex-half", qty: 1, child: 0 },
        { service: "flex-full", qty: 1, child: 1 },
        { service: "weekend", qty: 2, child: 1 },
      ],
      "circle-900": [
        { service: "flex-full", qty: 2, child: 0 },
        { service: "flex-half", qty: 1, child: 0 },
        { service: "flex-full", qty: 2, child: 1 },
        { service: "flex-half", qty: 1, child: 1 },
        { service: "weekend", qty: 2, child: 1 },
        { service: "immersive", qty: 1, child: 1 },
      ],
    },
  },
  {
    key: "everything",
    title: "A little bit of everything",
    who: "A weekday to work, a Saturday morning together, an evening to yourselves.",
    children: [{ name: "Noor", group: "sprouts" }],
    byTier: {
      "circle-250": [
        { service: "flex-half", qty: 2 },
        { service: "weekend", qty: 1 },
        { service: "immersive", qty: 1 },
        { service: "evening", qty: 1 },
      ],
      "circle-500": [
        { service: "flex-full", qty: 2 },
        { service: "flex-half", qty: 1 },
        { service: "weekend", qty: 1 },
        { service: "immersive", qty: 1 },
        { service: "evening", qty: 1 },
      ],
      "circle-900": [
        { service: "flex-full", qty: 3 },
        { service: "flex-half", qty: 2 },
        { service: "weekend", qty: 1 },
        { service: "immersive", qty: 1 },
        { service: "evening", qty: 1 },
        { service: "camp", qty: 1 },
      ],
    },
  },
  {
    key: "busy",
    title: "The busy month",
    who: "A launch, a move, a houseguest. The balance runs out and booking simply carries on, 5% less.",
    children: [{ name: "Sami", group: "saplings" }],
    byTier: {
      "circle-250": [
        { service: "flex-full", qty: 2 },
        { service: "flex-half", qty: 1 },
      ],
      "circle-500": [
        { service: "flex-full", qty: 4 },
        { service: "flex-half", qty: 2 },
      ],
      "circle-900": [
        { service: "flex-full", qty: 6 },
        { service: "flex-half", qty: 2 },
        { service: "weekend", qty: 1 },
      ],
    },
  },
];

/** The brand architecture (Which Yalla offering is right for your family?). */
export const OFFERINGS = [
  {
    name: "Club Yalla",
    href: "/club-yalla",
    purpose: "Consistent, recurring weekday childcare and coworking",
    best: "You need the same days every week, in a small cohort with familiar caregivers.",
    how: "Apply · monthly tuition · fixed weekly days",
  },
  {
    name: "Yalla Circle",
    href: "/circle",
    purpose: "A flexible monthly membership with shared spending credit and priority access",
    best: "Your weeks change. You want care you can count on without committing to set days.",
    how: "Join online · one household wallet · book any eligible day",
    featured: true,
  },
  {
    name: "Yalla Flex",
    href: "/programs/yalla-flex",
    purpose: "Individual pay-as-you-go childcare reservations",
    best: "You need care now and then, and would rather not have a membership.",
    how: "Book a day when a spot opens · standard pricing",
  },
  {
    name: "Yalla Happenings",
    href: "/programs/yalla-happenings",
    purpose: "Special events, seasonal programming and community experiences",
    best: "You’re here for Saturday play, an evening out or a seasonal camp.",
    how: "Book by the session · standard pricing",
  },
];
