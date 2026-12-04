/**
 * Yalla Circle FAQs: the full set of questions for the Circle FAQ, grouped by topic.
 *
 * Same shape and formatting as content/faq.ts (a blank line starts a new paragraph, lines starting "- " make a
 * list, [words](/link) makes a link and **words** are bold). `category: "play-pass"` is the internal key of the
 * Circle category; keep it. Entries tagged `pages: { "play-pass": n }` appear in the short FAQ on the Circle page.
 *
 * Drafts never appear on the site. Where Yalla hasn’t decided something yet, the entry stays a draft, with `needs`
 * saying exactly what Yalla must confirm.
 */
import type { Faq } from "./faq";

export const CIRCLE_FAQ_GROUPS = [
  { key: "getting-started", label: "Getting started" },
  { key: "family", label: "Family and siblings" },
  { key: "reservations", label: "Reservations and availability" },
  { key: "credits", label: "Credits and payments" },
  { key: "services", label: "Eligible services" },
  { key: "managing", label: "Managing your membership" },
  { key: "changes", label: "Cancellations and changes" },
] as const;

export type CircleFaqGroup = (typeof CIRCLE_FAQ_GROUPS)[number]["key"];

const POLICY_LINK = "[cancellation and refund policy](/faq?q=cancellation-refund-policy)";

