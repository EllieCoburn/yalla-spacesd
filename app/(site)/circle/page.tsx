import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { LoopDivider } from "@/components/brand/LoopDivider";
import { Mark } from "@/components/brand/Mark";
import { CircleCalculator } from "@/components/circle/CircleCalculator";
import { CircleFaq, type CircleFaqItem } from "@/components/circle/CircleFaq";
import { CircleMotif, CohortSpots, ContributionBar, ContributionMerge, FamilyWallet, FlexibleMonth, ReleaseTimeline, SiblingWeek } from "@/components/circle/graphics";
import { MonthExplorer } from "@/components/circle/MonthExplorer";
import { FaqAnswer } from "@/components/faq/FaqAnswer";
import { CtaBand } from "@/components/site/PageParts";
import { Arrow, Button, Eyebrow, Index } from "@/components/ui/primitives";
import { Reveal } from "@/components/ui/Reveal";
import { CIRCLE_FOR, OFFERINGS, PLAN_DEFAULTS, PLAN_LOOK, WALLET_EXPLAINER } from "@/content/circle";
import { CIRCLE_FAQ_GROUPS, CIRCLE_FAQS } from "@/content/circle-faq";
import { FLEX_GROUPS } from "@/lib/booking/flex";
import { FAMILY_RATE } from "@/lib/booking/family-rate";
import { bonusOf, extraPower, type Tier } from "@/lib/circle/calculator";
import { circlePriceBook, circleServices, type PriceBook } from "@/lib/circle/catalog";
import { offeredPlans, openSubscription } from "@/lib/circle/membership";
import { releaseConfig } from "@/lib/circle/priority";
import { memberDiscountPercent } from "@/lib/circle/savings";
import { getDb, isDbConfigured } from "@/lib/db";
import { allFaqs } from "@/lib/faq";
import { fmtTime, zonedDateTime } from "@/lib/time";
import { getGuardian } from "../portal/session";

