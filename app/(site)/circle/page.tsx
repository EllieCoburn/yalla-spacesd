import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { LoopDivider } from "@/components/brand/LoopDivider";
import { CircleCalculator } from "@/components/circle/CircleCalculator";
import { circleFaqData } from "@/components/circle/faq-data";
import { FaqAccordion } from "@/components/faq/FaqAccordion";
import { CircleMark, ContributionBar, FamilyWallet, SiblingWeek, StepArt } from "@/components/circle/graphics";
import { WeekPlanner } from "@/components/circle/WeekPlanner";
import { AttendanceIcon, AttendanceTag } from "@/components/site/AttendanceTag";
import { CtaBand } from "@/components/site/PageParts";
import { Arrow, Button, Eyebrow, Index } from "@/components/ui/primitives";
import { Reveal } from "@/components/ui/Reveal";
import { PLAN_DEFAULTS, WALLET_EXPLAINER, WEEK_CHILD, WEEK_SLUG } from "@/content/circle";
import { programHours, resolveWeeks } from "@/lib/circle/week";
import { FLEX_GROUPS } from "@/lib/booking/flex";
import { FAMILY_RATE } from "@/lib/booking/family-rate";
import { bonusOf, extraPower, type Tier } from "@/lib/circle/calculator";
import { circlePriceBook, circleServices, type PriceBook } from "@/lib/circle/catalog";
import { offeredPlans, openSubscription } from "@/lib/circle/membership";
import { releaseConfig } from "@/lib/circle/priority";
import { memberDiscountPercent } from "@/lib/circle/savings";
import { getDb, isDbConfigured } from "@/lib/db";
import { ATTENDANCE_LABEL, ATTENDANCE_LINE } from "@/lib/programs/attendance";
import { fmtTime, zonedDateTime } from "@/lib/time";
import { getGuardian } from "../portal/session";

export const metadata: Metadata = {
  title: "Yalla Circle · Flexible family membership",
  description:
    "One monthly membership for your whole family: coworking days with onsite childcare at Yalla Flex, plus drop-off evenings, weekend sessions and camps. Complimentary credit every month, 5% off beyond your balance, and priority booking. From $250 a month.",
};
export const dynamic = "force-dynamic";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** "What it's for": Flex first, then camp, weekends, evenings and the rest. */
const ORDER = ["yalla-flex", "camp-yalla", "yalla-weekends", "yalla-after-hours", "immersive-play", "yalla-happenings"];
/** "Work here. Head out." The two kinds of program a Circle balance covers, and what each is good for. */
const TWO_WAYS = [
  {
    type: "onsite" as const,
    title: "Work here",
    body: "Coworking is included with every Yalla Flex day.",
    programs: [
      { name: "Yalla Flex full days", note: "Weekdays, 8:30am – 4:30pm", href: "/programs/yalla-flex" },
      { name: "Yalla Flex half days", note: "Weekday mornings", href: "/programs/yalla-flex" },
    ],
    good: "Good for deadlines, focused workdays and weeks when you want your little one close.",
  },
  {
    type: "dropoff" as const,
    title: "Head out",
    body: "",
    programs: [
      { name: "Immersive Play", note: "Three-hour sessions", href: "/programs/yalla-happenings#about-immersive" },
      { name: "Weekend Play", note: "Weekend mornings and afternoons", href: "/programs/yalla-happenings#about-weekend" },
      { name: "After Hours Evenings", note: "Parents’ Night Out", href: "/programs/yalla-happenings#about-evening" },
      { name: "Camp Yalla", note: "When schools are closed", href: "/programs/camp-yalla" },
    ],
    good: "Good for appointments and errands, a workout, date night, time with friends or simply some rest.",
  },
];
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Without a database (previews), the page still explains itself with the standard Flex rates and the default memberships. */
const FALLBACK_BOOK: PriceBook = {
  flex: FLEX_GROUPS.map((g) => ({ key: g.key, label: g.cohort, ageLabel: g.label, fullCents: g.fullCents, halfCents: g.halfCents })),
  services: [],
  afterHoursFamilyCents: null,
};