export const CIRCLE_FAQS: (Faq & { group: CircleFaqGroup })[] = [
  /* ── Getting started ── */
  {
    id: "circle-what-is",
    group: "getting-started",
    category: "play-pass",
    pages: { "play-pass": 1 },
    order: 10,
    status: "published",
    question: "What is Yalla Circle?",
    answer:
      "Yalla Circle is a flexible monthly membership for your whole household. Each month, your payment becomes a Circle balance your family spends on eligible Yalla care, such as Yalla Flex days, Camp Yalla, Weekend Play, After Hours evenings and Immersive Play, with a little extra from Yalla on top.\n\nMembers also save 5% on eligible bookings beyond their balance and get first access to the booking calendar. There are no fixed days: you book what fits your family’s week, subject to availability. [Explore Yalla Circle](/circle).",
  },
  {
    id: "circle-how-it-works",
    group: "getting-started",
    category: "play-pass",
    pages: { "play-pass": 3 },
    order: 20,
    status: "published",
    question: "How does membership work?",
    answer:
      "- **Choose a membership.** Each one is named after its monthly price.\n- **Your balance arrives.** Once each monthly payment goes through, your family’s contribution and Yalla’s complimentary Circle credit are added to your Circle balance.\n- **Book as usual.** When you’re signed in, your balance is applied automatically at checkout to eligible bookings, for any of your children. Anything beyond it is paid by card, 5% less.\n\nMemberships are billed on the 1st of each month and renew automatically until you cancel, which you can do online anytime.",
  },
  {
    id: "circle-designed-for",
    group: "getting-started",
    category: "play-pass",
    order: 30,
    status: "published",
    question: "Who is Yalla Circle designed for?",
    answer:
      "Families who come to Yalla often but not on a fixed schedule: a few Flex days here and there, camp when school is out, Saturday play, an evening out. If you already spend about the same each month at Yalla, a Circle gives you more to spend for the same money, a saving on anything beyond it, and first access when the calendar opens.\n\nIf you’d rather have the same weekday spot every week, [Club Yalla](/club-yalla) is built for that.",
  },
  {
    id: "circle-how-to-join",
    group: "getting-started",
    category: "play-pass",
    order: 40,
    status: "published",
    question: "How do I join?",
    answer:
      "Choose a membership on the [Yalla Circle page](/circle) and continue to [join](/circle/join). Already a Yalla family? Sign in first, so your membership joins your family account. Before you pay, we show you your first payment, your first balance and the automatic renewal terms, and ask you to agree to them. Then you pay securely by card.\n\nYour balance is added as soon as your payment goes through, and we email you a confirmation of the terms and how to cancel. Only a guardian who manages billing for the family can start a membership.",
  },
  {
    id: "circle-new-to-yalla",
    group: "getting-started",
    category: "play-pass",
    order: 50,
    status: "published",
    question: "Can I join if my child has never attended Yalla?",
    answer:
      "Yes. When you [join](/circle/join), tell us about yourself and your children, and your Family Portal opens as soon as your first payment goes through. Before your child’s first session, complete their onboarding packet in the [Family Portal](/portal); every child onsite needs one.",
  },
  {
    id: "circle-which-membership",
    group: "getting-started",
    category: "play-pass",
    order: 60,
    status: "published",
    question: "Which membership should I choose?",
    answer:
      "Start with what your family usually spends at Yalla in a month, and choose the membership closest to it. At current prices, for example:\n\n- **Circle 250** ($270 to spend) covers four Weekend Play Sessions for one child, with a little left over.\n- **Circle 500** ($550 to spend) covers three full Flex days in Sprouts or Wildflowers, plus an After Hours evening.\n- **Circle 900** ($1,000 to spend) covers six full Flex days in Sprouts or Wildflowers, with room for a Weekend Play Session.\n\nNot sure? Start smaller. You can upgrade anytime, right away, and anything beyond your balance is simply paid by card at 5% less.",
  },
  {
    id: "circle-required",
    group: "getting-started",
    category: "play-pass",
    order: 70,
    status: "published",
    question: "Is membership required to book care?",
    answer:
      "No. Anyone can book Yalla Flex, Camp Yalla and Yalla Happenings one session at a time at the published price, with or without a membership. [Explore Yalla](/book) to see what’s available. A Circle is simply a way to get more for what you spend, if you come often.",
  },
  {
    id: "circle-vs-club",
    group: "getting-started",
    category: "play-pass",
    order: 80,
    status: "published",
    question: "How is Yalla Circle different from Club Yalla?",
    answer:
      "[Club Yalla](/club-yalla) is consistent weekday childcare and coworking: you apply, choose the same days each week, and pay monthly tuition that holds your child’s spot in their cohort on those days.\n\nYalla Circle has no application and no fixed days. It’s a household balance you spend on the care you choose, when you need it, with every reservation subject to availability. Circle balance can’t be used for Club Yalla tuition, but a Club Yalla family can also have a Circle for Flex days, camps and Happenings.",
  },
  {
    id: "circle-vs-flex",
    group: "getting-started",
    category: "play-pass",
    order: 90,
    status: "published",
    question: "How is Yalla Circle different from Yalla Flex?",
    answer:
      "[Yalla Flex](/programs/yalla-flex) is childcare: individual weekday reservations, full or half days, that anyone can book and pay for as they go.\n\nYalla Circle is a membership, not a program. It’s a way to pay for Flex days and other eligible care from a monthly balance, with Yalla’s complimentary Circle credit on top, a 5% saving on anything beyond your balance, and priority booking.",
  },
  {
    id: "circle-guarantee",
    group: "getting-started",
    category: "play-pass",
    order: 100,
    status: "published",
    question: "Does membership guarantee my child a spot?",
    answer:
      "No. Every reservation is subject to availability, for members and everyone else. A Circle gives you first access when the calendar opens and, on some days, spots set aside for Circle families, but it doesn’t guarantee a particular day, time or cohort. If a session is full, you can join the waitlist from the booking calendar.",
  },

  /* ── Family and siblings ── */
  {
    id: "circle-per-household",
    group: "family",
    category: "play-pass",
    order: 110,
    status: "published",
    question: "Is membership purchased per child or per household?",
    answer: "Per household. Each family has one Circle membership, and its balance is shared by every child registered to your family.",
  },
  {
    id: "circle-all-children",
    group: "family",
    category: "play-pass",
    order: 120,
    status: "published",
    question: "Can all of my children use the same membership?",
    answer:
      "Yes. Your Circle balance works for any child registered to your family, for any eligible program that fits their age. Each booking is charged at its published price per child, and your balance pays for it.",
  },
  {
    id: "circle-different-programs",
    group: "family",
    category: "play-pass",
    order: 130,
    status: "published",
    question: "Can siblings attend different programs?",
    answer:
      "Yes. One child can be at a Flex day while another is at Camp Yalla, on the same day or on different days. The same balance pays for both.",
  },
  {
    id: "circle-multiple-children",
    group: "family",
    category: "play-pass",
    order: 140,
    status: "published",
    question: "Can I book multiple children on the same day?",
    answer:
      "Yes, subject to availability. Choose each child who’s coming when you check out; we’ll only offer the sessions that fit each child’s age. Your balance covers each child’s booking, and anything beyond it is paid by card.",
  },
  {
    id: "circle-sibling-discount",
    group: "family",
    category: "play-pass",
    order: 150,
    status: "draft",
    needs: "Yalla’s decision on whether the sibling discount also applies to Circle-eligible sessions for families with Circle balance (the setting is off by default and flagged as needing a decision).",
    question: "Do siblings receive an additional discount?",
    answer:
      "On Circle-eligible sessions, members pay the published price for each child, and instead of the sibling discount, they save 5% on anything beyond their Circle balance. The After Hours family rate, which caps the price for siblings on the same evening, always applies.",
  },
  {
    id: "circle-both-parents",
    group: "family",
    category: "play-pass",
    order: 160,
    status: "published",
    question: "Can both parents access the family wallet?",
    answer:
      "Yes. Your Circle balance belongs to your family, so it’s applied at checkout whichever guardian on your family account is signed in. Guardians with billing access can also see your balance, its history and your membership receipts under My Circle in the [Family Portal](/portal/circle), and change or cancel the membership.",
  },
  {
    id: "circle-share-household",
    group: "family",
    category: "play-pass",
    order: 170,
    status: "published",
    question: "Can I share my membership with another household?",
    answer:
      "No. A Circle membership and its balance belong to one household and can only be used for children registered to your family. Another family is welcome to start their own.",
  },
  {
    id: "circle-add-child",
    group: "family",
    category: "play-pass",
    order: 180,
    status: "published",
    question: "Can I add another child after joining?",
    answer:
      "Yes, anytime, in your [Family Portal](/portal). Once your child is registered, your balance works for their bookings straight away. Each program’s age range still applies, and your child’s onboarding packet needs to be complete before their first session.",
  },

  /* ── Reservations and availability ── */
  {
    id: "circle-calendar-opens",
    group: "reservations",
    category: "play-pass",
    order: 190,
    status: "draft",
    needs: "The weekly release day and time (currently Friday, 6pm Pacific by default) and the length of the Circle-only window (24 hours by default), plus which programs Yalla releases weekly.",
    question: "When does the weekly booking calendar open?",
    answer:
      "For programs Yalla releases week by week, next week’s calendar (Monday to Sunday) opens to Circle families first on Friday evening, then to everyone once the Circle-only window ends. We email you when your week is ready to plan.",
  },
  {
    id: "circle-priority-booking",
    group: "reservations",
    category: "play-pass",
    order: 200,
    status: "draft",
    needs: "The release time and the length of the Circle-only window before this can say exactly when members get first access.",
    question: "What does priority booking mean?",
    answer:
      "Circle families can book first. For programs Yalla releases week by week, next week’s calendar opens to Circle families on Friday evening, and to everyone else after a Circle-only window. You’ll get a “Your week at Yalla is ready to plan” email when it opens.\n\nPriority booking means first access, not a guaranteed spot: dates, times and cohort placements are always subject to availability. It applies while your membership is active and in good standing, not while it’s paused or a payment is outstanding.",
  },
  {
    id: "circle-designated-spots",
    group: "reservations",
    category: "play-pass",
    order: 210,
    status: "draft",
    needs: "When unused Circle spots open to everyone (48 hours before the session by default).",
    question: "What are designated Circle spots?",
    answer:
      "On select days, some cohorts set aside a few of their regular spots for Circle families. They’re part of the cohort’s usual capacity, not extra places, and Circle families’ bookings fill them first. Any Circle spots still free a set time before the session open to everyone.",
  },
  {
    id: "circle-every-cohort",
    group: "reservations",
    category: "play-pass",
    order: 220,
    status: "published",
    question: "Does every cohort reserve space for Circle families?",
    answer:
      "No. Yalla chooses which cohorts and days have Circle spots, and many don’t. Where there aren’t any, Circle families book the same spots as everyone else, with first access when the calendar opens.",
  },
  {
    id: "circle-how-far-ahead",
    group: "reservations",
    category: "play-pass",
    order: 230,
    status: "draft",
    needs: "The weekly release timing, and which programs release weekly versus further ahead (camps, Happenings).",
    question: "How far in advance can I book care?",
    answer:
      "It depends on the program. For programs Yalla releases week by week, you can book next week once its calendar opens on Friday evening, Circle families first. Camps and Happenings can be booked as soon as their dates are on the calendar. [Explore Yalla](/book) shows everything you can book right now.",
  },
  {
    id: "circle-same-day",
    group: "reservations",
    category: "play-pass",
    order: 240,
    status: "published",
    question: "Can I book care on the same day?",
    answer:
      "Sometimes, if a spot is free. Yalla Flex booking for a day closes at 8:00am that morning, so our team has time to prepare for your child. We can’t promise same-day availability, for members or anyone else. [Explore Yalla](/book) shows what’s open.",
  },
  {
    id: "circle-different-days",
    group: "reservations",
    category: "play-pass",
    order: 250,
    status: "published",
    question: "Can I attend on different days each week?",
    answer: "Yes. There are no fixed days with a Circle: book whichever days suit your family each week, subject to availability.",
  },
  {
    id: "circle-multiple-days",
    group: "reservations",
    category: "play-pass",
    order: 260,
    status: "published",
    question: "Can I reserve multiple days in one week?",
    answer:
      "Yes, as many as you like, subject to availability. Your balance pays for as much as it covers, and the rest is paid by card at 5% less on eligible bookings.",
  },
  {
    id: "circle-day-unavailable",
    group: "reservations",
    category: "play-pass",
    order: 270,
    status: "published",
    question: "What if my preferred day is unavailable?",
    answer:
      "Join the waitlist from the booking calendar, and we’ll let you know if a spot opens. You can also book another day, or another eligible program that day: your balance works the same way for each.",
  },
  {
    id: "circle-waitlist",
    group: "reservations",
    category: "play-pass",
    order: 280,
    status: "published",
    question: "Is there a waitlist?",
    answer:
      "Yes. When a session is full, you can join its waitlist from the booking calendar. For Yalla Flex, when a spot opens on a day with families waiting, we email families in the order they joined, and the first to book gets it. The Flex waitlist for a day closes at 8:00am that morning.\n\nCircle families join the same waitlist as everyone else, and your balance applies when you book.",
  },
  {
    id: "circle-cohort",
    group: "reservations",
    category: "play-pass",
    order: 290,
    status: "published",
    question: "How do I know which cohort my child belongs to?",
    answer:
      "It goes by your child’s age, and when you book, we only offer the sessions that fit it. Yalla Flex has four age groups:\n\n- **Seedlings**: 4 – 13 months\n- **Saplings**: 14 – 23 months\n- **Sprouts**: 24 – 35 months\n- **Wildflowers**: 3 – 4 years\n\nCamp Yalla, Weekend Play and After Hours evenings group children by age too, and Immersive Play welcomes a mixed-age group from 3 to 8. Each booking confirmation shows your child’s group.",
  },
  {
    id: "circle-onsite",
    group: "reservations",
    category: "play-pass",
    order: 300,
    status: "published",
    question: "Do I need to remain onsite?",
    answer:
      "It depends on the program, and your membership doesn’t change it:\n\n- **Yalla Flex**: yes. A parent or designated caregiver stays onsite, with coworking in our common areas included.\n- **Immersive Play Sessions**: you’re welcome to stay, and can add coworking when you book.\n- **Camp Yalla, Weekend Play and After Hours evenings**: no. You’re free to head off while your child plays.\n\nWhenever you leave, an authorized adult needs to stay reachable and able to collect your child if needed. See [parent presence](/policies#parent-presence).",
  },

  /* ── Credits and payments ── */
  {
    id: "circle-monthly-price",
    group: "credits",
    category: "play-pass",
    pages: { "play-pass": 2 },
    order: 310,
    status: "published",
    question: "How much do I pay each month?",
    answer:
      "Each membership is named after its monthly price, and each adds more to spend than you pay:\n\n- **Circle 250**: $250 a month, with $270 to spend ($240 a year in complimentary Circle credit)\n- **Circle 500**: $500 a month, with $550 to spend ($600 a year)\n- **Circle 900**: $900 a month, with $1,000 to spend ($1,200 a year)\n\nNo enrollment fees. If you join partway through a month, your first payment and balance cover just the rest of that month. [Compare memberships](/circle).",
  },
  {
    id: "circle-replenished",
    group: "credits",
    category: "play-pass",
    order: 320,
    status: "published",
    question: "When is my family wallet replenished?",
    answer:
      "On the 1st of each month (Pacific time), when your membership renews. Your new balance is added as soon as that payment goes through, and anything you haven’t used is still there.",
  },
  {
    id: "circle-complimentary-credit",
    group: "credits",
    category: "play-pass",
    order: 330,
    status: "published",
    question: "What is complimentary Circle credit?",
    answer:
      "It’s the extra Yalla adds on top of what you pay: $20 a month with Circle 250, $50 with Circle 500 and $100 with Circle 900. Each monthly payment adds two parts to your Circle balance, your family’s contribution and Yalla’s complimentary Circle credit, and you spend them together. When you book, complimentary credit is used first, then your contribution, oldest first.",
  },
  {
    id: "circle-dollar-for-dollar",
    group: "credits",
    category: "play-pass",
    order: 340,
    status: "published",
    question: "Is one dollar of credit worth one dollar?",
    answer:
      "Yes. Your Circle balance is in US dollars, and every dollar of it is worth one dollar toward an eligible booking’s published price.",
  },
  {
    id: "circle-spend-all",
    group: "credits",
    category: "play-pass",
    order: 350,
    status: "published",
    question: "Can I use my entire balance in one week?",
    answer: "Yes. There’s no weekly limit on how much of your balance you use. Book whatever you need, subject to availability.",
  },
  {
    id: "circle-more-than-balance",
    group: "credits",
    category: "play-pass",
    order: 360,
    status: "published",
    question: "What happens if I need more care than my balance covers?",
    answer:
      "Book as usual. Your balance pays for what it can, and you pay the rest by card, with your 5% member saving on eligible bookings. If your balance is getting low, we’ll send a gentle reminder. If you regularly need more, you can upgrade anytime.",
  },
  {
    id: "circle-member-saving",
    group: "credits",
    category: "play-pass",
    pages: { "play-pass": 4 },
    order: 370,
    status: "published",
    question: "How does the 5% member saving work?",
    answer:
      "On eligible bookings, once your balance has been applied, whatever is left costs 5% less. The saving is never applied to the part your balance covers, and it still applies when your balance has run out.\n\nFor example, two full Flex days at $160 each come to $320. A $270 balance covers $270, leaving $50; the 5% saving takes off $2.50, so you pay $47.50 by card.\n\nThe saving applies while your membership is active and in good standing, not while it’s paused or a payment is outstanding.",
  },
  {
    id: "circle-split-payment",
    group: "credits",
    category: "play-pass",
    order: 380,
    status: "published",
    question: "Can I pay for a reservation using both wallet credit and a card?",
    answer:
      "Yes. When you’re signed in, your balance is applied automatically to eligible items at checkout (you can untick it if you’d rather not use it), and your card pays the rest. Your confirmation shows the amount paid from your Circle balance and the amount paid by card.",
  },
  {
    id: "circle-unused-balance",
    group: "credits",
    category: "play-pass",
    order: 390,
    status: "published",
    question: "What happens if I don’t use my full balance?",
    answer:
      "It carries forward to the next month, and next month’s balance is added on top. The part you paid for never expires, with no deadline to use it. Because complimentary Circle credit is always used first when you book, it’s the first part of your balance you spend.",
  },
  {
    id: "circle-purchased-rollover",
    group: "credits",
    category: "play-pass",
    order: 400,
    status: "published",
    question: "Does purchased value roll over?",
    answer:
      "Yes. The value you paid for carries forward month to month, never expires, and stays your family’s if you cancel your membership. See [the fine print](/policies#stored-value-fine-print).",
  },
  {
    id: "circle-complimentary-expiry",
    group: "credits",
    category: "play-pass",
    order: 410,
    status: "draft",
    needs: "Yalla’s decision on whether complimentary Circle credit should ever expire. Today it doesn’t.",
    question: "Does complimentary credit expire?",
    answer:
      "Not today. Complimentary Circle credit carries forward with the rest of your balance and has no expiration date. It’s always used first when you book, so it’s normally the first part of your balance you spend.",
  },
  {
    id: "circle-top-up",
    group: "credits",
    category: "play-pass",
    order: 420,
    status: "published",
    question: "Can I add more money to my wallet?",
    answer:
      "Not separately: your Circle balance comes only from your membership. If you’d like more each month, you can upgrade anytime, right away. Or simply pay by card for anything beyond your balance, with your 5% member saving on eligible bookings.",
  },
  {
    id: "circle-other-discounts",
    group: "credits",
    category: "play-pass",
    order: 430,
    status: "published",
    question: "Can I combine membership benefits with other discounts?",
    answer:
      "Your Circle balance can always be used, whatever the price. The 5% member saving, though, doesn’t currently combine with other discounts: an item that already has one, such as the sibling discount, the After Hours family rate or a promo code, doesn’t also get the member saving. Checkout always shows exactly what applies before you pay.",
  },
  {
    id: "circle-history",
    group: "credits",
    category: "play-pass",
    order: 440,
    status: "published",
    question: "How can I view my transaction history?",
    answer:
      "Under My Circle in your [Family Portal](/portal/circle): every amount added, used for a booking, returned or adjusted, along with your membership payments. Credit returned from a cancelled booking shows on your Yalla Wallet page. Guardians with billing access can see both.",
  },
  {
    id: "circle-failed-payment",
    group: "credits",
    category: "play-pass",
    order: 450,
    status: "published",
    question: "What happens if my monthly payment fails?",
    answer:
      "We’ll let you know, and the payment is retried automatically over the next few days. Nothing new is added to your balance until a payment goes through, but the balance you already have isn’t affected and you can keep using it.\n\nTo sort it out, choose “Update payment method” under My Circle in your [Family Portal](/portal/circle). The member saving and priority booking resume once your membership is back in good standing.",
  },
  {
    id: "circle-receipts",
    group: "credits",
    category: "play-pass",
    order: 460,
    status: "published",
    question: "Will I receive an itemized receipt?",
    answer:
      "Yes. Every booking has an itemized confirmation and invoice showing what was paid from your Circle balance and what was paid by card, in your Family Portal’s Payments tab. Each monthly membership payment has its own PDF receipt under My Circle in the [Family Portal](/portal/circle).",
  },

  /* ── Eligible services ── */
  {
    id: "circle-flex-days",
    group: "services",
    category: "play-pass",
    order: 470,
    status: "published",
    question: "Can I use my membership for full-day and half-day care?",
    answer:
      "Yes. [Yalla Flex](/programs/yalla-flex) full days and half days are eligible, at the current price for your child’s age group. Extras on the same booking, such as Early Bird or coworking for a second grown-up, are part of that booking and can be paid from your balance too.",
  },
  {
    id: "circle-weekend",
    group: "services",
    category: "play-pass",
    order: 480,
    status: "published",
    question: "Can I use my membership for weekend care?",
    answer: "Yes. [Weekend Play Sessions](/programs/yalla-happenings#weekend-play) on Saturdays are eligible, at the current price per child.",
  },
  {
    id: "circle-evening",
    group: "services",
    category: "play-pass",
    order: 490,
    status: "published",
    question: "Can I use my membership for evening care?",
    answer:
      "Yes. [After Hours Evenings](/programs/yalla-happenings#after-hours) are eligible, at the current price per child, with the family rate for siblings on the same evening.",
  },
  {
    id: "circle-parents-night-out",
    group: "services",
    category: "play-pass",
    order: 500,
    status: "published",
    question: "Can I use my membership for Parents’ Night Out?",
    answer:
      "Yes. [After Hours Evenings](/programs/yalla-happenings#after-hours) are Yalla’s Parents’ Night Out: an evening of play for your children while you head out. They’re eligible for your Circle balance.",
  },
  {
    id: "circle-camps",
    group: "services",
    category: "play-pass",
    order: 510,
    status: "published",
    question: "Can I use my membership for seasonal camps?",
    answer:
      "Yes. [Camp Yalla](/programs/camp-yalla) days are eligible, including Early Bird and late-stay extras added to the same booking.",
  },
  {
    id: "circle-immersive",
    group: "services",
    category: "play-pass",
    order: 520,
    status: "published",
    question: "Can I use my membership for Immersive Play Sessions?",
    answer:
      "Yes. [Immersive Play Sessions](/programs/yalla-happenings#immersive-play) are eligible, along with the optional coworking for the grown-up who stays, when it’s added to the same booking.",
  },
  {
    id: "circle-coworking",
    group: "services",
    category: "play-pass",
    order: 530,
    status: "published",
    question: "Can I use my membership for coworking?",
    answer:
      "Coworking in our common areas is already included for one grown-up per family with every Yalla Flex session, so there’s nothing extra to pay. Coworking extras added to an eligible booking, such as a second grown-up on a Flex day or coworking at Immersive Play, can be paid from your balance.\n\nCoworking memberships, private offices, desks and other space reservations aren’t eligible. [Learn about coworking at Yalla](/coworking).",
  },
  {
    id: "circle-club-tuition",
    group: "services",
    category: "play-pass",
    order: 540,
    status: "published",
    question: "Can I use my membership for Club Yalla tuition?",
    answer:
      "No. [Club Yalla](/club-yalla) tuition is billed separately and can’t be paid with Circle balance. A Club Yalla family can still use a Circle for Flex days, camps and Happenings.",
  },
  {
    id: "circle-excluded",
    group: "services",
    category: "play-pass",
    pages: { "play-pass": 5 },
    order: 550,
    status: "published",
    question: "Are any services excluded?",
    answer:
      "Your Circle balance can be used for Yalla Flex full and half days, Camp Yalla, Weekend Play Sessions, After Hours Evenings and Immersive Play Sessions. Other Yalla Happenings are eligible only when we mark them so.\n\nIt can’t be used for:\n\n- Club Yalla tuition\n- Coworking memberships, private offices, desks and space reservations\n- Private events and celebrations\n- In-home services\n- Fees that aren’t part of a booking\n\nWhat’s eligible can change, and checkout always shows what your balance applies to before you pay.",
  },

  /* ── Managing your membership ── */
  {
    id: "circle-upgrade",
    group: "managing",
    category: "play-pass",
    order: 560,
    status: "published",
    question: "Can I upgrade?",
    answer:
      "Yes, anytime, under My Circle in your [Family Portal](/portal/circle). Your upgrade starts right away: we charge the price difference for the rest of this month now and add the matching extra balance once that payment goes through. Your new monthly price applies from the next 1st. See [upgrades, downgrades and pauses](/policies#membership-changes).",
  },
  {
    id: "circle-downgrade",
    group: "managing",
    category: "play-pass",
    order: 570,
    status: "published",
    question: "Can I downgrade?",
    answer:
      "Yes, under My Circle in your [Family Portal](/portal/circle). Your new membership starts at your next renewal on the 1st, and nothing changes before then. Your existing balance stays as it is.",
  },
  {
    id: "circle-pause",
    group: "managing",
    category: "play-pass",
    order: 580,
    status: "published",
    question: "Can I pause?",
    answer:
      "Yes. You can pause for up to 60 days in a row, starting at least 30 days after you ask. There are no renewals while you’re paused, and your membership reactivates automatically, when we charge for the rest of that month and add the matching balance.\n\nYour existing balance stays yours to use during a pause, but the member saving and priority booking don’t apply until you’re back. You can cancel online during a pause and it won’t reactivate. See [upgrades, downgrades and pauses](/policies#membership-changes).",
  },
  {
    id: "circle-cancel",
    group: "managing",
    category: "play-pass",
    pages: { "play-pass": 6 },
    order: 590,
    status: "published",
    question: "How do I cancel?",
    answer:
      "Online, anytime, under My Circle in your [Family Portal](/portal/circle) (End my Circle membership), or by email to [membership@yallaspacesd.com](mailto:membership@yallaspacesd.com). Automatic renewal stops right away and there are no further charges. Your membership stays active through the period you’ve already paid for, and we email you a confirmation. See [canceling a membership](/policies#canceling-a-membership).",
  },
  {
    id: "circle-commitment",
    group: "managing",
    category: "play-pass",
    order: 600,
    status: "published",
    question: "Is there a minimum commitment?",
    answer: "No. There’s no minimum term, no notice period and no fee to cancel. Your membership renews monthly until you cancel.",
  },
  {
    id: "circle-cancel-balance",
    group: "managing",
    category: "play-pass",
    order: 610,
    status: "draft",
    needs: "Yalla’s decision on what happens to unused complimentary Circle credit after a family cancels. Today it stays usable, like purchased value.",
    question: "What happens to my balance if I cancel?",
    answer:
      "It stays yours. The value you paid for never expires, and you can keep booking eligible care with your remaining balance after your membership ends, without another paid membership. Unused complimentary Circle credit stays in your balance too. Your Yalla Wallet isn’t affected.\n\nMembership benefits, such as the 5% member saving and priority booking, end with your membership.",
  },
  {
    id: "circle-mid-month",
    group: "managing",
    category: "play-pass",
    order: 620,
    status: "published",
    question: "What happens if I join halfway through the month?",
    answer:
      "Your first payment and your first balance both cover just the days left in that month, counting the day you join. For example, Circle 500 started on January 17 covers 15 of January’s 31 days: $241.94 that day, with $266.13 to spend. From February 1, it’s $500 a month with $550 to spend. You’ll see both amounts before you confirm.",
  },
  {
    id: "circle-rejoin",
    group: "managing",
    category: "play-pass",
    order: 630,
    status: "published",
    question: "Can I rejoin later?",
    answer:
      "Yes. Once your membership has ended, you can start a new one from the [Yalla Circle page](/circle) at the current pricing. If you change your mind before your membership ends, you can keep it instead, under My Circle in your [Family Portal](/portal/circle).",
  },
  {
    id: "circle-reservations-after-end",
    group: "managing",
    category: "play-pass",
    order: 640,
    status: "published",
    question: "What happens to existing reservations if my membership ends?",
    answer:
      "They stay booked. They’re already paid for, so nothing changes. Member benefits, like the 5% saving and priority booking, apply to new bookings only while your membership is active.",
  },

  /* ── Cancellations and changes ── */
  {
    id: "circle-cancel-reservation",
    group: "changes",
    category: "play-pass",
    order: 650,
    status: "published",
    question: "What happens if I cancel a reservation?",
    answer: `Cancel at least 24 hours before your reservation begins and what you paid comes back to your Yalla Wallet as credit that doesn’t expire. The part you paid from your Circle balance comes back as Yalla Wallet credit you can use for the same Circle-eligible care; it isn’t added back to your Circle balance. Discounts, including the member saving, aren’t turned into credit.\n\nCancellations less than 24 hours ahead and no-shows aren’t eligible for credit. Cancel in your [Family Portal](/portal), by phone at 619.775.4008 or by email at [hello@yallaspacesd.com](mailto:hello@yallaspacesd.com). Read our full ${POLICY_LINK}.`,
  },
  {
    id: "circle-reschedule",
    group: "changes",
    category: "play-pass",
    order: 660,
    status: "draft",
    needs: "Whether families can ask Yalla to move a booking to another date (staff can move bookings in Admin), how far ahead, and how a price difference is handled. There’s no self-serve reschedule today.",
    question: "Can I reschedule a booking?",
    answer: `To change a date yourself, cancel at least 24 hours ahead, so what you paid comes back as Yalla Wallet credit, and book the new date, subject to availability. Read our full ${POLICY_LINK}.`,
  },
  {
    id: "circle-sick",
    group: "changes",
    category: "play-pass",
    order: 670,
    status: "published",
    question: "What happens if my child is sick?",
    answer: `Please keep your child home and let us know as soon as you can: we’d always rather a child rest and recover. Illness and other extenuating circumstances may be exempt from the 24-hour cancellation requirement, so contact us even if it’s late. Read our full ${POLICY_LINK}.`,
  },
  {
    id: "circle-yalla-cancels",
    group: "changes",
    category: "play-pass",
    order: 680,
    status: "published",
    question: "What happens if Yalla cancels a session?",
    answer:
      "We’ll let you know promptly, and you choose:\n\n- **Yalla Wallet credit plus 5%**: the full value of your reservation as credit, plus an extra 5% as a thank-you for your flexibility.\n- **A full refund**: what you paid by card goes back to your card, and what you paid from your Circle balance comes back as Yalla Wallet credit.\n\nSee [if Yalla cancels or changes your reservation](/policies#yalla-cancels).",
  },
  {
    id: "circle-missed",
    group: "changes",
    category: "play-pass",
    order: 690,
    status: "published",
    question: "What happens if I miss a reservation?",
    answer: `A missed reservation without notice is a no-show, and no-shows aren’t eligible for credit. If something unexpected came up, such as illness, please contact us as soon as you can. Read our full ${POLICY_LINK}.`,
  },
  {
    id: "circle-returned-credit",
    group: "changes",
    category: "play-pass",
    order: 700,
    status: "published",
    question: "How are returned credits reflected in my wallet?",
    answer:
      "Credit from a cancelled booking goes to your Yalla Wallet, not back into your Circle balance, and we email you when it’s added. You’ll see it on your Wallet page in the [Family Portal](/portal), and the return also shows in your Circle activity under My Circle. When you next book, you can apply it at checkout.",
  },
];
