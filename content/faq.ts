/**
 * Yalla's FAQs: one entry per question, shown on the FAQ page and on any page it's tagged for.
 *
 * This file holds the starting content. Staff can edit any entry, add new ones, reorder, retag or
 * hide them in Admin → FAQs; a saved edit replaces the entry here with the same id, everywhere.
 *
 * Answers use a little formatting: a blank line starts a new paragraph, lines starting "- " make a
 * list, [words](/link) makes a link and **words** are bold. An entry with `policy` shows that
 * approved policy's wording (content/policies.ts) instead of its own answer, so a policy is only
 * ever written once.
 *
 * Drafts never appear on the site. Answers Yalla hasn't confirmed stay drafts, with `needs`
 * saying what's missing, until Yalla provides the information.
 */

export const FAQ_CATEGORIES = [
  { key: "getting-started", label: "Getting Started", description: "Exploring Yalla, accounts, tours, and reservations." },
  { key: "club-yalla", label: "Club Yalla", description: "Weekday childcare and coworking memberships." },
  { key: "play-pass", label: "Play Pass", description: "Membership benefits, session access, and reservations." },
  { key: "bookings", label: "Bookings & Happenings", description: "Flex care, camps, weekend sessions, and special events." },
  { key: "billing", label: "Billing & Policies", description: "Payments, credits, cancellations, and membership policies." },
] as const;

export type FaqCategory = (typeof FAQ_CATEGORIES)[number]["key"];

/** Pages that show a short set of FAQs ("A few good questions."). */
export const FAQ_PAGES = [
  { key: "club-yalla", label: "Club Yalla page", category: "club-yalla" },
  { key: "play-pass", label: "Play Pass page", category: "play-pass" },
  { key: "flex", label: "Yalla Flex page", category: "bookings" },
  { key: "camp", label: "Camp Yalla page", category: "bookings" },
  { key: "happenings", label: "Yalla Happenings page", category: "bookings" },
  { key: "immersive", label: "Immersive Play (on the Happenings page)", category: "bookings" },
] as const;

export type FaqPage = (typeof FAQ_PAGES)[number]["key"];

export type FaqStatus = "published" | "draft" | "archived";

export type Faq = {
  id: string;
  question: string;
  answer: string;
  /** Approved policy shown as the answer (content/policies.ts). */
  policy?: string;
  category: FaqCategory;
  /** Other FAQ-page categories the same entry also appears in. */
  alsoIn?: FaqCategory[];
  /** Pages it appears on, with its position there. */
  pages?: Partial<Record<FaqPage, number>>;
  /** Position within its category. */
  order: number;
  status: FaqStatus;
  /** For drafts: what Yalla needs to confirm before it can be published. */
  needs?: string;
};

const POLICY_LINK = "[cancellation and refund policy](/faq?q=cancellation-refund-policy)";

