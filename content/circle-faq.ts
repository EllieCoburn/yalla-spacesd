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
  { key: "services", label: "What you can book" },
  { key: "managing", label: "Managing your membership" },
  { key: "changes", label: "Cancellations and changes" },
] as const;

export type CircleFaqGroup = (typeof CIRCLE_FAQ_GROUPS)[number]["key"];

const POLICY_LINK = "[cancellation and refund policy](/faq?q=cancellation-refund-policy)";

export const CIRCLE_FAQS: (Faq & { group: CircleFaqGroup })[] = [
  /* ── Getting started ── */
  {
    id: "circle-what-is",
    pages: { "play-pass": 1 },
    group: "getting-started",
    category: "play-pass",
    order: 10,
    status: "published",
    question: "What is Yalla Circle?",
    answer:
      "Yalla Circle is a flexible monthly membership for your whole household. Each month, your payment becomes a Circle balance your family spends on anything you book at Yalla, such as Yalla Flex days, Camp Yalla, Weekend Play, After Hours evenings and Immersive Play, with a little extra from Yalla on top.\n\nMembers also save 5% on everything beyond their balance and get priority booking for Yalla Flex. There are no fixed days: you book what fits your family’s week, subject to availability. [Explore Yalla Circle](/circle).",
  },
  {
    id: "circle-how-it-works",
    group: "getting-started",
    category: "play-pass",
    order: 20,
    status: "published",
    question: "How does membership work?",
    answer:
      "- **Choose a membership.** Each one is named after its monthly price.\n- **Your balance arrives.** With each monthly payment, your monthly Yalla credit (your membership plus Yalla’s complimentary credit) is added to your Circle balance.\n- **Book as usual.** When you’re signed in, your balance is applied automatically at checkout, for any of your children. Anything beyond it is paid by card, 5% less.\n\nMemberships are billed on the 1st of each month and renew automatically until you cancel. There’s no minimum term, and you can cancel online at any time with 14 days’ notice.",
  },
  {
    id: "circle-designed-for",
    group: "getting-started",
    category: "play-pass",
    order: 30,
    status: "published",
    question: "Who is Yalla Circle designed for?",
    answer:
      "Families who come to Yalla often but not on a fixed schedule: a few Flex days here and there, camp when school is out, Saturday play, an evening out. If you already spend about the same each month at Yalla, a Circle gives you more to spend for the same money, a saving on anything beyond it, and priority Yalla Flex booking.\n\nIf you’d rather have the same weekday spot every week, [Club Yalla](/club-yalla) is built for that.",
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
      "Yes. When you [join](/circle/join), tell us about yourself and your children, and your Family Portal opens as soon as your first payment goes through. Before your child’s first session, complete their onboarding packet in the [Family Portal](/portal). Every child onsite needs one.",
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
      "[Club Yalla](/club-yalla) is consistent weekday childcare and coworking: you apply, choose the same days each week, and pay monthly tuition that holds your child’s spot in their cohort on those days.\n\nYalla Circle has no application and no fixed days. It’s a household balance you spend on the care you choose, when you need it, with every reservation subject to availability. A Club Yalla family can also have a Circle for the days and experiences beyond their weekly rhythm.",
  },
  {
    id: "circle-vs-flex",
    group: "getting-started",
    category: "play-pass",
    order: 90,
    status: "published",
    question: "How is Yalla Circle different from Yalla Flex?",
    answer:
      "[Yalla Flex](/programs/yalla-flex) is childcare: individual weekday reservations, full or half days, that anyone can book and pay for as they go.\n\nYalla Circle is a membership, not a program. It’s a way to pay for Flex days and anything else you book with us from a monthly balance, with Yalla’s complimentary Circle credit on top, a 5% saving on anything beyond your balance, and priority booking.",
  },
  {
    id: "circle-guarantee",
    group: "getting-started",
    category: "play-pass",
    order: 100,
    status: "published",
    question: "Am I guaranteed a Yalla Flex spot on a particular day?",
    answer:
      "Not on a particular day, since every Flex reservation depends on availability. What membership gives you is a real head start for Yalla Flex: first access when each week opens, and Flex spaces set aside for Circle families. Book on Friday evening for the widest choice, and if a day you want is full, join the waitlist from the calendar.",
  },

  /* ── Family and siblings ── */
  {
    id: "circle-per-household",
    pages: { "play-pass": 5 },
    group: "family",
    category: "play-pass",
    order: 110,
    status: "published",
    question: "Is membership purchased per child or per household?",
    answer: "Per household. Each family has one Circle membership, and its balance is shared by every child registered to your family, so siblings don’t need memberships of their own. Your balance pays for whichever child you book, at that child’s usual price, and you can book more than one child on the same day, subject to availability. Anything beyond your balance is 5% less for every child.",
  },
  {
    id: "circle-all-children",
    group: "family",
    category: "play-pass",
    order: 120,
    status: "published",
    question: "Can all of my children use the same membership?",
    answer:
      "Yes. Your Circle balance works for any child registered to your family, for any program that fits their age. Each booking is charged at its published price per child, and your balance pays for it.",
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
      "Yes, subject to availability. Choose each child who’s coming when you check out, and we’ll only offer the sessions that fit each child’s age. Your balance covers each child’s booking, and anything beyond it is paid by card.",
  },
  {
    id: "circle-sibling-discount",
    group: "family",
    category: "play-pass",
    order: 150,
    status: "draft",
    needs: "Yalla’s decision on whether the sibling discount also applies for families with Circle balance (the setting is off by default and flagged as needing a decision).",
    question: "Do siblings receive an additional discount?",
    answer:
      "Members pay the published price for each child, and instead of the sibling discount, they save 5% on anything beyond their Circle balance. The After Hours family rate, which caps the price for siblings on the same evening, always applies.",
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
    pages: { "play-pass": 6 },
    group: "reservations",
    category: "play-pass",
    order: 190,
    status: "published",
    question: "When can I book?",
    answer:
      "Camp Yalla, Yalla Happenings and our other programs are open to book anytime, up to each program’s usual cut-off. Yalla Flex opens one week at a time: each week, Monday to Sunday, opens every Friday at 6pm Pacific. Circle families have the first 24 hours to themselves, then Flex booking opens to everyone. We’ll email you the moment your priority window opens. [See what’s open now](/book).",
  },
  {
    id: "circle-priority-booking",
    pages: { "play-pass": 7 },
    group: "reservations",
    category: "play-pass",
    order: 200,
    status: "published",
    question: "How does priority Flex booking work?",
    answer:
      "Every Friday at 6pm Pacific, next week of Yalla Flex opens to Circle families first, and we’ll email you the moment it does. For the next 24 hours, only Circle families can book Flex, so you have the widest choice of days and age groups. After that, anything still open is available to everyone.\n\nPriority Flex booking is part of every active membership.",
  },
  {
    id: "circle-why-flex-priority",
    pages: { "play-pass": 8 },
    group: "reservations",
    category: "play-pass",
    order: 205,
    status: "published",
    question: "Why is priority booking only for Yalla Flex?",
    answer:
      "At this time, Yalla Flex is our most popular program, which is why Circle families get priority booking for it. Our other programs don’t require priority booking, so you can book them whenever you like. If demand changes in the future, we’ll offer a priority booking window for those programs too.",
  },
  {
    id: "circle-designated-spots",
    group: "reservations",
    category: "play-pass",
    order: 210,
    status: "published",
    question: "Are Yalla Flex spaces reserved for Circle members?",
    answer:
      "Yes. Every week, we set aside Yalla Flex spaces for Circle families in each of our age groups, so there’s room for you even without a standing schedule.\n\nIf a set-aside space hasn’t been booked by a Circle family 48 hours before the session, we open it to everyone, so no child misses out on a free spot.",
  },
  {
    id: "circle-same-day",
    group: "reservations",
    category: "play-pass",
    order: 240,
    status: "published",
    question: "Can I book childcare at the last minute?",
    answer:
      "Often, yes, if there’s a space. You can book right up to each program’s cut-off. Yalla Flex closes at 8:00am on the day so our team can get ready for your child. [See what’s open now](/book).",
  },
  {
    id: "circle-different-days",
    group: "reservations",
    category: "play-pass",
    order: 250,
    status: "published",
    question: "Do I need to attend on the same days every week?",
    answer:
      "No. That’s the point of Yalla Circle. Book whichever days suit your family each week, and change them the next. Your child still comes back to the same spaces, educators and community.",
  },
  {
    id: "circle-multiple-days",
    group: "reservations",
    category: "play-pass",
    order: 260,
    status: "published",
    question: "Can I reserve multiple days in one week?",
    answer:
      "Yes, as many as you like, subject to availability. Your balance pays for as much as it covers, and the rest is paid by card at 5% less.",
  },
  {
    id: "circle-day-unavailable",
    group: "reservations",
    category: "play-pass",
    order: 270,
    status: "published",
    question: "What if my preferred day is unavailable?",
    answer:
      "Join the waitlist from the booking calendar, and we’ll let you know if a spot opens. You can also book another day, or another program that day: your balance works the same way for each.",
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
    pages: { "play-pass": 2 },
    group: "getting-started",
    category: "play-pass",
    order: 15,
    status: "published",
    question: "Do I need to stay onsite while my child is at Yalla?",
    answer:
      "It depends on the program you choose. During Yalla Flex, parents remain onsite and enjoy our coworking spaces while their children are cared for nearby.\n\nOur designated drop-off sessions, including Immersive Play, weekend offerings, and Parents’ Night Out, give you the freedom to head out and spend that time however you’d like.\n\nYour Circle membership allows you to enjoy both types of programming."
  },

  /* ── Credits and payments ── */
  {
    id: "circle-monthly-price",
    pages: { "play-pass": 3 },
    group: "credits",
    category: "play-pass",
    order: 310,
    status: "published",
    question: "How much do I pay each month?",
    answer:
      "Each membership is named after its monthly price, and each includes more monthly Yalla credit than you pay:\n\n- **Circle 250**: $250 a month, with $270 in monthly Yalla credit ($240 a year in complimentary Circle credit)\n- **Circle 500**: $500 a month, with $550 in monthly Yalla credit ($600 a year)\n- **Circle 900**: $900 a month, with $1,000 in monthly Yalla credit ($1,200 a year)\n\nNo enrollment fees. If you join partway through a month, your first payment and balance cover just the rest of that month. [Compare memberships](/circle).",
  },
  {
    id: "circle-replenished",
    group: "credits",
    category: "play-pass",
    order: 320,
    status: "published",
    question: "When is my family wallet replenished?",
    answer:
      "On the 1st of each month (Pacific time), when your membership renews. Your new monthly Yalla credit is added when that payment is confirmed, and anything you haven’t used is still there.",
  },
  {
    id: "circle-complimentary-credit",
    group: "credits",
    category: "play-pass",
    order: 330,
    status: "published",
    question: "What is complimentary Circle credit?",
    answer:
      "It’s the extra Yalla adds on top of what you pay: $20 a month with Circle 250, $50 with Circle 500 and $100 with Circle 900. Each monthly payment adds two parts to your Circle balance, the credit from your monthly membership and Yalla’s complimentary credit, and you spend them together. When you book, complimentary credit is used first, then your membership credit, oldest first.\n\nComplimentary credit is available through the last day of the month it’s added. Any complimentary credit you haven’t used by then expires at the end of the month.",
  },
  {
    id: "circle-dollar-for-dollar",
    group: "credits",
    category: "play-pass",
    order: 340,
    status: "published",
    question: "Is one dollar of credit worth one dollar?",
    answer:
      "Yes. Your Circle balance is in US dollars, and every dollar of it is worth one dollar toward a booking’s published price.",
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
      "Book as usual. Your balance pays for what it can, and you pay the rest by card, with your 5% member saving. If your balance is getting low, we’ll send a gentle reminder. If you regularly need more, you can upgrade anytime.",
  },
  {
    id: "circle-member-saving",
    pages: { "play-pass": 12 },
    group: "credits",
    category: "play-pass",
    order: 370,
    status: "published",
    question: "How does the 5% member saving work?",
    answer:
      "Once your balance has been applied, whatever is left costs 5% less. The saving is never applied to the part your balance covers, and it still applies when your balance has run out.\n\nFor example, two full Flex days at $160 each come to $320. A $270 balance covers $270, leaving $50. The 5% saving takes off $2.50, so you pay $47.50 by card.\n\nThe saving applies while your membership is active and in good standing, not while it’s paused or a payment is outstanding.",
  },
  {
    id: "circle-split-payment",
    group: "credits",
    category: "play-pass",
    order: 380,
    status: "published",
    question: "Can I pay for a reservation using both wallet credit and a card?",
    answer:
      "Yes. When you’re signed in, your balance is applied automatically at checkout (you can untick it if you’d rather not use it), and your card pays the rest. Your confirmation shows the amount paid from your Circle balance and the amount paid by card.",
  },
  {
    id: "circle-unused-balance",
    pages: { "play-pass": 11 },
    group: "credits",
    category: "play-pass",
    order: 390,
    status: "published",
    question: "What happens to unused membership credit?",
    answer:
      "Credit from your membership payments carries forward to the next month, never expires and stays yours if you cancel. Yalla’s complimentary credit is used first when you book and is available through the end of the month it’s added. Any complimentary credit you haven’t used by then expires, and next month’s credit is added on the 1st.",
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
    status: "published",
    question: "Does complimentary credit expire?",
    answer:
      "Yes. Yalla’s complimentary credit is available through the last day of the month it’s added, and anything unused expires at the end of that month. It’s always used first when you book, so it’s the first part of your balance you spend. Credit from your membership payments never expires.\n\nIf you joined Yalla Circle before December 4, 2026, your complimentary credit doesn’t expire, as set out in the terms you agreed to.",
  },
  {
    id: "circle-top-up",
    group: "credits",
    category: "play-pass",
    order: 420,
    status: "published",
    question: "Can I add more money to my wallet?",
    answer:
      "Not separately: your Circle balance comes only from your membership. If you’d like more each month, you can upgrade anytime, right away. Or simply pay by card for anything beyond your balance, with your 5% member saving.",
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
      "We’ll let you know, and the payment is retried automatically over the next few days. Nothing new is added to your balance until a payment goes through, but the balance you already have isn’t affected and you can keep using it.\n\nTo sort it out, choose “Update payment method” under My Circle in your [Family Portal](/portal/circle). The member saving and priority Flex booking resume once your membership is back in good standing.",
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

  /* ── What you can book ── */
  {
    id: "circle-flex-days",
    group: "services",
    category: "play-pass",
    order: 470,
    status: "published",
    question: "Can I use my membership for full-day and half-day care?",
    answer:
      "Yes. [Yalla Flex](/programs/yalla-flex) full days and half days, at the current price for your child’s age group. Extras on the same booking, such as Early Bird or coworking for a second grown-up, are part of that booking and can be paid from your balance too.",
  },
  {
    id: "circle-weekend",
    group: "services",
    category: "play-pass",
    order: 480,
    status: "published",
    question: "Can I use my membership for weekend care?",
    answer: "Yes. [Weekend Play Sessions](/programs/yalla-happenings#weekend-play) on Saturdays, at the current price per child.",
  },
  {
    id: "circle-evening",
    group: "services",
    category: "play-pass",
    order: 490,
    status: "published",
    question: "Can I use my membership for evening care?",
    answer:
      "Yes. [After Hours Evenings](/programs/yalla-happenings#after-hours), at the current price per child, with the family rate for siblings on the same evening.",
  },
  {
    id: "circle-parents-night-out",
    group: "services",
    category: "play-pass",
    order: 500,
    status: "published",
    question: "Can I use my membership for Parents’ Night Out?",
    answer:
      "Yes. [After Hours Evenings](/programs/yalla-happenings#after-hours) are Yalla’s Parents’ Night Out: an evening of play for your children while you head out. Your Circle balance pays for them like anything else.",
  },
  {
    id: "circle-camps",
    group: "services",
    category: "play-pass",
    order: 510,
    status: "published",
    question: "Can I use my membership for seasonal camps?",
    answer:
      "Yes. [Camp Yalla](/programs/camp-yalla) days, including Early Bird and late-stay extras.",
  },
  {
    id: "circle-immersive",
    group: "services",
    category: "play-pass",
    order: 520,
    status: "published",
    question: "Can I use my membership for Immersive Play Sessions?",
    answer:
      "Yes. [Immersive Play Sessions](/programs/yalla-happenings#immersive-play), along with the optional coworking for the grown-up who stays.",
  },
  {
    id: "circle-coworking",
    group: "services",
    category: "play-pass",
    order: 530,
    status: "published",
    question: "Can I use my membership for coworking?",
    answer:
      "Yes. Coworking in our common areas is already included for one grown-up per family with every Yalla Flex session, and coworking extras (a second grown-up, or coworking during Immersive Play) can be paid from your balance. Desks, offices and other spaces you reserve online can be paid from your balance too, with your 5% member saving on anything beyond it. [Learn about coworking at Yalla](/coworking).",
  },
  {
    id: "circle-what-for",
    pages: { "play-pass": 4 },
    group: "services",
    category: "play-pass",
    order: 550,
    status: "published",
    question: "What can I use my Circle balance for?",
    answer:
      "Anything you book on our website: [Yalla Flex](/programs/yalla-flex) full and half days, [Camp Yalla](/programs/camp-yalla), [Yalla Happenings](/programs/yalla-happenings) (Weekend Play, Immersive Play, After Hours evenings and more), extras like Early Bird, and spaces you reserve. Use it for any of your children, on whichever days suit you, and everything beyond your balance is 5% less.",
  },
  {
    id: "circle-across-programs",
    group: "services",
    category: "play-pass",
    order: 555,
    status: "published",
    question: "Can I use my membership across different Yalla programs?",
    answer:
      "Yes. One balance works across everything you book with us, from weekday Flex days to camps, weekend play and evenings out, for any of your children. Mix them however your week needs.",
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
      "Yes, anytime, under My Circle in your [Family Portal](/portal/circle). Your upgrade starts right away: we charge the price difference for the rest of this month now and add the matching extra Yalla credit when that payment is confirmed. Your new monthly price applies from the next 1st. See [upgrades, downgrades and pauses](/policies#membership-changes).",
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
      "Yes. You can pause for up to 60 days in a row, starting at least 30 days after you ask. There are no renewals while you’re paused, and your membership reactivates automatically, when we charge for the rest of that month and add the matching balance.\n\nYour existing balance stays yours to use during a pause, but the member saving and priority Flex booking don’t apply until you’re back. You can cancel online during a pause and it won’t reactivate. See [upgrades, downgrades and pauses](/policies#membership-changes).",
  },
  {
    id: "circle-cancel",
    pages: { "play-pass": 13 },
    group: "managing",
    category: "play-pass",
    order: 590,
    status: "published",
    question: "How do I cancel?",
    answer:
      "Online, anytime, under My Circle in your [Family Portal](/portal/circle) (End my Circle membership), or by email to [membership@yallaspacesd.com](mailto:membership@yallaspacesd.com). Cancellation requires 14 days’ notice, starting the day we receive your request. Your membership stays active through the end of your notice or the period you’ve already paid for, whichever is later. If you cancel at least 14 days before the 1st, there are no further charges. If you cancel with fewer than 14 days to go, the next charge on the 1st covers only the days left in your notice, and matching balance is added. We email you a confirmation either way. See [canceling a membership](/policies#canceling-a-membership).",
  },
  {
    id: "circle-commitment",
    pages: { "play-pass": 9 },
    group: "managing",
    category: "play-pass",
    order: 600,
    status: "published",
    question: "Is there a minimum commitment?",
    answer: "There’s no minimum term and no fee to cancel. Your membership renews monthly until you cancel, and cancelling takes 14 days’ notice. Cancel at least 14 days before the 1st and you won’t be charged again.",
  },
  {
    id: "circle-cancel-balance",
    group: "managing",
    category: "play-pass",
    order: 610,
    status: "published",
    question: "What happens to my balance if I cancel?",
    answer:
      "Credit from your membership payments stays yours. It never expires, and you can keep booking with it after your membership ends, without another paid membership. Complimentary credit is available through the end of the month it was added, as usual. Your Yalla Wallet isn’t affected.\n\nMembership benefits, such as the 5% member saving and priority Flex booking, end with your membership.",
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
      "They stay booked. They’re already paid for, so nothing changes. Member benefits, like the 5% saving and priority Flex booking, apply to new bookings only while your membership is active.",
  },

  /* ── Cancellations and changes ── */
  {
    id: "circle-cancel-reservation",
    pages: { "play-pass": 10 },
    group: "changes",
    category: "play-pass",
    order: 650,
    status: "published",
    question: "How do cancellations work?",
    answer: `Cancel at least 24 hours before your reservation begins and what you paid comes back to your Yalla Wallet as credit that doesn’t expire. The part you paid from your Circle balance comes back as Yalla Wallet credit you can use for anything you book with us. It isn’t added back to your Circle balance. Discounts, including the member saving, aren’t turned into credit.\n\nCancellations less than 24 hours ahead and no-shows don’t receive credit. Cancel in your [Family Portal](/portal), by phone at 619.775.4008 or by email at [hello@yallaspacesd.com](mailto:hello@yallaspacesd.com). Read our full ${POLICY_LINK}.`,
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
    answer: `A missed reservation without notice is a no-show, and no-shows don’t receive credit. If something unexpected came up, such as illness, please contact us as soon as you can. Read our full ${POLICY_LINK}.`,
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