export const metadata: Metadata = {
  title: "Yalla Circle · Flexible family membership",
  description:
    "One monthly membership for your whole family: flexible weekday, evening and weekend care at Yalla, complimentary credit every month, 5% off beyond your balance, and priority booking. From $250 a month.",
};
export const dynamic = "force-dynamic";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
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
  const sample = zonedDateTime("2027-01-01", cfg.time);
  const releaseLabel = `${WEEKDAY[cfg.weekday]} ${fmtTime(sample)}`;
  const publicDay = WEEKDAY[(cfg.weekday + Math.floor((Number(cfg.time.slice(0, 2)) + cfg.windowHours) / 24)) % 7];
  const publicLabel = `${publicDay} ${fmtTime(new Date(sample.getTime() + cfg.windowHours * 3600_000))}`;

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

  // The FAQ: the starting entries with staff edits laid over them (Admin → FAQs); drafts never show.
  const groupOf = new Map(CIRCLE_FAQS.map((f) => [f.id, f.group]));
  const faqs: CircleFaqItem[] = (await allFaqs())
    .filter((f) => f.status === "published" && (f.category === "play-pass" || f.alsoIn?.includes("play-pass")))
    .sort((a, b) => a.order - b.order)
    .map((f) => ({ id: f.id, question: f.question, text: f.answer.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, ""), group: groupOf.get(f.id) ?? "more", body: <FaqAnswer faq={f} /> }));
  const faqGroups = [...CIRCLE_FAQ_GROUPS, { key: "more", label: "More questions" }];

  return (
    <>
      {/* A. Hero */}
      <section className="relative overflow-hidden pt-28 pb-16 lg:pt-40 lg:pb-24">
        <div className="shell grid items-center gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <Reveal>
              <Eyebrow className="flex items-center gap-3">
                <CircleMotif className="h-4 w-8 text-blue" />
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
            <CircleMotif className="pointer-events-none absolute -top-6 -right-2 h-16 w-32 text-blue/50 sm:-right-6" />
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

      {/* Designed for */}
      <section className="bg-paper py-16 lg:py-20">
        <div className="shell grid gap-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <Index n="01">Made for real life</Index>
            <p className="display mt-5 text-[clamp(1.8rem,1.4rem+1.4vw,2.6rem)]">
              Different weeks. <em>Different needs.</em> One membership.
            </p>
          </div>
          <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:col-span-7 lg:col-start-6 lg:pt-3">
            {CIRCLE_FOR.map((w, i) => (
              <Reveal as="li" key={w} delay={i * 60} className="flex items-start gap-3 border-b border-line pb-4 text-[1.02rem]">
                <span aria-hidden className="mt-2 h-2 w-2 shrink-0 rounded-full border border-blue" />
                {w}
              </Reveal>
            ))}
          </ul>
        </div>
      </section>

      {/* B. How it works */}
      <section id="how" className="scroll-mt-24 py-20 lg:py-32">
        <div className="shell">
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <Index n="02">How it works</Index>
              <h2 className="display mt-6 text-[clamp(2.2rem,1.5rem+2.2vw,3.5rem)]">
                Your month, <em>your way.</em>
              </h2>
              <p className="mt-6 max-w-md text-[1.05rem] text-ink-soft">Choose your monthly membership. We’ll add a little extra to your family wallet. You decide how, when and where to use it.</p>
            </div>
            <Reveal className="min-w-0 lg:col-span-7">
              <ContributionMerge priceCents={mid.priceCents} allocationCents={mid.allocationCents} />
            </Reveal>
          </div>
          <ol className="mt-16 grid gap-10 border-t border-line pt-10 md:grid-cols-3">
            {[
              { n: "01", title: "Choose your Circle", body: "Select the monthly contribution that makes sense for your family’s needs. Change it whenever life does." },
              { n: "02", title: "Receive a little extra", body: "On the 1st of each month, your family wallet is replenished with your contribution and complimentary credit from Yalla." },
              { n: "03", title: "Book care your way", body: "Use your balance across eligible programs, children and days throughout the month. Anything beyond it is 5% less." },
            ].map((s, i) => (
              <Reveal as="li" key={s.n} delay={i * 120}>
                <p className="font-serif text-[2.4rem] text-blue italic">{s.n}</p>
                <p className="display mt-3 text-[1.6rem]">{s.title}</p>
                <p className="mt-3 text-ink-soft">{s.body}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* C. Memberships */}
      <section id="memberships" className="scroll-mt-24 bg-sand/50 py-20 lg:py-32">
        <div className="shell">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div>
              <Index n="03">Memberships</Index>
              <h2 className="display mt-6 text-[clamp(2.2rem,1.5rem+2.2vw,3.5rem)]">
                What you pay, <em>and what you get.</em>
              </h2>
            </div>
            <p className="max-w-md text-ink-soft">Every membership is household-based, renews on the 1st and can be changed or cancelled online. No enrollment fees, no introductory pricing.</p>
          </div>
          <div className="mt-14 grid gap-6 lg:grid-cols-3">
            {tiers.map((t, i) => {
              const look = PLAN_LOOK[t.tier] ?? PLAN_LOOK["circle-500"];
              const featured = !!t.badge;
              return (
                <Reveal key={t.tier} delay={i * 120} className={`relative flex flex-col ${featured ? "bg-ink text-chalk" : "bg-paper"} px-7 pt-9 pb-8 sm:px-9`}>
                  {t.badge ? <span className="eyebrow absolute top-0 right-7 -translate-y-1/2 bg-blue px-3 py-1.5 text-[0.58rem] text-chalk">{t.badge}</span> : null}
                  <div className="flex items-center justify-between">
                    <h3 className="display text-[2rem]">{t.name}</h3>
                    <Mark name={look.mark} className={`h-8 w-auto ${featured ? "text-chalk/60" : "text-blue"}`} />
                  </div>
                  <p className="mt-6">
                    <span className="font-serif text-[2.8rem] leading-none">{usd(t.priceCents)}</span>
                    <span className={featured ? "text-chalk/70" : "text-ink-soft"}> / month</span>
                  </p>
                  <p className={`mt-2 text-[1.05rem] ${featured ? "text-chalk" : "text-ink"}`}>
                    <span className="font-medium">{usd(t.allocationCents)}</span> to spend every month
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
                    {["Shared household wallet", "Priority booking every week", "Spots set aside for Circle families", `${memberPercent}% off eligible bookings beyond your balance`, "Change, pause or cancel online"].map((b) => (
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
                      aria-label={`Join ${t.name}: ${usd(t.priceCents)} a month, ${usd(t.allocationCents)} to spend`}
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
            <Index n="04">One membership for the whole family</Index>
            <h2 className="display mt-6 text-[clamp(2.2rem,1.5rem+2.2vw,3.4rem)]">
              One wallet. <em>Every child.</em>
            </h2>
            <p className="mt-6 text-[1.05rem] text-ink-soft">
              Your balance belongs to your household, not to one child. Each reservation draws from the same wallet, whichever child it’s for, whatever the program and whichever day you
              choose. Program age ranges and requirements still apply.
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
            <p className="mt-6 text-[0.8rem] text-ink-soft">Today’s standard prices, {mid.name}. Flex is priced by your child’s age group.</p>
          </Reveal>
        </div>
      </section>

      {/* No fixed schedule */}
      <section className="bg-paper py-20 lg:py-28">
        <div className="shell grid gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <Index n="05">No fixed schedule</Index>
            <h2 className="display mt-6 text-[clamp(2.1rem,1.5rem+2vw,3.2rem)]">
              Care for the life you’re <em>actually living.</em>
            </h2>
            <p className="mt-6 text-ink-soft">There’s no weekly rhythm to commit to. Book what each week needs, and leave the rest.</p>
          </div>
          <Reveal className="min-w-0 lg:col-span-8">
            <FlexibleMonth
              tiles={[
                { week: 0, day: 2, label: "Full day", kind: "full" },
                { week: 1, day: 0, label: "Half day", kind: "half" },
                { week: 1, day: 3, label: "Half day", kind: "half" },
                { week: 2, day: 5, label: "Weekend Play", kind: "weekend" },
                { week: 3, day: 4, label: "Evening", kind: "evening" },
                { week: 3, day: 1, label: "Full day", kind: "full" },
              ]}
              notes={[
                "Week one: a full weekday to meet a deadline.",
                "Week two: two mornings for appointments and errands.",
                "Week three: Saturday at Weekend Play.",
                "Week four: a Friday evening out, and another weekday.",
              ]}
            />
          </Reveal>
        </div>
      </section>

      {/* D. What could your month look like? */}
      <section id="your-month" className="scroll-mt-24 py-20 lg:py-32">
        <div className="shell">
          <Index n="06">What could your month look like?</Index>
          <h2 className="display mt-6 max-w-3xl text-[clamp(2.2rem,1.5rem+2.2vw,3.5rem)]">
            See how far <em>a month can go.</em>
          </h2>
          <div className="mt-12">
            <MonthExplorer tiers={tiers} book={book} memberPercent={memberPercent} />
          </div>
        </div>
      </section>

      {/* E. Calculator */}
      <section id="calculator" className="scroll-mt-24 bg-mist py-20 lg:py-32">
        <div className="shell">
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-6">
              <Index n="07">Your numbers</Index>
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

      {/* F. Priority booking and designated availability */}
      <section id="priority" className="scroll-mt-24 py-20 lg:py-32">
        <div className="shell">
          <div className="grid gap-12 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-6">
              <Index n="08">Priority booking</Index>
              <h2 className="display mt-6 text-[clamp(2.4rem,1.6rem+2.6vw,4rem)]">
                Flexibility you can <em>count on.</em>
              </h2>
            </div>
            <div className="space-y-5 text-[1.05rem] text-ink-soft lg:col-span-6">
              <p>We know that life doesn’t always follow a predictable schedule. That’s why Yalla cohorts set aside dedicated space for Circle families on select days each week.</p>
              <p>
                Every {WEEKDAY[cfg.weekday]} evening, we release the upcoming week’s booking calendar, giving Circle families priority access to available reservations. Choose the days and
                experiences that work for your family that week.
              </p>
              <p>Some weeks you may need a full day to work. Other weeks, a few hours on Saturday or an evening to yourself may be exactly what you need.</p>
              <p className="font-serif text-[1.2rem] text-ink italic">With Yalla Circle, your childcare can look different every week.</p>
            </div>
          </div>
          <Reveal className="mt-16 border-t border-line pt-12">
            <ReleaseTimeline releaseLabel={releaseLabel} publicLabel={publicLabel} windowHours={cfg.windowHours} unusedHours={cfg.unusedReleaseHours} />
          </Reveal>
          <div className="mt-16 grid gap-10 bg-paper px-6 py-10 sm:px-10 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <p className="display text-[1.7rem]">Spots set aside, from real capacity.</p>
              <p className="mt-4 text-ink-soft">
                Circle spots are part of a cohort’s usual places, never extra children in the room. Circle families fill them first; any still free{" "}
                {cfg.unusedReleaseHours > 0 ? `${cfg.unusedReleaseHours} hours before the session` : "at the session"} open to every family.
              </p>
            </div>
            <Reveal className="min-w-0 lg:col-span-6 lg:col-start-7">
              <CohortSpots total={10} circle={3} />
            </Reveal>
          </div>
          <p className="mt-6 max-w-3xl text-[0.85rem] text-ink-soft">
            Designated spots increase your access to care; they don’t guarantee a particular date, time or cohort placement. Reservations are subject to availability, program age ranges and
            requirements, and same-day booking follows each program’s usual cut-off.
          </p>
        </div>
      </section>

      {/* G. What it can be used for */}
      <section id="eligible" className="scroll-mt-24 bg-paper py-20 lg:py-28">
        <div className="shell grid gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <Index n="09">What it’s for</Index>
            <h2 className="display mt-6 text-[clamp(2.1rem,1.5rem+2vw,3.2rem)]">
              Use it across <em>Yalla.</em>
            </h2>
            <p className="mt-6 text-ink-soft">Checkout always shows what your balance covers. Everything here can also be booked without a membership, at standard pricing.</p>
          </div>
          <div className="min-w-0 lg:col-span-8">
            <ul className="divide-y divide-line border-y border-line">
              {(services.length ? services : []).map((s) => {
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
                      </span>
                      <span className="flex items-center gap-4 text-[0.9rem] text-ink-soft">
                        {price}
                        <Arrow className="h-3 w-5 shrink-0 transition-transform group-hover:translate-x-1" />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="mt-6 text-[0.88rem] text-ink-soft">
              Select Yalla Happenings are marked “Circle accepted” when you book. Circle balance isn’t used for Club Yalla tuition, private offices, desks and space reservations, private events
              or in-home services. Every program’s age range, enrollment paperwork and parent-presence rules still apply.
            </p>
          </div>
        </div>
      </section>

      {/* H. Which Yalla offering is right for your family? */}
      <section id="compare" className="scroll-mt-24 py-20 lg:py-32">
        <div className="shell">
          <Index n="10">Finding your fit</Index>
          <h2 className="display mt-6 max-w-3xl text-[clamp(2.2rem,1.5rem+2.2vw,3.5rem)]">
            Which Yalla offering is <em>right for your family?</em>
          </h2>
          <div className="mt-12 grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
            {OFFERINGS.map((o) => (
              <Link key={o.name} href={o.href} className={`group flex flex-col p-7 transition-colors ${o.featured ? "bg-ink text-chalk" : "bg-chalk hover:bg-paper"}`}>
                <p className={`eyebrow text-[0.58rem] ${o.featured ? "text-chalk/70" : "text-ink-soft"}`}>{o.purpose}</p>
                <p className="display mt-4 text-[1.8rem]">{o.name}</p>
                <p className={`mt-4 flex-1 ${o.featured ? "text-chalk/85" : "text-ink-soft"}`}>
                  <span className={`block text-[0.76rem] ${o.featured ? "text-chalk/60" : "text-ink-soft"}`}>Best when</span>
                  {o.best}
                </p>
                <p className={`mt-6 border-t pt-4 text-[0.82rem] ${o.featured ? "border-chalk/20 text-chalk/75" : "border-line text-ink-soft"}`}>{o.how}</p>
              </Link>
            ))}
          </div>
          <p className="mt-8 max-w-3xl text-ink-soft">
            Club Yalla suits families who need the same days every week. Yalla Circle is for families whose needs change from week to week. And every eligible service can still be booked
            on its own, without a membership.
          </p>
        </div>
      </section>

      {/* I. FAQ and support */}
      <section id="faq" className="scroll-mt-24 border-t border-line bg-paper py-20 lg:py-28">
        <div className="shell grid gap-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4">
            <Index n="11">Questions</Index>
            <h2 className="display mt-6 text-[clamp(2.1rem,1.5rem+2vw,3.2rem)]">
              Everything you’d <em>want to know.</em>
            </h2>
            <p className="mt-6 text-ink-soft">
              Still wondering? Email{" "}
              <a href="mailto:membership@yallaspacesd.com" className="text-ink underline underline-offset-4">
                membership@yallaspacesd.com
              </a>{" "}
              and we’ll help you choose.
            </p>
          </div>
          <div className="min-w-0 lg:col-span-8">
            <CircleFaq groups={faqGroups} items={faqs} />
          </div>
        </div>
      </section>

      <CtaBand
        title={
          <>
            A little more room <em>in your week.</em>
          </>
        }
        body="Join online in a few minutes. Your wallet is ready as soon as your first payment goes through."
        primary={{ href: "/circle/join", label: "Join the Circle" }}
        secondary={{ href: "#memberships", label: "Explore Memberships" }}
      />
    </>
  );
}
