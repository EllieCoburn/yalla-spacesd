import type { Metadata } from "next";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { CircleMark } from "@/components/circle/graphics";
import { ConfirmPass, GuestPass } from "@/components/circle/PassForms";
import { Arrow } from "@/components/ui/primitives";
import { billingTerms, PLAN_LOOK } from "@/content/circle";
import { ContributionBar } from "@/components/circle/graphics";
import { eligibleServicesLabel } from "@/lib/circle/catalog";
import { getDb, isDbConfigured } from "@/lib/db";
import { playPassPlans } from "@/lib/db/schema";
import { circleStartDate, openSubscription, proration } from "@/lib/circle/membership";
import { addDaysISO, fmtDate } from "@/lib/time";
import { getGuardian } from "../../portal/session";

export const metadata: Metadata = { title: "Join Yalla Circle", robots: { index: false } };
export const dynamic = "force-dynamic";

/** What a Circle membership includes, as shown at checkout. Every line is a current membership feature. */
const INCLUDES = [
  "One shared membership for your entire family.",
  "Flexible spending across Yalla Flex, Camp Yalla, Yalla Happenings, and reservable spaces.",
  "Exclusive priority Yalla Flex booking every Friday evening.",
  "Dedicated Yalla Flex availability for Circle families each week.",
  "An additional 5% off eligible bookings beyond your monthly balance.",
  "The flexibility to cancel anytime with 14 days’ notice.",
];

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ plan?: string; cancelled?: string; declined?: string }> }) {
  const sp = await searchParams;
  if (!isDbConfigured())
    return (
      <section className="shell pt-40 pb-32 text-center">
        <h1 className="display text-[2.4rem]">Yalla Circle open soon.</h1>
      </section>
    );
  const db = getDb();
  const plans = (await db.select().from(playPassPlans).where(eq(playPassPlans.active, true)).orderBy(playPassPlans.sortOrder)).filter((p) => p.tier.startsWith("circle-"));
  const plan = plans.find((p) => p.tier === sp.plan) ?? plans.find((p) => p.tier === "circle-500") ?? plans[0];
  if (!plan)
    return (
      <section className="shell pt-40 pb-32 text-center">
        <h1 className="display text-[2.4rem]">Yalla Circle opens soon.</h1>
      </section>
    );
  const eligible = await eligibleServicesLabel(db);
  const g = await getGuardian();
  const existing = g ? await openSubscription(db, g.familyId) : null;
  const today = circleStartDate();
  const p = proration(plan, today);
  const renewal = fmtDate(p.nextRenewalOn, "EEEE, MMMM d");
  const look = PLAN_LOOK[plan.tier] ?? PLAN_LOOK["circle-500"];
  const bonus = plan.allocationCents - plan.priceCents;
  const firstBonus = p.allocationCents - p.chargeCents;
  const month = fmtDate(today, "MMMM");
  const lastDay = addDaysISO(p.nextRenewalOn, -1);
  const terms = billingTerms({ name: plan.name, price: usd(plan.priceCents), allocation: usd(plan.allocationCents), today: usd(p.chargeCents), firstBalance: usd(p.allocationCents), renewal, eligible });
  const buy = `Join Yalla Circle — ${usd(p.chargeCents)}`;
  const next = `/circle/join?plan=${plan.tier}`;

  return (
    <section className="pt-32 pb-28 lg:pt-40">
      <div className="shell">
        <Link href="/circle" className="eyebrow inline-flex items-center gap-3 text-ink-soft hover:text-ink">
          <Arrow className="h-3 w-4 rotate-180" /> Yalla Circle
        </Link>
        <div className="mt-10 grid gap-12 lg:grid-cols-12">
          {/* What you're choosing */}
          <div className="lg:col-span-5">
            <div className={`rounded-t-[12rem] ${look.bg} px-8 pt-14 pb-10 text-center`}>
              <CircleMark className="mx-auto h-14 w-14" />
              <h1 className="display mt-6 text-[2.6rem]">{plan.name}</h1>
              <p className="mt-2 text-ink-soft">Yalla Circle{plan.badge ? ` · ${plan.badge}` : ""}</p>
              <p className="mt-6 font-serif text-[1.5rem]">
                {usd(plan.priceCents)}
                <span className="text-[1rem] text-ink-soft">/month</span>
              </p>
              <p className="mx-auto mt-3 max-w-xs text-[0.98rem] leading-snug">
                Enjoy {usd(plan.allocationCents)} in monthly Yalla credit, including a {usd(bonus)} monthly membership bonus.
              </p>
              <div className="mx-auto mt-6 max-w-xs text-left">
                <ContributionBar priceCents={plan.priceCents} allocationCents={plan.allocationCents} size="sm" />
              </div>
            </div>
            <div className="mt-8">
              <h2 className="display text-[1.4rem]">Your membership includes</h2>
              <ul className="mt-4 space-y-2.5 text-[0.95rem] text-ink-soft">
                {INCLUDES.map((b) => (
                  <li key={b} className="flex gap-3">
                    <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue" />
                    {b}
                  </li>
                ))}
              </ul>
              <p className="mt-5 inline-flex items-center gap-2.5 rounded-full bg-mist px-4 py-2 text-[0.88rem] text-ink">
                <svg viewBox="0 0 16 16" aria-hidden className="h-3.5 w-3.5 text-blue" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 8.5 6.5 12 13 4.5" />
                </svg>
                No long-term commitment.
              </p>
            </div>
            <p className="eyebrow mt-10 text-center text-[0.6rem] text-ink-soft">Choose your membership</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2" role="group" aria-label="Choose your membership">
              {plans.map((o) => (
                <Link
                  key={o.tier}
                  href={`/circle/join?plan=${o.tier}`}
                  aria-current={o.tier === plan.tier ? "true" : undefined}
                  className={`rounded-full border px-4 py-1.5 text-[0.82rem] ${o.tier === plan.tier ? "border-ink bg-ink text-chalk" : "border-ink/20 hover:border-ink"}`}
                >
                  {o.name}
                </Link>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 lg:col-start-7">
            {sp.cancelled || sp.declined ? (
              <p role="status" className="mb-6 border-l-2 border-oxblood/40 pl-4 text-[0.9rem] text-oxblood">
                {sp.declined ? "That card didn’t go through, and nothing was charged. You can try again below." : "Payment wasn’t completed, and nothing was charged."}
              </p>
            ) : null}

            {/* The numbers, before anything is agreed */}
            <h2 className="display text-[1.8rem]">Your membership summary</h2>
            <dl className="mt-5">
              <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 rounded-2xl bg-ink px-6 py-5 text-chalk">
                <dt className="text-[1.02rem]">Due today</dt>
                <dd className="text-right font-serif text-[2rem] leading-none tabular-nums">{usd(p.chargeCents)}</dd>
                <dd className="col-span-2 mt-2 text-[0.85rem] text-chalk/75">
                  {p.full ? `Your first month of ${plan.name}.` : `Your first month is prorated for the remainder of ${month}.`}
                </dd>
              </div>
              <div className="divide-y divide-line border-b border-line">
                <div className="grid grid-cols-[1fr_auto] gap-x-6 py-4">
                  <dt>Available credit today</dt>
                  <dd className="text-right font-serif text-[1.35rem] tabular-nums">{usd(p.allocationCents)}</dd>
                  <dd className="col-span-2 text-[0.85rem] text-ink-soft">Includes {usd(firstBonus)} in complimentary Yalla credit, available through {fmtDate(lastDay, "MMMM d")}.</dd>
                </div>
                <div className="grid grid-cols-[1fr_auto] gap-x-6 py-4">
                  <dt>Monthly membership beginning {renewal}</dt>
                  <dd className="text-right font-serif text-[1.35rem] tabular-nums">{usd(plan.priceCents)}</dd>
                  <dd className="col-span-2 text-[0.85rem] text-ink-soft">You’ll receive {usd(plan.allocationCents)} in Yalla credit on the first of each month. The {usd(bonus)} complimentary portion is available through the end of that month.</dd>
                </div>
              </div>
            </dl>

            <div className="mt-10">
              {existing && existing.status !== "pending" ? (
                <div className="bg-paper p-7">
                  <p className="display text-[1.6rem]">Your family already has a Circle membership.</p>
                  <p className="mt-2 text-ink-soft">You can change or cancel your membership in My Circle. Cancellation takes 14 days’ notice.</p>
                  <Link href="/portal/circle" className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-6 text-[0.88rem] text-chalk hover:bg-blue">
                    Go to My Circle
                  </Link>
                </div>
              ) : g ? (
                <div>
                  <p className="display text-[1.6rem]">Welcome back, {g.firstName}.</p>
                  <p className="mt-2 mb-6 text-ink-soft">Your Circle membership will be added to your family account.</p>
                  <div>
                    <ConfirmPass tier={plan.tier} label={buy} terms={terms} />
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line px-6 py-5">
                    <p className="text-[0.95rem]">Already have a Yalla account?</p>
                    <Link href={`/portal?next=${encodeURIComponent(next)}`} className="inline-flex h-10 items-center rounded-full border border-ink/25 px-5 text-[0.85rem] hover:border-ink">
                      Sign in here
                    </Link>
                  </div>
                  <div className="bg-paper p-7">
                    <p className="display text-[1.8rem]">Let’s get you started.</p>
                    <p className="mt-2 mb-8 text-ink-soft">
                      We’re so glad you’re joining us! Create your family account below to manage your membership, explore upcoming programs, and book your time at Yalla.
                    </p>
                    <GuestPass tier={plan.tier} label={buy} terms={terms} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