export default async function CirclePage() {
  const db = isDbConfigured() ? getDb() : null;
  const offered = db ? (await offeredPlans(db)).filter((p) => p.tier.startsWith("circle-")) : [];
  const tiers: Tier[] = (offered.length ? offered : PLAN_DEFAULTS).map((p) => ({ tier: p.tier, name: p.name, priceCents: p.priceCents, allocationCents: p.allocationCents, badge: p.badge }));
  const book = db ? await circlePriceBook(db) : FALLBACK_BOOK;
  const services = db ? await circleServices(db) : [];
  const memberPercent = db ? await memberDiscountPercent(db) : 5;
  const cfg = db ? await releaseConfig(db) : { weekday: 5, time: "18:00", windowHours: 24, unusedReleaseHours: 48 };
  const guardian = db ? await getGuardian() : null;
  const mine = guardian && db ? await openSubscription(db, guardian.familyId) : null;

  // Times as families read them: "Friday 6:00pm", "Saturday 6:00pm".
  const releaseDay = WEEKDAY[cfg.weekday];
  const releaseClock = fmtTime(zonedDateTime("2027-01-01", cfg.time)).replace(":00", "");

  // "What could your week look like?": each example booked at the programs' real hours and today's prices, for a
  // child old enough for all of it. Anything not on the calendar right now is left out of the example.
  const weeks = resolveWeeks(book, db ? await programHours(db, [...new Set(Object.values(WEEK_SLUG))]) : {});

  const mid = tiers.find((t) => t.tier === "circle-500") ?? tiers[Math.min(1, tiers.length - 1)];
  const flexSaplings = book.flex?.find((g) => g.key === "saplings") ?? book.flex?.[0];
  const flexWild = book.flex?.find((g) => g.key === "wildflowers") ?? flexSaplings;
  const svc = (slug: string) => book.services.find((s) => s.slug === slug);
  const weekend = svc("yalla-weekends");
  const immersive = svc("immersive-play");
  const evening = svc("yalla-after-hours");

  // The family wallet, with today's prices.
  const debits = [
    flexSaplings ? { child: "Ava", what: "Flex full day", when: "Tuesday", cents: flexSaplings.fullCents } : null,
    weekend ? { child: "Leo", what: "Weekend Play", when: "Saturday", cents: weekend.cents } : null,
    flexSaplings ? { child: "Ava", what: "Flex half day", when: "Thursday morning", cents: flexSaplings.halfCents } : null,
    evening ? { child: "Ava & Leo", what: "After Hours evening", when: "Friday · family rate", cents: Math.min(evening.cents * 2, FAMILY_RATE.familyCents) } : null,
    immersive ? { child: "Leo", what: "Immersive Play", when: "Saturday morning", cents: immersive.cents } : null,
  ].filter(Boolean) as { child: string; what: string; when: string; cents: number }[];

  // A few good questions here; everything else on /circle/questions (both from Admin → FAQs).
  const faq = await circleFaqData();

  return (
    <>
      {/* A. Hero */}
      <section className="relative overflow-hidden pt-28 pb-16 lg:pt-40 lg:pb-24">
        <div className="shell grid items-center gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <Reveal>
              <Eyebrow className="flex items-center gap-3">
                <CircleMark className="h-5 w-5" />
                Yalla Circle · Household membership
              </Eyebrow>
            </Reveal>
            <Reveal delay={100}>
              <h1 className="display mt-6 text-[clamp(3rem,1.7rem+4.6vw,6rem)]">
                Childcare that <em>moves with you.</em>
              </h1>
            </Reveal>
            <Reveal delay={200}>
              <p className="mt-7 max-w-xl text-[1.12rem] text-ink-soft">
                One monthly membership gives your whole family flexible weekday, evening and weekend care at Yalla, with extra spending credit, priority reservations and spots set aside
                for Circle families.
              </p>
            </Reveal>
            <Reveal delay={280}>
              <ul className="mt-8 grid max-w-xl grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-6 text-[0.92rem]">
                <li>
                  <span className="block font-serif text-[1.25rem]">
                    Pay {usd(mid.priceCents)}, spend {usd(mid.allocationCents)}
                  </span>
                  <span className="text-ink-soft">Yalla adds credit every month</span>
                </li>
                <li>
                  <span className="block font-serif text-[1.25rem]">One family wallet</span>
                  <span className="text-ink-soft">Shared by all your children</span>
                </li>
                <li>
                  <span className="block font-serif text-[1.25rem]">Any day you need</span>
                  <span className="text-ink-soft">No set schedule to keep</span>
                </li>
                <li>
                  <span className="block font-serif text-[1.25rem]">Book first</span>
                  <span className="text-ink-soft">Priority every {WEEKDAY[cfg.weekday]} evening</span>
                </li>
              </ul>
            </Reveal>
            <Reveal delay={360} className="mt-10 flex flex-wrap gap-3">
              {mine && mine.status !== "pending" ? (
                <Button href="/portal/circle" size="lg">
                  Go to My Circle
                </Button>
              ) : (
                <Button href="/circle/join" size="lg">
                  Join the Circle
                </Button>
              )}
              <Button href="#memberships" variant="outline" size="lg">
                Explore Memberships
              </Button>
            </Reveal>
          </div>
          <Reveal delay={150} className="relative min-w-0 lg:col-span-5 lg:col-start-8">
            <div className="relative mx-auto aspect-[4/5] w-[86%] overflow-hidden rounded-t-[999px] bg-sand lg:w-full">
              <Image src="/photos/sunlit-cohort-space.jpg" alt="A toddler in a sun hat exploring a light table in Yalla’s sunlit cohort room" fill priority sizes="(min-width:1024px) 38vw, 86vw" className="object-cover" />
            </div>
            <CircleMark className="pointer-events-none absolute -top-8 -right-2 h-24 w-24 sm:-right-8" />
            {/* The wallet at a glance */}
            <div className="absolute -bottom-6 left-0 w-[min(18rem,80%)] bg-paper p-5 shadow-[0_20px_50px_-24px_rgba(41,44,69,0.45)] sm:left-[-1.5rem]">
              <p className="eyebrow text-[0.56rem] text-ink-soft">Your family wallet · {mid.name}</p>
              <p className="display mt-2 text-[2.2rem]">{usd(mid.allocationCents)}</p>
              <div className="mt-3">
                <ContributionBar priceCents={mid.priceCents} allocationCents={mid.allocationCents} size="sm" />
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <LoopDivider />

      {/* Two ways to use it: coworking with onsite childcare, and drop-off sessions */}
      <section id="two-ways" className="scroll-mt-24 bg-paper py-20 lg:py-28">
        <div className="shell grid gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <Index n="01">Two ways to use it</Index>
            <h2 className="display mt-6 text-[clamp(2.2rem,1.5rem+2.2vw,3.4rem)]">
              Work here. Head out. <em>Or a little of both.</em>
            </h2>
            <p className="mt-6 text-[1.02rem] text-ink-soft">
              Your Circle balance covers two kinds of programs. Spend a productive workday in our coworking space with your little one nearby, or drop them off for a
              session and enjoy the time however you’d like. Each program is clearly labeled, so you always know which one you’re booking.
            </p>
          </div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:col-span-8">
            {TWO_WAYS.map((w, i) => (
              <Reveal key={w.type} delay={i * 90} className={`flex flex-col rounded-3xl px-7 py-8 ${w.type === "onsite" ? "bg-chalk" : "bg-ink text-chalk"}`}>
                <span className={`flex h-11 w-11 items-center justify-center rounded-full ${w.type === "onsite" ? "bg-mist text-ink" : "bg-chalk/10 text-chalk"}`}>
                  <AttendanceIcon type={w.type} className="h-5 w-5" />
                </span>
                <p className={`eyebrow mt-6 text-[0.6rem] ${w.type === "onsite" ? "text-blue" : "text-[#a9acf7]"}`}>{ATTENDANCE_LABEL[w.type]}</p>
                <p className="display mt-3 text-[1.7rem] leading-tight">{w.title}</p>
                <p className={`mt-3 text-[0.95rem] ${w.type === "onsite" ? "text-ink-soft" : "text-chalk/75"}`}>{ATTENDANCE_LINE[w.type]} {w.body}</p>
                <ul className={`mt-6 space-y-2 border-t pt-5 text-[0.92rem] ${w.type === "onsite" ? "border-line" : "border-chalk/15"}`}>
                  {w.programs.map((p) => (
                    <li key={p.name} className="flex items-baseline justify-between gap-4">
                      <Link href={p.href} className={`link-underline whitespace-nowrap ${w.type === "onsite" ? "hover:text-blue" : "hover:text-[#a9acf7]"}`}>
                        {p.name}
                      </Link>
                      <span className={`text-right text-[0.8rem] ${w.type === "onsite" ? "text-ink-soft" : "text-chalk/60"}`}>{p.note}</span>
                    </li>
                  ))}
                </ul>
                <p className={`mt-auto pt-6 text-[0.85rem] ${w.type === "onsite" ? "text-ink-soft" : "text-chalk/70"}`}>{w.good}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* B. How it works */}
      <section id="how" className="scroll-mt-24 py-20 lg:py-32">
        <div className="shell">
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-6">
              <Index n="02">How it works</Index>
              <h2 className="display mt-6 text-[clamp(2.4rem,1.6rem+2.6vw,4rem)]">
                A little more room <em>for life.</em>
              </h2>
            </div>
            <p className="min-w-0 text-[1.1rem] leading-relaxed text-ink-soft lg:col-span-5 lg:col-start-8 lg:pt-16">
              Some weeks, you need three full days of childcare. Others, you just need a quiet morning to catch up on work and a Saturday evening to yourselves. Yalla Circle gives
              your family the freedom to decide what support looks like, week by week.
            </p>
          </div>
          <ol className="mt-16 grid gap-x-10 gap-y-14 sm:grid-cols-2 lg:mt-24 lg:grid-cols-4">
            {[
              { title: "Choose your membership", body: "Select the monthly membership that best reflects your family’s needs. Each month, you’ll receive a balance of Yalla credit to spend across Yalla programs." },
              {
                title: "Get first pick",
                body: `Every ${releaseDay} at ${releaseClock}, Circle families receive priority access to the upcoming week’s booking calendar${cfg.windowHours > 0 ? `, with ${cfg.windowHours} hours of exclusive early booking` : ""}.`,
              },
              { title: "Build your week", body: "Mix and match weekday childcare, weekend play sessions, evening care, and more. Use your credit wherever your family needs a little extra support." },
              { title: "Do it all differently next week", body: "Your schedule can change from week to week. Enjoy the familiarity of the same spaces, educators, and community, with the freedom to come on different days." },
            ].map((st, i) => (
              <Reveal as="li" key={st.title} delay={i * 120} className="relative">
                <StepArt step={(i + 1) as 1 | 2 | 3 | 4} className="h-24 w-24" />
                <p className="mt-6 font-serif text-[1rem] text-blue italic">0{i + 1}</p>
                <h3 className="display mt-1 text-[1.65rem] leading-tight">{st.title}</h3>
                <p className="mt-3 text-[0.98rem] leading-relaxed text-ink-soft">{st.body}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* Member priority */}
      <section id="priority" className="scroll-mt-24 bg-mist py-20 lg:py-28">
        <div className="shell grid items-center gap-14 lg:grid-cols-12">
          <Reveal className="relative min-w-0 lg:col-span-5">
            <div className="relative mx-auto aspect-[4/5] w-[82%] overflow-hidden rounded-t-[999px] bg-sand lg:w-full">
              <Image src="/photos/chalk-together.jpg" alt="Two children drawing side by side with chalk at a shared table" fill sizes="(min-width:1024px) 34vw, 82vw" className="object-cover" />
            </div>
            <CircleMark className="absolute -bottom-6 left-2 h-28 w-28 drop-shadow-[0_10px_24px_rgba(41,44,69,0.18)] sm:-left-6 lg:h-32 lg:w-32" />
          </Reveal>
          <div className="min-w-0 lg:col-span-6 lg:col-start-7">
            <Eyebrow>Member priority</Eyebrow>
            <h2 className="display mt-6 text-[clamp(2.4rem,1.6rem+2.6vw,4rem)]">
              We’ve made room <em>for you.</em>
            </h2>
            <div className="mt-8 space-y-5 text-[1.1rem] leading-relaxed text-ink">
              <p>Every week, we intentionally set aside spaces for Circle families in each of our age groups on select days.</p>
              <p className="text-ink-soft">
                That means you have access to dedicated availability, even without a standing weekly schedule. Whether your work hours change, a meeting pops up, or you simply find
                yourself needing an extra day of support, flexibility is built into your membership.
              </p>
            </div>
            <p className="mt-8 flex items-start gap-3 border-t border-ink/10 pt-6 text-[0.95rem] text-ink-soft">
              <CircleMark className="mt-0.5 h-5 w-5 shrink-0" />
              For the widest selection of sessions, take advantage of your priority booking window every {releaseDay} evening. Availability varies by age group and week.
            </p>
          </div>
        </div>
      </section>

      {/* Life with Yalla Circle: the week planner */}
      <section id="your-week" className="scroll-mt-24 py-20 lg:py-32">
        <div className="shell">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <Index n="03">Life with Yalla Circle</Index>
              <h2 className="display mt-6 text-[clamp(2.4rem,1.6rem+2.6vw,4rem)]">
                A week in
                <br />
                <em>the Circle.</em>
              </h2>
            </div>
            <p className="min-w-0 text-[1.1rem] leading-relaxed text-ink-soft lg:col-span-4 lg:col-start-9 lg:pt-16">
              Every family’s week looks a little different. Explore a few sample schedules to see how you can use your monthly membership for coworking with onsite
              childcare, drop-off play sessions, evenings out, and more.
            </p>
          </div>
          <div className="mt-12">
            <WeekPlanner weeks={weeks} tiers={tiers} memberPercent={memberPercent} childLabel={WEEK_CHILD.label} />
          </div>
        </div>
      </section>

      {/* Belonging and flexibility */}
      <section className="pb-24 lg:pb-32">
        <div className="shell">
          <Reveal className="mx-auto max-w-4xl text-center">
            <CircleMark className="mx-auto h-16 w-16" />
            <h2 className="display mt-8 text-[clamp(2rem,1.4rem+2.2vw,3.4rem)] leading-[1.08]">
              All the familiarity of belonging at Yalla. <em>All the flexibility of choosing when you come.</em>
            </h2>
            <div className="mt-10 flex justify-center">
              <Button href="#memberships" size="lg">
                Explore memberships
              </Button>
            </div>
          </Reveal>
        </div>
      </section>

      {/* C. Memberships */}
      <section id="memberships" className="scroll-mt-24 bg-sand/50 py-20 lg:py-32">
        <div className="shell">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <Index n="04">Memberships</Index>
              <h2 className="display mt-6 text-[clamp(2.2rem,1.5rem+2.2vw,3.5rem)]">
                What you pay, <em>and what you get.</em>
              </h2>
            </div>
            <p className="max-w-md text-ink-soft">Every membership covers your whole household and renews on the 1st. Change, pause or cancel online whenever life changes. No enrollment fees.</p>
          </div>
          <div className="mt-14 grid gap-6 lg:grid-cols-3">
            {tiers.map((t, i) => {
              const featured = !!t.badge;
              return (
                <Reveal key={t.tier} delay={i * 120} className={`relative flex flex-col ${featured ? "bg-ink text-chalk" : "bg-paper"} px-7 pt-9 pb-8 sm:px-9`}>
                  {t.badge ? <span className="eyebrow absolute top-0 right-7 -translate-y-1/2 bg-blue px-3 py-1.5 text-[0.58rem] text-chalk">{t.badge}</span> : null}
                  <div className="flex items-center justify-between">
                    <h3 className="display text-[2rem]">{t.name}</h3>
                    <CircleMark className={`h-9 w-9 ${featured ? "text-chalk/70" : ""}`} tone={featured ? "mono" : "brand"} />
                  </div>
                  <p className="mt-6">
                    <span className="font-serif text-[2.8rem] leading-none">{usd(t.priceCents)}</span>
                    <span className={featured ? "text-chalk/70" : "text-ink-soft"}> / month</span>
                  </p>
                  <p className={`mt-2 text-[1.05rem] ${featured ? "text-chalk" : "text-ink"}`}>
                    <span className="font-medium">{usd(t.allocationCents)}</span> in monthly Yalla credit
                  </p>
                  <div className="mt-7">
                    <ContributionBar priceCents={t.priceCents} allocationCents={t.allocationCents} tone={featured ? "dark" : "light"} />
                  </div>
                  <dl className={`mt-7 grid grid-cols-2 gap-4 border-t pt-5 ${featured ? "border-chalk/20" : "border-line"}`}>
                    <div>
                      <dt className={`text-[0.76rem] ${featured ? "text-chalk/70" : "text-ink-soft"}`}>Monthly bonus</dt>
                      <dd className="font-serif text-[1.35rem]">{usd(bonusOf(t))}</dd>
                    </div>
                    <div>
                      <dt className={`text-[0.76rem] ${featured ? "text-chalk/70" : "text-ink-soft"}`}>Bonus over a year</dt>
                      <dd className="font-serif text-[1.35rem]">{usd(bonusOf(t) * 12)}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className={`text-[0.76rem] ${featured ? "text-chalk/70" : "text-ink-soft"}`}>Additional spending power</dt>
                      <dd className="font-serif text-[1.35rem]">{extraPower(t)}</dd>
                    </div>
                  </dl>
                  <ul className={`mt-6 space-y-2.5 border-t pt-5 text-[0.92rem] ${featured ? "border-chalk/20" : "border-line"}`}>
                    {["Shared household wallet", "Priority booking every week", "Spots set aside for Circle families", `${memberPercent}% off everything beyond your balance`, "Change, pause or cancel online"].map((b) => (
                      <li key={b} className="flex items-start gap-3">
                        <svg aria-hidden viewBox="0 0 16 12" className={`mt-1.5 h-2.5 w-3.5 shrink-0 ${featured ? "text-[#b7b9ff]" : "text-blue"}`} fill="none" stroke="currentColor" strokeWidth="1.8">
                          <path d="M1 6l4.5 4L15 1" />
                        </svg>
                        {b}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto pt-8">
                    <Link
                      href={`/circle/join?plan=${t.tier}`}
                      className={`group inline-flex h-12 w-full items-center justify-center gap-3 rounded-full text-[0.9rem] transition-colors ${featured ? "bg-chalk text-ink hover:bg-mist" : "bg-ink text-chalk hover:bg-blue"}`}
                      aria-label={`Join ${t.name}: ${usd(t.priceCents)} a month, ${usd(t.allocationCents)} in monthly Yalla credit`}
                    >
                      Join {t.name}
                      <Arrow className="h-3 w-5 transition-transform group-hover:translate-x-1" />
                    </Link>
                  </div>
                </Reveal>
              );
            })}
          </div>
          <p className="mt-8 max-w-3xl text-[0.85rem] text-ink-soft">{WALLET_EXPLAINER}</p>
        </div>
      </section>

      {/* One wallet, many children */}
      <section className="py-20 lg:py-32">
        <div className="shell grid gap-16 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <Index n="05">One membership for the whole family</Index>
            <h2 className="display mt-6 text-[clamp(2.2rem,1.5rem+2.2vw,3.4rem)]">
              One balance for <em>all of your children.</em>
            </h2>
            <p className="mt-6 text-[1.05rem] text-ink-soft">
              Your balance belongs to your whole household. A camp day for one child and a morning at Flex for another come out of the same wallet, on whichever days you
              choose.
            </p>
            {flexSaplings && immersive ? (
              <div className="mt-12">
                <p className="eyebrow mb-4 text-[0.6rem] text-ink-soft">Siblings, same membership, same week</p>
                <SiblingWeek a={{ name: "Mila", what: "Flex day", day: 2, cents: flexSaplings.fullCents }} b={{ name: "Theo", what: "Play", day: 5, cents: immersive.cents }} startCents={mid.allocationCents} />
              </div>
            ) : null}
          </div>
          <Reveal className="min-w-0 lg:col-span-6 lg:col-start-7">
            {debits.length ? <FamilyWallet startCents={mid.allocationCents} debits={debits} /> : null}
            <p className="mt-6 text-[0.8rem] text-ink-soft">At today’s prices, with {mid.name}.</p>
          </Reveal>
        </div>
      </section>

      {/* E. Calculator */}
      <section id="calculator" className="scroll-mt-24 bg-mist py-20 lg:py-32">
        <div className="shell">
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-6">
              <Index n="06">Your numbers</Index>
              <h2 className="display mt-6 text-[clamp(2.2rem,1.5rem+2.2vw,3.5rem)]">
                Plan a month, <em>see the difference.</em>
              </h2>
            </div>
            <p className="self-end text-ink-soft lg:col-span-5 lg:col-start-8">
              Tell us roughly what you book in a month. We’ll compare booking as you go with each membership, and suggest whichever costs you least, even if that’s no membership at all.
            </p>
          </div>
          <div className="mt-12">
            <CircleCalculator tiers={tiers} book={book} memberPercent={memberPercent} />
          </div>
        </div>
      </section>

      {/* G. What it can be used for */}
      <section id="eligible" className="scroll-mt-24 bg-paper py-20 lg:py-28">
        <div className="shell grid gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <Index n="07">What it’s for</Index>
            <h2 className="display mt-6 text-[clamp(2.1rem,1.5rem+2vw,3.2rem)]">
              Spend it on anything <em>you book with us.</em>
            </h2>
            <p className="mt-6 text-ink-soft">Your balance pays for anything you book on our website, for any of your children. Anything beyond your balance costs {memberPercent}% less.</p>
          </div>
          <div className="min-w-0 lg:col-span-8">
            <ul className="divide-y divide-line border-y border-line">
              {[...services].sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug)).map((s) => {
                const flex = s.kind === "drop_in";
                const price = flex
                  ? book.flex
                    ? `${usd(Math.min(...book.flex.map((g) => g.halfCents)))}–${usd(Math.max(...book.flex.map((g) => g.halfCents)))} half day · ${usd(Math.min(...book.flex.map((g) => g.fullCents)))}–${usd(Math.max(...book.flex.map((g) => g.fullCents)))} full day, by age`
                    : ""
                  : s.priceCents != null
                    ? `${usd(s.priceCents)} ${s.perFamily ? "per family" : "per child"}`
                    : "";
                const what: Record<string, string> = {
                  drop_in: "Weekday full and half days",
                  camp: "Seasonal camps",
                  parents_night: "Evening care · Parents’ Night Out",
                  weekend: "Weekend care",
                };
                return (
                  <li key={s.programId}>
                    <Link href={s.href} className="group grid gap-1 py-5 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-6">
                      <span>
                        <span className="eyebrow block text-[0.58rem] text-blue">{what[s.kind] ?? (s.slug === "yalla-weekends" ? "Weekend care" : s.slug === "immersive-play" ? "Saturday morning play" : "Yalla Happenings")}</span>
                        <span className="display mt-1 block text-[1.5rem] group-hover:text-blue">{s.name}</span>
                        <AttendanceTag slug={s.slug} className="mt-2" />
                      </span>
                      <span className="flex items-center gap-4 text-[0.9rem] text-ink-soft">
                        {price}
                        <Arrow className="h-3 w-5 shrink-0 transition-transform group-hover:translate-x-1" />
                      </span>
                    </Link>
                  </li>
                );
              })}
              <li>
                <Link href="/coworking" className="group grid gap-1 py-5 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-6">
                  <span>
                    <span className="eyebrow block text-[0.58rem] text-blue">Coworking</span>
                    <span className="display mt-1 block text-[1.5rem] group-hover:text-blue">Desks, offices &amp; spaces</span>
                  </span>
                  <span className="flex items-center gap-4 text-[0.9rem] text-ink-soft">
                    By the hour, half day, day or week
                    <Arrow className="h-3 w-5 shrink-0 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              </li>
            </ul>
            <Link href="/experience#find-your-fit" className="mt-8 inline-flex items-center gap-3 text-[0.92rem] hover:text-blue">
              <span className="link-underline">Not sure Circle is right for you? Compare every way to join Yalla</span>
              <Arrow className="h-3 w-5" />
            </Link>
          </div>
        </div>
      </section>

      {/* I. Frequently asked questions, answered here in full (every question lives at /circle/questions) */}
      <section id="faq" className="scroll-mt-24 border-t border-line bg-paper py-20 lg:py-28">
        <div className="shell grid gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:sticky lg:top-32 lg:col-span-4 lg:self-start">
            <Index n="08">Frequently asked questions</Index>
            <h2 className="display mt-6 text-[clamp(2.1rem,1.5rem+2vw,3.2rem)]">
              Getting to know
              <br />
              <em>Yalla Circle.</em>
            </h2>
            <p className="mt-6 text-ink-soft">
              Wondering how membership works, how to use your monthly credit, or whether Yalla Circle is the right fit for your family? We’ve answered some of the most common
              questions below.
            </p>
            <div className="mt-8">
              <Button href="/circle/questions" variant="outline">
                Explore all FAQs
              </Button>
            </div>
          </div>
          <div className="min-w-0 lg:col-span-7 lg:col-start-6">
            <FaqAccordion size="md" items={faq.top.map((f) => ({ id: f.id, question: f.question, body: f.body }))} />
            <p className="mt-8 eyebrow text-[0.58rem] text-ink-soft">Browse by topic</p>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-[0.92rem]">
              {faq.groups.map((g) => (
                <li key={g.key}>
                  <Link href={`/circle/questions?topic=${g.key}`} className="link-underline text-ink hover:text-blue">
                    {g.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <CtaBand
        title={
          <>
            Come as you are. <em>Whenever you need us.</em>
          </>
        }
        body="Enjoy the comfort of a familiar community with the freedom to choose when, how often, and in what ways we support your family."
        primary={{ href: "/circle/join", label: "Join the Circle" }}
        secondary={{ href: "/circle/questions", label: "Explore FAQs" }}
      />
    </>
  );
}