export const DEFAULT_FAQS: Faq[] = [
  /* ── Getting Started ── */
  {
    id: "what-is-yalla",
    category: "getting-started",
    order: 10,
    status: "published",
    question: "What is Yalla?",
    answer:
      "Yalla is a place in San Diego’s Bankers Hill where the needs of children and parents shape the same space. Children have room to move, experiment, revisit a discovery, and build relationships with familiar caregivers. Parents have somewhere comfortable to work, and other adults with whom to share the ordinary texture of a day.\n\nFamilies join in the way that suits them: weekly childcare and coworking with [Club Yalla](/club-yalla), [Flex days](/programs/yalla-flex) when they need them, [Camp Yalla](/programs/camp-yalla), and [Happenings](/programs/yalla-happenings) like immersive play, weekend play and evenings out.",
  },
  {
    id: "membership-needed",
    category: "getting-started",
    alsoIn: ["bookings"],
    pages: { happenings: 4 },
    order: 20,
    status: "published",
    question: "Do I need a membership to book?",
    answer:
      "No. Yalla Flex, Camp Yalla and Yalla Happenings (including Immersive Play, Weekend Play and After Hours evenings) are booked online, one session at a time, and anyone can pay as they go.\n\nClub Yalla is our recurring weekday membership and begins with an [application](/apply). A [Play Pass](/play-passes) is optional: it’s a monthly membership that gives you more to spend on the same experiences.",
  },
  {
    id: "explore-programs",
    category: "getting-started",
    order: 30,
    status: "published",
    question: "How do I explore available programs and experiences?",
    answer:
      "Start with [Programs](/programs) for an overview of each way to join Yalla. When you’re ready to see dates, [Explore Yalla](/book) shows live availability for Yalla Flex, Camp Yalla and Yalla Happenings, which you can filter by offering, your child’s age and date. The [Happenings calendar](/programs/yalla-happenings) shows every upcoming Happening in one place.",
  },
  {
    id: "how-to-book",
    category: "getting-started",
    pages: { happenings: 3 },
    order: 40,
    status: "published",
    question: "How do I book a Yalla experience?",
    answer:
      "Head to [Explore Yalla](/book), filter by offering, your child’s age and date, then choose your sessions and reserve. New to Yalla? Check out as a guest. Your Family Portal opens as soon as you pay, with your booking front and center. Already a Yalla family? Sign in to check out with your saved details.",
  },
  {
    id: "schedule-tour",
    category: "getting-started",
    order: 50,
    status: "published",
    question: "How do I schedule a tour?",
    answer:
      "Request a time on our [Book a tour](/book-a-tour) page. Visits are by appointment. To protect the privacy of enrolled children, we typically schedule tours at 4:30pm, at the end of our program day, so you can see the rhythm of the space, meet our educators and connect with families as they wrap up their day. Your tour guide will meet you in the front lobby at the time of your tour.\n\nFor Club Yalla, families begin with an [application](/apply). Applications are accepted year-round, first come, first served, depending on cohort availability, and we’ll reach out to invite you to tour and ask us anything.",
  },
  {
    id: "what-is-portal",
    category: "getting-started",
    order: 60,
    status: "published",
    question: "What is the Family Portal?",
    answer:
      "Your family’s home at Yalla online. Explore and book Yalla experiences, manage your family’s details, and access your reservations, memberships, forms, and payments in one convenient place.",
  },
  {
    id: "access-portal",
    category: "getting-started",
    order: 70,
    status: "published",
    question: "How do I access my Family Portal?",
    answer:
      "Your Family Portal opens when you book care on our website (such as a Yalla Flex day or a Happening) or buy a Play Pass: as soon as your payment goes through you can open it from your confirmation page, and we’ll email you a link to confirm your email and choose a password. If our team books care for you, we’ll email you a link to set up your account. Families exploring Yalla for later receive an invitation from our team when the time is right.\n\nAfter that, [sign in](/portal) with your email and password whenever you like; you’ll stay signed in on that browser.\n\nForgot your password? Choose “Forgot your password” on the sign-in page and we’ll email you a link to set a new one.",
  },
  {
    id: "hours",
    category: "getting-started",
    order: 80,
    status: "published",
    question: "What are your hours?",
    answer:
      "Hours vary by program. Our weekday cohorts (Club Yalla and Yalla Flex) run year-round: full days 8:30am to 4:30pm, half days 8:30am to 12:00pm, with Early Bird care from 8:00am. Camps and Happenings have their own times, listed in the booking calendar.",
  },
  {
    id: "coworking-included",
    category: "getting-started",
    alsoIn: ["bookings"],
    order: 82,
    status: "published",
    question: "Is coworking included?",
    answer:
      "Yes. Our coworking common areas are included in the cost of your child’s Yalla Flex session or Club Yalla membership. Coworking is for families with a child in Yalla care that day, and one grown-up per family may cowork at no extra cost. For Yalla Happenings, coworking is optional and offered as an add-on at some sessions. [Learn about coworking at Yalla](/coworking).",
  },
  {
    id: "coworking-hours-extra-adults",
    category: "getting-started",
    order: 84,
    status: "published",
    question: "When is coworking open, and can more than one parent come?",
    answer:
      "Coworking is open Monday to Friday, 8:30am to 4:30pm, and on Saturdays and Sundays during weekend sessions. If a second grown-up would like to be onsite too, you can add them when you book: it’s $25 a day for access to our coworking common areas.",
  },
  {
    id: "coworking-private",
    category: "getting-started",
    order: 86,
    status: "published",
    question: "Can I reserve a private office, desk or the phone booth?",
    answer:
      "Yes. Coworking in any of our common areas is included with Yalla Flex and Club Yalla, and you can also rent a private office or a private desk, or book complimentary time in our phone booth, in your Family Portal, subject to availability. [See prices and reserve](/coworking).",
  },
  {
    id: "paperwork",
    category: "getting-started",
    order: 90,
    status: "published",
    question: "What paperwork is needed before my child’s first day?",
    answer: "Your child’s onboarding packet, with all required forms, must be completed and submitted through the [Family Portal](/portal) before their first day. The portal shows what’s still outstanding for each child.\n\nEvery child onsite must have a completed onboarding packet in order to participate in any Yalla programming.",
  },

  /* ── Club Yalla ── */
  {
    id: "what-is-club-yalla",
    category: "club-yalla",
    order: 10,
    status: "published",
    question: "What is Club Yalla?",
    answer:
      "Club Yalla is our year-round weekday membership for parents who work remotely, offering dedicated coworking with high-quality childcare onsite. Settle into your work alongside other parents while your child spends their days playing, creating, and exploring in a small cohort with familiar, attentive caregivers.",
  },
  {
    id: "club-included",
    category: "club-yalla",
    pages: { "club-yalla": 1 },
    order: 20,
    status: "published",
    question: "What does a Club Yalla membership include?",
    answer:
      "- Onsite childcare rooted in the Reggio Emilia and RIE approaches\n- Credentialed early childhood educators\n- Communal coworking, high-speed internet, coffee, tea and light snacks\n- Coworking kitchen and unlimited color printing",
  },
  {
    id: "club-ages",
    category: "club-yalla",
    order: 30,
    status: "published",
    question: "What ages does Club Yalla serve?",
    answer: "Club Yalla serves children from 4 months to 5 years, in small cohorts of children close in age. [See cohorts and membership rates](/membership).",
  },
  {
    id: "club-ratios",
    category: "club-yalla",
    order: 35,
    status: "published",
    question: "What are your caregiver-to-child ratios?",
    answer:
      "Our weekday cohorts are deliberately small. Seedlings and Saplings have a maximum ratio of 1:4 and at most 8 children; Sprouts 1:6 with at most 12; and Wildflowers 1:8 with at most 12.",
  },
  {
    id: "club-schedule",
    category: "club-yalla",
    pages: { "club-yalla": 2 },
    order: 40,
    status: "published",
    question: "How does weekday scheduling work?",
    answer:
      "Members choose consistent days each week, one to five days, so your child settles into a familiar rhythm with the same caregivers and peers. Full days run 8:30am to 4:30pm and half days 8:30am to 12:00pm, with Early Bird care from 8:00am.",
  },
  {
    id: "club-change-days",
    category: "club-yalla",
    order: 50,
    status: "draft",
    needs: "How families request a change to their days, how much notice is needed, and whether it depends on cohort availability.",
    question: "Can I change my child’s scheduled days?",
    answer: "",
  },
  {
    id: "club-onsite",
    category: "club-yalla",
    pages: { "club-yalla": 3 },
    order: 60,
    status: "published",
    question: "Do parents need to remain onsite?",
    answer:
      "Yes. Club Yalla is childcare and coworking together: parents and caregivers work onsite in our coworking space while children are in care. You get uninterrupted time for your own work, and you’re close by all day. That closeness is what Club Yalla is built around.",
  },
  {
    id: "club-tuition",
    category: "club-yalla",
    pages: { "club-yalla": 4 },
    order: 70,
    status: "published",
    question: "How does tuition and billing work?",
    answer:
      "Club Yalla tuition is a monthly rate that depends on your child’s cohort and how many days a week you choose, starting from $275 a month. [See all membership rates](/membership), including additional fees and coworking options.",
  },
  {
    id: "club-absence",
    category: "club-yalla",
    pages: { "club-yalla": 7 },
    order: 80,
    status: "published",
    question: "What happens if my child is absent?",
    answer:
      "Club Yalla tuition reserves your child’s spot in their cohort on your chosen days, so absences and missed days, including sick days, aren’t credited or refunded. If your child will be absent, please message your child’s care team so they know.",
  },
  {
    id: "club-cancel",
    category: "club-yalla",
    pages: { "club-yalla": 6 },
    order: 90,
    status: "published",
    question: "How do I cancel my Club Yalla membership?",
    answer: "Club Yalla memberships require 30 days’ written notice to cancel, submitted by email to [membership@yallaspacesd.com](mailto:membership@yallaspacesd.com). Your membership stays active throughout the notice period, and we’ll confirm your end date and any remaining charges in writing. Club Yalla memberships can’t be paused, and once a membership ends, the spot is offered to the next family on our waitlist. See [canceling a membership](/policies#canceling-a-membership), including how the final payment works.",
  },
  {
    id: "meals",
    category: "club-yalla",
    order: 100,
    status: "draft",
    needs: "Which meals and snacks Yalla provides and what families send.",
    question: "Are meals and snacks provided?",
    answer: "",
  },
  {
    id: "rest-time",
    category: "club-yalla",
    order: 110,
    status: "draft",
    needs: "How rest time works for each age group.",
    question: "How does rest time work?",
    answer: "",
  },

  /* ── Play Pass ── */
  {
    id: "what-is-play-pass",
    category: "play-pass",
    order: 10,
    status: "published",
    question: "What is a Play Pass membership?",
    answer:
      "A Play Pass is a monthly membership. Each successful monthly payment adds your tier’s purchased value to your Play Pass balance, which you can use toward Camp Yalla and Yalla Happenings (including Immersive Play), share between your children, and book whatever fits your family’s schedule. Your Play Pass balance is separate from your [Yalla Wallet](/policies#yalla-wallet), which every family has.",
  },
  {
    id: "play-pass-options",
    category: "play-pass",
    pages: { "play-pass": 1 },
    order: 20,
    status: "published",
    question: "What are the different Play Pass membership options?",
    answer:
      "There are three, each adding more to spend than you pay:\n\n- **Play**: $120 a month, with $135 to spend\n- **Gather**: $180 a month, with $200 to spend\n- **Belong**: $240 a month, with $270 to spend\n\n[Compare Play Passes](/play-passes).",
  },
  {
    id: "play-pass-how",
    category: "play-pass",
    pages: { "play-pass": 2 },
    order: 30,
    status: "published",
    question: "How does Play Pass membership work?",
    answer:
      "Play Passes are billed monthly on the 1st, and your new balance is added as soon as that payment goes through.\n\nIf you join partway through a month, your first payment and your first balance both cover just the days left in that month. For example, a Gather Play Pass started on November 16 is $90 that day with $100 to spend, then $180 with $200 to spend from December 1. You’ll see both amounts before you confirm.",
  },
  {
    id: "play-pass-reserve",
    category: "play-pass",
    pages: { "play-pass": 3 },
    order: 40,
    status: "published",
    question: "How do I reserve sessions using my membership?",
    answer:
      "Book the way you always do. When you’re signed in, your balance is applied automatically at checkout. It works for eligible Yalla Happenings, which are marked as accepting Play Pass when you book. Some special programs, such as camps and select workshops, have their own pricing and aren’t included.\n\nEvery experience keeps its published price, per child. Your balance is simply how you pay, and it’s shared by your whole family, so it works for any of your children.",
  },
  {
    id: "play-pass-beyond",
    category: "play-pass",
    order: 50,
    status: "published",
    question: "Can I book additional sessions beyond my membership benefits?",
    answer: "Yes. If your balance covers everything, there’s nothing more to pay; if it covers part, you pay the rest by card. Everyone books from the same calendar.",
  },
  {
    id: "play-pass-rollover",
    category: "play-pass",
    pages: { "play-pass": 4 },
    order: 60,
    status: "published",
    question: "Does unused Play Pass balance roll over?",
    answer: "Yes. Purchased Play Pass value never expires: unused balance carries forward month to month with no deadline, and it stays yours if you cancel your membership. It’s spent oldest first. See [the fine print](/policies#stored-value-fine-print).",
  },
  {
    id: "play-pass-change",
    category: "play-pass",
    pages: { "play-pass": 5 },
    order: 70,
    status: "published",
    question: "Can I change my Play Pass membership tier?",
    answer: "Yes. You can upgrade anytime, without advance notice. A downgrade starts at your next renewal on the 1st. See [upgrades, downgrades and pauses](/policies#membership-changes).",
  },
  {
    id: "play-pass-cancel",
    category: "play-pass",
    pages: { "play-pass": 6 },
    order: 80,
    status: "published",
    question: "How do I cancel my Play Pass membership?",
    answer: "Cancel online anytime in your Family Portal (My Play Pass → End my Play Pass), or by email to [membership@yallaspacesd.com](mailto:membership@yallaspacesd.com). Automatic renewal stops right away and there are no further charges; your pass stays active through the period you’ve paid for, and your Play Pass balance stays yours. See [canceling a membership](/policies#canceling-a-membership).",
  },

  /* ── Bookings & Happenings ── */
  {
    id: "experience-types",
    category: "bookings",
    order: 10,
    status: "published",
    question: "What types of experiences can I reserve?",
    answer:
      "- [Yalla Flex](/programs/yalla-flex): weekday childcare and coworking by the day\n- [Camp Yalla](/programs/camp-yalla): seasonal camp days\n- [Yalla Happenings](/programs/yalla-happenings): Immersive Play Sessions, Weekend Play Sessions, After Hours Evenings, and pop-ups and gatherings\n\nFamilies in the Yalla community can also reserve private offices and desks in our coworking space from the Family Portal.",
  },
  {
    id: "what-is-flex",
    category: "bookings",
    order: 20,
    status: "published",
    question: "What is Yalla Flex?",
    answer:
      "Yalla Flex is drop-in childcare and coworking for families who need care here and there rather than a regular membership. On the days you book, your child spends the day in a play environment with similarly aged peers and attentive educarers and guides, while you settle into our coworking space a few steps away. [See available days](/book?offering=drop_in).",
  },
  {
    id: "what-is-camp",
    category: "bookings",
    pages: { camp: 2 },
    order: 30,
    status: "published",
    question: "What is Camp Yalla?",
    answer:
      "Camp Yalla is our play-based camp for children ages 18 months to 10 years, offered on select days when local schools and childcare programs are closed. We follow a daily rhythm that gives children a sense of what comes next and plenty of time to decide what they’d like to do. They might build a fort with a friend, head out on a make-believe adventure, or spend the morning making mud pies in the play garden. We come together for stories, morning and afternoon snack, and lunch. We provide both snacks, and families pack lunch.\n\nCamp runs from 9:00 am to 3:00 pm, with Early Bird care from 8:00 am and the option to stay until 4:30 pm. Book the days that work for your family.\n\n[See upcoming camp dates →](/programs/camp-yalla#dates)",
  },
  {
    id: "camp-ages",
    category: "bookings",
    pages: { camp: 3 },
    order: 32,
    status: "published",
    question: "What ages is Camp Yalla for?",
    answer:
      "Camp Yalla has three age groups:\n\n- **18 months – 3 years**\n- **4 – 7 years**\n- **8 – 10 years**\n\nEach child joins the group for their age on the camp day.",
  },
  {
    id: "happenings-ages",
    category: "bookings",
    pages: { happenings: 2 },
    order: 41,
    status: "published",
    question: "What ages are Happenings for?",
    answer:
      "- **Immersive Play Sessions**: 3 – 8 years\n- **Weekend Play Sessions**: 18 months – 10 years\n- **After Hours Evenings**: 18 months – 10 years\n\nPop-ups and gatherings list their ages with each event. When you book, we’ll only offer sessions that fit your child’s age.",
  },
  {
    id: "camp-day",
    category: "bookings",
    pages: { camp: 1 },
    order: 35,
    status: "published",
    question: "What does a typical day at Camp Yalla look like?",
    answer:
      "Our camp play sessions are rooted in the [Reggio Emilia approach](https://www.reggiochildren.it/en/reggio-emilia-approach/). Children have time to immerse themselves in play, follow their curiosity, and explore ideas together. Our credentialed early childhood educators gently guide those experiences by noticing what captures the children’s attention and offering materials or asking a question that invites them to take an idea further. A discovery in the play garden might become something the children draw, build, or revisit with a friend later that day.\n\nOur 9:00 a.m.–3:00 p.m. camp session follows a familiar rhythm, with flexibility for the interests and needs of each group.\n\n- **Arrival and morning play · 9:00 a.m.** Educators welcome each child into the play space, where a selection of materials and activities invites them to settle in and choose where to begin.\n- **Morning snack and outdoor play · Around 9:30 a.m.** We gather for an organic snack provided by Yalla, then spend roughly 9:45–10:45 a.m. moving, exploring, and playing together in one of our outdoor play gardens.\n- **Project time and lunch · Late morning** We return indoors for a gently guided project that gives children time to investigate materials and try out their own ideas before gathering for lunch.\n- **Rest or an open-ended project · Noon–1:30 p.m.** In the 18 months – 3 years group, children who need sleep have time to rest. Those who stay awake can draw, look through books, or share a story with an educator. The 4 – 7 years and 8 – 10 years groups spend this time on an open-ended project, like clay building, form drawing or sewing.\n- **Afternoon snack and play · 1:30–3:00 p.m.** After an organic snack, we open the play spaces again so children can return to something they started that morning or follow a new interest before pickup.",
  },
  {
    id: "what-are-happenings",
    category: "bookings",
    pages: { happenings: 1 },
    order: 40,
    status: "published",
    question: "What are Yalla Happenings?",
    answer:
      "Happenings are how we gather: small, thoughtful events, all in one calendar.\n\n- **Immersive Play Sessions**: three-hour blocks for children 3 to 8 to settle in and go deep in their play\n- **Weekend Play Sessions**: a morning or afternoon of play with others their age\n- **After Hours Evenings**: an evening of play for children while parents head out\n- **Pop-ups & gatherings**: workshops and get-togethers, with details listed for each\n\n[See the Happenings calendar](/programs/yalla-happenings).",
  },
  {
    id: "ages-by-offering",
    category: "bookings",
    // The general FAQ page only: program pages answer for their own ages.
    order: 50,
    status: "published",
    question: "What ages are eligible for each offering?",
    answer:
      "- **Club Yalla**: 4 months – 5 years\n- **Yalla Flex**: 4 months – 4 years\n- **Camp Yalla**: 18 months – 10 years\n- **Immersive Play Sessions**: 3 – 8 years\n- **Weekend Play Sessions**: 18 months – 10 years\n- **After Hours Evenings**: 18 months – 10 years\n\nOther Happenings list their ages with each event. When you book, we’ll only offer sessions that fit your child’s age.",
  },
  {
    id: "what-to-bring",
    category: "bookings",
    order: 60,
    status: "published",
    question: "What should my child bring?",
    answer:
      "Please send your child with a labeled water bottle, lunch box, light jacket, and one spare outfit. Label all belongings so we can help them find their way home.\n\nComfortable clothes that can get messy are encouraged: mud, water, paint, and other hands-on materials are often part of our play. Some programs include extra packing notes in their booking confirmation. Yalla is nut-free, so please don’t send foods containing peanuts or tree nuts.",
  },
  // Yalla Flex page: "A few things to know".
  {
    id: "flex-stay-onsite",
    category: "bookings",
    pages: { flex: 1 },
    order: 66,
    status: "published",
    question: "Can I drop my child off and leave?",
    answer:
      "Yalla Flex brings dedicated coworking and thoughtful early childhood care together under one roof. Whether you’re working, tackling a project, studying, or catching up on your to-do list, enjoy space to focus while your child plays, explores, and connects with children of similar ages. Parents and caregivers must remain onsite throughout their child’s session, with coworking included as part of the experience.",
  },
  {
    id: "flex-early-late",
    category: "bookings",
    pages: { flex: 2 },
    order: 67,
    status: "published",
    question: "Can I arrive early or pick up after my session ends?",
    answer:
      "Early Bird Care is available from 8:00–8:30am for children over 12 months old for an additional $16 per day. Availability is limited and must be confirmed separately; an available Flex session does not guarantee an Early Bird space.\n\nPlease plan to pick up your child promptly at the end of your session. After a five-minute grace period, a late pickup fee of $10 for every ten minutes, or portion thereof, applies.",
  },
  {
    id: "flex-what-to-bring",
    category: "bookings",
    pages: { flex: 3 },
    order: 68,
    status: "published",
    question: "What should I bring for my child?",
    answer: "Once your session is confirmed, we’ll email you a packing list so you know exactly what to bring.",
  },
  {
    id: "flex-prepare",
    category: "bookings",
    pages: { flex: 4 },
    order: 69,
    status: "published",
    question: "How can I prepare my child for their session?",
    answer:
      "Once your session is confirmed, we’ll email you our routines, expectations, and arrival procedures to help you and your child feel prepared for your day at Yalla.",
  },
  {
    id: "flex-arrival",
    category: "bookings",
    order: 65,
    status: "published",
    question: "How do arrival and departure work on a Flex day?",
    answer:
      "Check your child in and sign them out at our lobby kiosk. Yalla Flex is childcare and coworking together, so you’ll stay onsite in our coworking space while your child is in care. Please keep your family profile current with emergency contacts and everyone authorized to collect your child; we may ask for photo identification. See [arrival and departure](/policies#arrival-departure).",
  },
  {
    id: "camp-meals",
    category: "bookings",
    pages: { camp: 4 },
    order: 66,
    status: "published",
    question: "What should my child bring to camp?",
    answer:
      "Please label everything with your child’s name.\n\n- **A packed lunch** and a labeled water bottle. Yalla provides a morning snack and a light afternoon snack.\n- **Sunscreen and a sunhat**\n- **A light jacket**\n- **A change of clothes**\n- **For the 18 months – 3 years group:** a sheet and a light blanket for rest time. If your child isn’t yet using the toilet independently, send enough diapers or pull-ups and wipes for the day; our caregivers will help with diapering and toileting.\n\nPlease leave toys from home and electronics at home. Yalla is a nut-free environment, so please don’t pack any nuts.",
  },
  {
    id: "change-cancel-reservation",
    category: "bookings",
    pages: { camp: 5, happenings: 5 },
    order: 70,
    status: "published",
    question: "How do I change or cancel a reservation?",
    answer: `Cancel through your Family Portal, by phone at 619.775.4008, or by email at [hello@yallaspacesd.com](mailto:hello@yallaspacesd.com). Cancel at least 24 hours before your reservation begins and the amount paid is returned to your family’s Yalla Wallet as a credit with no expiration date; no-shows aren’t eligible for credit. If your child is unwell, please let us know as soon as you can: illness and other extenuating circumstances may be exempt from the 24-hour requirement. Read our full ${POLICY_LINK}.`,
  },
  {
    id: "multiple-children",
    category: "bookings",
    order: 80,
    status: "published",
    question: "Can I book multiple children?",
    answer: "Yes. When you check out, choose each child who’s coming. We’ll only offer the sessions that fit each child’s age.",
  },
  {
    id: "view-reservations",
    category: "bookings",
    order: 90,
    status: "published",
    question: "Where can I view my upcoming reservations?",
    answer: "In your [Family Portal](/portal), along with your memberships, forms and payments.",
  },
  {
    id: "session-full",
    category: "bookings",
    order: 100,
    status: "published",
    question: "What happens if a session is full?",
    answer: "You can join the waitlist from the booking calendar, and we’ll let you know if a space opens up.",
  },
  {
    id: "repeat-booking",
    category: "bookings",
    order: 110,
    status: "draft",
    needs: "Confirm whether families can book a recurring weekly day in one go.",
    question: "Can I book the same day every week?",
    answer: "Yes. Repeat bookings let you reserve a recurring day (every Tuesday, say) in one go.",
  },
  {
    id: "immersive-deep-play",
    category: "bookings",
    pages: { immersive: 1 },
    order: 200,
    status: "published",
    question: "What is deep play?",
    answer:
      "Deep play is a state of sustained, absorbed play in which children follow their curiosity and become immersed in their own ideas. Blocks become a bustling city, a piece of fabric becomes an ocean, and an imaginary adventure unfolds between friends. Given time and freedom, children build on these ideas, solve problems, navigate relationships, and explore new possibilities. Adults remain available for support while allowing children to lead. The magic comes from having space to wonder, create, and see where their imagination takes them.",
  },
  {
    id: "immersive-value",
    category: "bookings",
    pages: { immersive: 2 },
    order: 210,
    status: "published",
    question: "What is the value of an Immersive Play Session?",
    answer:
      "In a world of screens, busy schedules, and frequent interruptions, time for deep play can be fleeting. Shared spaces where children can explore freely and let their ideas grow together can be difficult to find. This kind of play needs time, an inviting environment, and the freedom to follow an idea without being hurried to the next activity.\n\nOur three-hour Immersive Play Sessions protect that space. Thoughtfully prepared play landscapes invite creativity, collaboration, and discovery, while attentive guides offer support and help children navigate social-emotional challenges without taking over their play. Children have time to build friendships, work through problems, and experience the magic of bringing their own ideas to life.\n\nFor parents, whose free time is often limited, these sessions offer room to focus on work, take a workout class, or simply recharge, knowing their children are enjoying meaningful connection and the freedom to become deeply absorbed in play.",
  },
  {
    id: "immersive-mixed-age",
    category: "bookings",
    pages: { immersive: 3 },
    order: 220,
    status: "published",
    question: "Why do Immersive Play Sessions welcome a mixed-age group?",
    answer:
      "Early childhood extends through age eight, encompassing a rich period of imagination, discovery, and learning through play. While children across these ages have different abilities and needs, they often share a curiosity about one another and enjoy opportunities to play and learn together.\n\nYounger children find inspiration in older children’s ideas, language, and approaches to challenges. Older children have opportunities to practice patience, empathy, and leadership, while rediscovering the delight of a younger child’s perspective. Each child can contribute something meaningful, and learning flows in both directions.\n\nWith most groups and activities separated by age, these connections can be hard to find outside sibling relationships. Our mixed-age sessions make room for them. Open-ended play landscapes offer different ways to engage, and guides support children in finding playmates, maintaining boundaries, and participating at their own pace. Children can connect through shared interests, with room to be both a learner and someone another child learns from.",
  },
  {
    id: "immersive-bring",
    category: "bookings",
    pages: { immersive: 4 },
    order: 230,
    status: "published",
    question: "What should my child bring to an Immersive Play Session?",
    answer:
      "Please send your child with a labeled water bottle, lunch box, light jacket, and one spare outfit. Label all belongings so we can help them find their way home.\n\nDress your child in comfortable clothes that can get messy! Mud, water, paint, and other hands-on materials are often part of our play, and we want children to feel free to explore without worrying about their clothes.",
  },

  /* ── Billing & Policies ── */
  {
    id: "cancellation-refund-policy",
    category: "billing",
    // Not on the Club Yalla page: Club Yalla absences aren't credited (see "club-absence").
    pages: { "play-pass": 7 },
    order: 10,
    status: "published",
    policy: "cancellation-refund",
    question: "What is Yalla’s cancellation and refund policy?",
    answer: "",
  },
  {
    id: "yalla-wallet",
    category: "billing",
    order: 20,
    status: "published",
    question: "What is the Yalla Wallet?",
    answer:
      "Every Yalla family has a Yalla Wallet, with or without a Play Pass. It holds credit from cancelled reservations, refunds taken as credit, corrections and compensation. You can choose to apply it at checkout for Camp Yalla and Yalla Happenings (including Immersive Play); it can’t be used for Yalla Flex or Club Yalla. Credit is nontransferable and stays in your Wallet if you cancel a membership.\n\nA Play Pass balance is a separate account: using Wallet credit doesn’t make you a member, and invoices show “Paid from Yalla Wallet” or “Paid from Play Pass” for whichever you used. See [your Yalla Wallet](/policies#yalla-wallet).",
  },
  {
    id: "wallet-credit-length",
    category: "billing",
    order: 30,
    status: "published",
    question: "Do Yalla Wallet credits expire?",
    answer: "Credit that represents money you paid, including returned bookings, value returned from your Play Pass, refunds taken as credit and compensation, doesn’t expire. Only complimentary promotional credit may expire, after 24 months without using your Wallet, and its date is shown in capital letters when it’s issued and in reminders 60 and 30 days ahead. No fees, ever. See [your Yalla Wallet](/policies#yalla-wallet).",
  },
  {
    id: "cash-refunds",
    category: "billing",
    order: 40,
    status: "published",
    question: "Can I receive a cash refund?",
    answer: "Yalla doesn’t provide cash refunds for family-initiated cancellations, except where required by law (a covered balance under $15 can be redeemed for cash; see [the fine print](/policies#stored-value-fine-print)); the amount paid is returned to your Yalla Wallet as a credit instead. If Yalla cancels your reservation, you can choose a full refund to your original payment method or a Yalla Wallet credit plus 5%. See [if Yalla cancels or changes your reservation](/policies#yalla-cancels).",
  },
  {
    id: "prorated-billing",
    category: "billing",
    order: 50,
    status: "published",
    question: "How does prorated membership billing work?",
    answer: `When you join a Play Pass partway through a month, your first payment and your first balance both cover just the days left in that month, and you’ll see both amounts before you confirm.\n\nWhen you cancel a Play Pass, there’s no final or prorated charge: renewal simply stops and your pass runs through the period you’ve paid for. For Club Yalla, see [canceling a membership](/policies#canceling-a-membership).`,
  },
  {
    id: "yalla-cancels",
    category: "billing",
    order: 45,
    status: "published",
    policy: "yalla-cancels",
    question: "What happens if Yalla cancels or changes my reservation?",
    answer: "",
  },
  {
    id: "membership-changes",
    category: "billing",
    alsoIn: ["club-yalla", "play-pass"],
    order: 55,
    status: "published",
    policy: "membership-changes",
    question: "Can I pause, upgrade, or downgrade my membership?",
    answer: "",
  },
  {
    id: "late-fee",
    category: "bookings",
    order: 95,
    status: "published",
    question: "What if I’m running late?",
    answer:
      "Please call us at 619.775.4008 as soon as you know. A late arrival doesn’t extend your reserved session, and after a five-minute grace period at the end of the session, a late fee of $10 is charged for each additional 10 minutes. Letting us know doesn’t waive the fee, but it helps our team plan.",
  },
  {
    id: "nut-free",
    category: "getting-started",
    order: 85,
    status: "published",
    policy: "food-allergies",
    question: "Is Yalla nut-free?",
    answer: "",
  },
  {
    id: "update-payment",
    category: "billing",
    order: 60,
    status: "draft",
    needs: "How families update their card for Club Yalla and Play Pass once live payments are on.",
    question: "How do I update my payment information?",
    answer: "",
  },
  {
    id: "billing-history",
    category: "billing",
    order: 70,
    status: "published",
    question: "Where can I view my billing history?",
    answer: "Sign in to your [Family Portal](/portal) and open Payments to see your invoices, what you’ve paid and any credit on your account. Play Pass members can also see their balance activity under My Play Pass.",
  },
];
