import { hasPriority } from "@/lib/circle/priority";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChangePlanForm, PassButton, PauseForm, type TierOption } from "@/components/circle/PassForms";
import { changeOptions } from "@/lib/circle/changes";
import { billingPortalAction } from "@/app/(site)/circle/actions";
import { getDb, isDbConfigured } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { programs } from "@/lib/db/schema";
import { circleBreakdown } from "@/lib/circle/wallet";
import { upcomingReleases } from "@/lib/circle/release";
import { eligibleServicesLabel } from "@/lib/circle/catalog";
import { memberDiscountPercent } from "@/lib/circle/savings";
import { whenLabel } from "@/lib/circle/priority";
import { familyPortalData } from "@/lib/ops/public-booking";
import { CircleMark } from "@/components/circle/graphics";
import { familyPlayPass, offeredPlans } from "@/lib/circle/membership";
import { PORTAL_OPEN_PREVIEW } from "@/lib/portal-preview";
import { addDaysISO, fmtDate, todayLA, localDateOf } from "@/lib/time";
import { getGuardian } from "../session";

export const metadata: Metadata = { title: "My Circle", robots: { index: false } };
export const dynamic = "force-dynamic";

const usd = (c: number) => `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Every ledger movement in plain words (which account is said beside it). */
const ENTRY: Record<string, string> = {
  allocation: "Added to your Circle balance",
  credit: "Added to your Yalla Wallet",
  booking_debit: "Used for a booking",
  booking_refund: "Returned from a cancellation",
  adjustment: "Adjusted by Yalla",
  expiration: "Promotional credit expired",
  expiration_reversal: "Expired credit restored",
  payment_reversal: "Membership payment refunded",
  cash_redemption: "Paid out to you",
};
const STATUS: Record<string, string> = { active: "Active", past_due: "Payment needed", pending: "Setting up", canceled: "Ended" };

export default async function MyPlayPass({ searchParams }: { searchParams: Promise<{ portal?: string }> }) {
  const sp = await searchParams;
  const g = isDbConfigured() ? await getGuardian() : null;
  if (!g) {
    if (!PORTAL_OPEN_PREVIEW) redirect("/portal?signin=1&next=/portal/circle");
    return (
      <Shell>
        <p className="max-w-xl text-ink-soft">Sign in to see your family’s Circle membership. (The open portal preview uses a sample family without one.)</p>
        <Link href="/portal?signin=1&next=/portal/circle" className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-6 text-[0.88rem] text-chalk hover:bg-blue">
          Sign in
        </Link>
      </Shell>
    );
  }
  const db = getDb();
  const { sub, plan, nextPlan, wallet, activity, charges } = await familyPlayPass(db, g.familyId);
  const parts = await circleBreakdown(db, g.familyId);
  const portal = await familyPortalData(db, g);
  const releases = (await upcomingReleases(db, 3)).map((r) => ({ ...r, label: `${fmtDate(r.weekStart, "MMM d")} – ${fmtDate(r.weekEnd, "MMM d")}` }));
  const weeklyPrograms = (await db.select({ name: programs.name, slug: programs.slug }).from(programs).where(and(eq(programs.weeklyRelease, true), eq(programs.status, "published")))).filter((p) => hasPriority(p.slug)).map((p) => p.name);
  const eligibleLabel = await eligibleServicesLabel(db);
  const memberPercent = await memberDiscountPercent(db);
  const canViewBilling = g.canViewBilling;
  const plans = await offeredPlans(db);
  const live = sub && (sub.status === "active" || sub.status === "past_due");
  const endsOn = sub?.nextRenewalOn ? fmtDate(sub.nextRenewalOn, "MMMM d") : null;
  const opts = live ? await changeOptions(db, sub!) : null;
  const pausedNow = !!(sub?.pauseStartsOn && sub.resumeOn && sub.pauseStartsOn <= addDaysISO(sub.resumeOn, -1) && sub.pauseAppliedAt);
  const tierOptions: TierOption[] = opts
    ? plans.map((p) => {
        const up = opts.upgrades.find((u) => u.plan.id === p.id);
        const down = opts.downgrades.find((d) => d.plan.id === p.id);
        return {
          tier: p.tier,
          label: `${p.name} · ${usd(p.priceCents).replace(".00", "")}`,
          kind: up ? "upgrade" : down ? "downgrade" : "current",
          detail: up
            ? `Upgrades right away: ${usd(up.chargeCents)} now for the rest of this month, and ${usd(up.allocationCents)} more in Yalla credit. ${usd(p.priceCents)} a month from the 1st.`
            : down
              ? `${p.name} starts at your next renewal, ${fmtDate(down.startsOn, "MMMM d")}: ${usd(p.priceCents)} a month with ${usd(p.allocationCents)} in monthly Yalla credit.`
              : "",
        } satisfies TierOption;
      })
    : [];

  return (
    <Shell>
      {sp.portal === "unavailable" ? (
        <p role="status" className="mb-6 border-l-2 border-oxblood/40 pl-4 text-[0.9rem] text-oxblood">
          Card updates open in Stripe’s secure page once live payments are switched on. Nothing has changed.
        </p>
      ) : null}
      {sub?.status === "past_due" ? (
        <div className="mb-8 border border-oxblood/30 bg-oxblood/[0.04] p-5 text-[0.92rem] text-oxblood">
          Your last Circle payment didn’t go through{sub.lastFailureReason ? ` (${sub.lastFailureReason})` : ""}. We’ll retry automatically. Updating your card now keeps
          your membership going. Your current balance isn’t affected, and you can keep booking with it.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Balance */}
        <div className="bg-mist p-8 lg:col-span-2">
          <p className="eyebrow text-[0.62rem] text-ink-soft">Your Circle membership</p>
          <p className="display mt-3 text-[2rem]">{plan && live ? plan.name : sub?.status === "pending" ? "Setting up your membership" : "No active membership"}</p>
          <p className="mt-6 text-[0.8rem] tracking-[0.12em] text-ink-soft uppercase">Circle balance</p>
          <p className="display text-[clamp(2.6rem,2rem+2vw,3.6rem)]">{usd(wallet.passCents)}</p>
          <dl className="mt-5 grid max-w-xl grid-cols-2 gap-x-6 gap-y-3 border-t border-ink/10 pt-4 text-[0.88rem] sm:grid-cols-4">
            {[
              ["Complimentary credit", parts.complimentaryCents, wallet.circleBonusExpiries.length ? `Use by ${fmtDate(wallet.circleBonusExpiries[0].expiresOn, "MMMM d")}` : "Used first"],
              ["From your membership", parts.purchasedCents, "Never expires"],
              ["Returned credit", parts.returnedCents, "Yalla Wallet"],
              ["Other credit", parts.otherCents, "Yalla Wallet"],
            ].map(([k, v, n]) => (
              <div key={k as string}>
                <dt className="text-[0.74rem] text-ink-soft">{k}</dt>
                <dd className="font-serif text-[1.2rem] tabular-nums">{usd(v as number)}</dd>
                <dd className="text-[0.7rem] text-ink-soft">{n}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-[0.85rem] text-ink-soft">
            Total available: <strong className="font-medium text-ink">{usd(wallet.availableCents)}</strong>. Your Circle balance can be used for {eligibleLabel}, for any of your children.
          </p>
          {wallet.creditCents ? (
            <p className="text-[0.85rem] text-ink-soft">
              Your Yalla Wallet is separate: {usd(wallet.creditCents)}.{" "}
              <Link href="/portal/wallet" className="underline underline-offset-4 hover:text-blue">
                See your Yalla Wallet
              </Link>
            </p>
          ) : null}
          {wallet.reservedCents ? <p className="text-[0.85rem] text-ink-soft">{usd(wallet.reservedCents)} set aside for a booking you’re checking out</p> : null}
          {wallet.balanceCents < 0 ? <p className="mt-2 text-[0.85rem] text-oxblood">Your balance is below zero after a refunded payment. We’ll be in touch.</p> : null}
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href={`/book?date=${releases.find((r) => r.open)?.weekStart ?? todayLA()}`} className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-[0.88rem] text-chalk hover:bg-blue">
              Plan my week
            </Link>
            {!live ? (
              <Link href="/circle" className="inline-flex h-11 items-center rounded-full border border-ink/25 px-6 text-[0.88rem] hover:border-ink">
                Choose a Circle membership
              </Link>
            ) : null}
          </div>
        </div>

        {/* Membership facts */}
        <dl className="divide-y divide-line border-y border-line text-[0.92rem] lg:self-start">
          {[
            [
              "Status",
              sub
                ? live && sub.cancelEffectiveOn
                  ? `Active until ${fmtDate(sub.cancelEffectiveOn, "MMMM d")}`
                  : live && pausedNow
                    ? `Paused until ${fmtDate(addDaysISO(sub.resumeOn!, -1), "MMMM d")}`
                    : (STATUS[sub.status] ?? sub.status)
                : "—",
            ],
            ["Monthly membership", plan && live ? usd(plan.priceCents) : "—"],
            ["Complimentary credit", plan && live ? `+${usd(plan.allocationCents - plan.priceCents)} a month` : "—"],
            ["Monthly Yalla credit", plan && live ? usd(plan.allocationCents) : "—"],
            ["Next renewal", live && endsOn && !(sub!.cancelEffectiveOn && sub!.cancelEffectiveOn < sub!.nextRenewalOn!) ? `${endsOn}${nextPlan && !sub!.downgradeEffectiveOn ? ` · ${nextPlan.name}, ${usd(nextPlan.priceCents)}` : ""}${sub!.cancelEffectiveOn && sub!.finalChargeCents ? ` · final ${usd(sub!.finalChargeCents)}` : ""}` : "—"],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-3">
              <dt className="text-ink-soft">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Your Circle at a glance */}
      <div className="mt-14 grid gap-10 border-t border-line pt-10 md:grid-cols-2 lg:grid-cols-4">
        <section>
          <p className="display text-[1.4rem]">Coming up</p>
          {portal.upcoming.length ? (
            <ul className="mt-4 space-y-3 text-[0.9rem]">
              {portal.upcoming.slice(0, 5).map((b) => (
                <li key={b.itemId}>
                  <span className="block">{b.title}</span>
                  <span className="text-[0.78rem] text-ink-soft">
                    {b.child ? `${b.child} · ` : ""}
                    {fmtDate(b.localDate, "EEE, MMM d")}
                    {b.dayLabel ? ` · ${b.dayLabel.toLowerCase()}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-[0.9rem] text-ink-soft">No reservations yet.</p>
          )}
          <Link href="/portal/home?tab=bookings" className="mt-4 inline-block text-[0.82rem] text-blue underline-offset-4 hover:underline">
            All reservations →
          </Link>
        </section>
        <section>
          <p className="display text-[1.4rem]">Who it covers</p>
          <ul className="mt-4 space-y-2 text-[0.9rem]">
            {portal.children.map((c) => (
              <li key={c.id} className="flex items-baseline justify-between gap-3">
                <span>{c.preferredName || c.firstName}</span>
                <span className="text-[0.78rem] text-ink-soft">{c.cohort ?? fmtDate(c.birthDate, "MMM yyyy")}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[0.78rem] text-ink-soft">Every child on your family account shares the balance. Program ages and forms still apply.</p>
          <Link href="/portal/home?tab=children" className="mt-3 inline-block text-[0.82rem] text-blue underline-offset-4 hover:underline">
            Add a child →
          </Link>
        </section>
        <section>
          <p className="display flex items-center gap-2 text-[1.4rem]">
            <CircleMark className="h-5 w-5" /> Priority Flex booking
          </p>
          {weeklyPrograms.length ? (
            <ul className="mt-4 space-y-3 text-[0.88rem]">
              {releases.map((r) => (
                <li key={r.weekStart}>
                  <span className="block">Yalla Flex · week of {r.label}</span>
                  <span className="text-[0.78rem] text-ink-soft">
                    {r.open ? (r.public ? "Open to everyone" : `Open to you now · everyone ${whenLabel(r.publicOpensAt)}`) : `Opens to you ${whenLabel(r.memberOpensAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-[0.88rem] text-ink-soft">Priority Flex booking starts soon. We’ll email you when the first week opens to Circle families.</p>
          )}
          <p className="mt-3 text-[0.78rem] text-ink-soft">We’ll email you each week as soon as the next week of Yalla Flex opens to Circle families.</p>
        </section>
        <section>
          <p className="display text-[1.4rem]">Your benefits</p>
          <ul className="mt-4 space-y-2 text-[0.88rem]">
            {[
              plan && live ? `${usd(plan.allocationCents - plan.priceCents)} complimentary credit every month` : "Complimentary credit every month",
              "One wallet for all your children",
              `${memberPercent}% off everything beyond your balance`,
              "Priority Yalla Flex booking",
            ].map((b) => (
              <li key={b} className="flex gap-2">
                <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue" />
                {b}
              </li>
            ))}
          </ul>
          {live && sub?.status !== "active" ? <p className="mt-3 text-[0.78rem] text-oxblood">The member saving and priority Flex booking resume when your payment is confirmed.</p> : null}
        </section>
      </div>

      {/* Manage */}
      {live && opts ? (
        <section className="mt-14 border-t border-line pt-10">
          {sub!.cancelEffectiveOn || sub!.pauseStartsOn || (nextPlan && sub!.downgradeEffectiveOn) ? (
            <div className="mb-10 space-y-4">
              {sub!.cancelEffectiveOn ? (
                <div className="flex flex-wrap items-center justify-between gap-4 border border-line bg-paper p-5 text-[0.92rem]">
                  <p className="max-w-xl">
                    Your Circle membership ends on <strong className="font-medium">{fmtDate(sub!.cancelEffectiveOn, "EEEE, MMMM d")}</strong>.
                    {sub!.finalChargeCents ? ` Your final payment of ${usd(sub!.finalChargeCents)}, prorated for the last days of your notice, is on ${fmtDate(sub!.cancelEffectiveOn.slice(0, 8) + "01", "MMMM d")}.` : " There are no further charges."} Your Circle balance stays yours.
                  </p>
                  {sub!.cancelEffectiveOn >= todayLA() ? <PassButton kind="undoCancel" label="Keep my Circle" /> : null}
                </div>
              ) : null}
              {sub!.pauseStartsOn && sub!.resumeOn ? (
                <div className="flex flex-wrap items-center justify-between gap-4 border border-line bg-paper p-5 text-[0.92rem]">
                  <p className="max-w-xl">
                    Paused {fmtDate(sub!.pauseStartsOn, "MMMM d")} through {fmtDate(addDaysISO(sub!.resumeOn, -1), "MMMM d")}. It reactivates on {fmtDate(sub!.resumeOn, "MMMM d")}, when the rest of that month is charged. To end it instead, cancel below anytime before then and it won’t reactivate.
                  </p>
                  {!pausedNow ? <PassButton kind="undoPause" label="Cancel the pause" /> : null}
                </div>
              ) : null}
              {nextPlan && sub!.downgradeEffectiveOn ? (
                <p className="border border-line bg-paper p-5 text-[0.92rem]">
                  Changing to {nextPlan.name} at your next renewal ({usd(nextPlan.priceCents)} a month from the first renewal on or after {fmtDate(sub!.downgradeEffectiveOn, "MMMM d")}). Choose {plan!.name} below to keep your current membership.
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="display text-[1.4rem]">Change your membership</p>
              <p className="mt-1 text-[0.85rem] text-ink-soft">Upgrade anytime, right away. Downgrades start at your next renewal.</p>
              <div className="mt-5">
                <ChangePlanForm current={plan!.tier} options={tierOptions} />
              </div>
            </div>
            <div>
              <p className="display text-[1.4rem]">Pause</p>
              <p className="mt-1 text-[0.85rem] text-ink-soft">Up to 60 days in a row, with 30 days’ notice. No renewals while paused; it reactivates automatically.</p>
              <div className="mt-5">{sub!.pauseStartsOn || sub!.cancelEffectiveOn ? <p className="text-[0.85rem] text-ink-soft">{sub!.pauseStartsOn ? "You have a pause scheduled." : "Not available while your membership is set to end."}</p> : <PauseForm earliest={opts.pause.earliestStart} maxDays={opts.pause.maxDays} />}</div>
            </div>
            <div>
              <p className="display text-[1.4rem]">Cancel</p>
              <p className="mt-1 text-[0.85rem] text-ink-soft">
                {opts.cancel.immediate
                  ? `Cancel online anytime. Automatic renewal stops right away, with no further charges, and your Circle membership stays active through ${fmtDate(opts.cancel.endOn, "MMMM d")}.`
                  : opts.cancel.final
                    ? `Cancel online anytime with ${opts.cancel.noticeDays} days’ notice. If you cancel today, your Circle membership stays active through ${fmtDate(opts.cancel.endOn, "MMMM d")}, with a prorated final payment of ${usd(opts.cancel.final.chargeCents)} on ${fmtDate(opts.cancel.endOn.slice(0, 8) + "01", "MMMM d")} for the last ${opts.cancel.final.days} days.`
                    : `Cancel online anytime with ${opts.cancel.noticeDays} days’ notice. If you cancel today, your Circle membership stays active through ${fmtDate(opts.cancel.endOn, "MMMM d")}, and there are no further charges.`}{" "}
                Your Circle balance stays yours and doesn’t expire.
              </p>
              <div className="mt-5">
                {sub!.cancelEffectiveOn ? (
                  <p className="text-[0.85rem] text-ink-soft">Cancelled{sub!.cancelRequestedAt ? ` on ${fmtDate(sub!.cancelRequestedAt.toISOString().slice(0, 10), "MMMM d")}` : ""}. Active through {fmtDate(sub!.cancelEffectiveOn, "MMMM d")}.</p>
                ) : (
                  <PassButton
                    kind="cancel"
                    label="End my Circle membership"
                    confirmText={
                      opts.cancel.immediate
                        ? `End your Circle membership? Automatic renewal stops now and you won’t be charged again. It stays active through ${fmtDate(opts.cancel.endOn, "MMMM d")}, and your Circle balance stays yours.`
                        : `End your Circle membership with ${opts.cancel.noticeDays} days’ notice? It stays active through ${fmtDate(opts.cancel.endOn, "MMMM d")}${opts.cancel.final ? `, with a final payment of ${usd(opts.cancel.final.chargeCents)} on ${fmtDate(opts.cancel.endOn.slice(0, 8) + "01", "MMMM d")}` : ", with no further charges"}. Your Circle balance stays yours.`
                    }
                  />
                )}
              </div>
            </div>
            <div>
              <p className="display text-[1.4rem]">Payment method</p>
              <p className="mt-1 text-[0.85rem] text-ink-soft">Update your card and see receipts on Stripe’s secure page.</p>
              <form action={billingPortalAction} className="mt-5">
                <button className="inline-flex h-12 items-center rounded-full border border-ink/25 px-7 text-[0.9rem] hover:border-ink">Update payment method</button>
              </form>
            </div>
          </div>
          <p className="mt-8 text-[0.8rem] text-ink-soft">
            See{" "}
            <Link href="/policies#membership-changes" className="underline underline-offset-4 hover:text-blue">
              upgrades, downgrades and pauses
            </Link>{" "}
            and{" "}
            <Link href="/policies#canceling-a-membership" className="underline underline-offset-4 hover:text-blue">
              canceling a membership
            </Link>
            .
          </p>
        </section>
      ) : null}

      <div className="mt-14 grid gap-12 lg:grid-cols-2">
        {/* Wallet activity */}
        <section>
          <p className="display text-[1.5rem]">Transaction history</p>
          <p className="mt-1 text-[0.82rem] text-ink-soft">Everything added to, used from, returned to or adjusted in your balances.</p>
          {activity.length ? (
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {activity.map((e) => (
                <li key={e.id} className="flex items-baseline justify-between gap-4 py-3 text-[0.9rem]">
                  <span>
                    {ENTRY[e.kind] ?? "Balance change"}
                    <span className="block text-[0.78rem] text-ink-soft">
                      {e.account === "wallet" ? "Yalla Wallet" : "Circle balance"}
                      {e.note ? ` · ${e.note}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className={e.amountCents > 0 ? "text-blue" : ""}>{e.amountCents > 0 ? `+${usd(e.amountCents)}` : usd(e.amountCents)}</span>
                    <span className="block text-[0.72rem] text-ink-soft">{fmtDate(localDateOf(e.createdAt), "MMM d")}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-ink-soft">Nothing yet.</p>
          )}
        </section>

        {/* Billing history */}
        <section>
          <p className="display text-[1.5rem]">Membership payments</p>
          {charges.length ? (
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {charges.map((c) => (
                <li key={c.id} className="flex items-baseline justify-between gap-4 py-3 text-[0.9rem]">
                  <span>
                    {c.reason === "initial" ? "First month" : c.reason === "renewal" ? "Monthly renewal" : c.reason === "upgrade" ? "Upgrade" : c.reason === "resume" ? "Back from your pause" : "Payment"}
                    <span className="block text-[0.78rem] text-ink-soft">{fmtDate(localDateOf(c.createdAt), "MMM d, yyyy")}</span>
                  </span>
                  <span className="text-right">
                    {usd(c.amountCents)}
                    <span className={`block text-[0.72rem] ${c.status === "failed" ? "text-oxblood" : "text-ink-soft"}`}>
                      {c.status === "paid" ? "Paid" : c.status === "pending" ? "Processing" : c.status === "failed" ? "Didn’t go through" : c.status === "refunded" ? `Refunded ${usd(c.refundedCents)}` : "Disputed"}
                    </span>
                    {["paid", "refunded", "disputed"].includes(c.status) && canViewBilling ? (
                      <a href={`/portal/circle/receipts/${c.id}/pdf`} className="block text-[0.72rem] text-ink underline decoration-blue/40 underline-offset-4 hover:text-blue">
                        Download PDF
                      </a>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-ink-soft">No payments yet.</p>
          )}
          {canViewBilling ? (
            <p className="mt-4 text-[0.85rem] text-ink-soft">
              Payments for bookings, camps, extras and workspace are on your{" "}
              <Link href="/portal/home?tab=payments" className="text-ink underline decoration-blue/40 underline-offset-4 hover:text-blue">
                Payments tab
              </Link>
              , each with its own invoice PDF.
            </p>
          ) : null}
        </section>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-28 pb-24 lg:pt-36">
      <div className="shell">
        <Link href="/portal/home" className="eyebrow text-ink-soft hover:text-ink">
          ← Family Portal
        </Link>
        <div className="mt-6 flex items-center gap-3">
          <CircleMark className="h-9 w-9" />
          <h1 className="display text-[clamp(2.4rem,1.8rem+2.4vw,4rem)]">
            My <em>Circle.</em>
          </h1>
        </div>
        <div className="mt-10">{children}</div>
      </div>
    </div>
  );
}
