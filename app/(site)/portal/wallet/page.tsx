import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Mark } from "@/components/brand/Mark";
import { OfferChoice } from "@/components/portal/OfferChoice";
import { PromoExpiryNotice } from "@/components/portal/PromoExpiryNotice";
import { getDb, isDbConfigured } from "@/lib/db";
import { getPolicy } from "@/lib/ops/settings";
import { familyOffers, bonusFor } from "@/lib/ops/yalla-cancellations";
import { allocationsWithUse, CASH_REDEMPTION_LIMIT_CENTS, cashRedeemable, PROMO_POLICY, SOURCE_LABEL, walletActivity, walletSummary } from "@/lib/circle/wallet";
import { ELIGIBLE_LABEL } from "@/lib/booking/balance-eligibility";
import { PORTAL_OPEN_PREVIEW } from "@/lib/portal-preview";
import { fmtDate, todayLA, localDateOf } from "@/lib/time";
import { getGuardian } from "../session";
import { requestCashAction } from "./actions";

export const metadata: Metadata = { title: "Yalla Wallet", robots: { index: false } };
export const dynamic = "force-dynamic";

const usd = (c: number) => `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ENTRY: Record<string, string> = {
  allocation: "Circle balance added",
  credit: "Credit added",
  booking_debit: "Used for a booking",
  booking_refund: "Returned from a cancellation",
  returned_to_wallet: "Returned to your Yalla Wallet",
  adjustment: "Correction by Yalla",
  expiration: "Promotional credit expired",
  expiration_reversal: "Restored by Yalla",
  payment_reversal: "Membership payment refunded",
  cash_redemption: "Paid out in cash",
};

/** The family's Yalla Wallet (every family has one) and, separately, any Circle balance. */
export default async function WalletPage({ searchParams }: { searchParams: Promise<{ chosen?: string; cash?: string }> }) {
  const sp = await searchParams;
  const g = isDbConfigured() ? await getGuardian() : null;
  if (!g) {
    if (!PORTAL_OPEN_PREVIEW) redirect("/portal?signin=1&next=/portal/wallet");
    redirect("/portal");
  }
  const db = getDb();
  const cutoffHours = await getPolicy(db, "booking.creditCutoffHours");
  const today = todayLA();
  const [wallet, allocations, activity, offers, cash] = await Promise.all([walletSummary(db, g.familyId), allocationsWithUse(db, g.familyId), walletActivity(db, g.familyId, 40), familyOffers(db, g.familyId), cashRedeemable(db, g.familyId)]);
  const credits = allocations
    .filter((a) => a.account === "wallet" && a.leftCents > 0 && !(a.expiryPolicy === PROMO_POLICY && a.expiresOn && a.expiresOn < today))
    .sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999") || a.createdAt.getTime() - b.createdAt.getTime());
  const pending = offers.filter((o) => o.status === "pending");
  const decided = offers.filter((o) => o.status !== "pending").slice(0, 5);
  const hasPass = wallet.passCents > 0 || allocations.some((a) => a.account === "play_pass");

  return (
    <div className="pt-28 pb-24 lg:pt-36">
      <div className="shell">
        <Link href="/portal/home" className="eyebrow text-ink-soft hover:text-ink">
          ← Family Portal
        </Link>
        <div className="mt-6 flex items-center gap-3">
          <Mark name="sun" className="h-7 w-auto text-blue" />
          <h1 className="display text-[clamp(2.4rem,1.8rem+2.4vw,4rem)]">
            Yalla <em>Wallet.</em>
          </h1>
        </div>
        <p className="mt-5 max-w-2xl text-ink-soft">
          Every Yalla family has a Wallet. It holds credit from cancelled bookings, refunds taken as credit and adjustments, and you can choose to apply it at checkout for {ELIGIBLE_LABEL}. It
          can’t be used for Yalla Flex or Club Yalla. It’s separate from a Circle membership.
        </p>

        {sp.chosen ? (
          <p role="status" className="mt-8 border-l-2 border-blue/50 pl-4 text-[0.95rem] text-blue">
            {sp.chosen === "credit" ? "Done. Your credit, including the thank-you bonus, is in your Yalla Wallet." : "Done. Your refund is on its way to your original payment method. We process refunds within 7 business days; when it appears depends on your bank or card issuer."}
          </p>
        ) : null}
        {sp.cash ? (
          <p role="status" className="mt-8 border-l-2 border-blue/50 pl-4 text-[0.95rem] text-blue">
            {sp.cash === "requested" ? "Thanks. We’ve received your request and will be in touch to pay out your balance." : "We couldn’t send that request. Please email hello@yallaspacesd.com and we’ll help."}
          </p>
        ) : null}

        <div className="mt-8">
          <PromoExpiryNotice expiries={wallet.promoExpiries} walletCents={wallet.creditCents} today={today} />
        </div>

        {pending.length ? (
          <section className="mt-10 space-y-4" aria-labelledby="choose-title">
            <h2 id="choose-title" className="eyebrow text-ink-soft">
              We cancelled. How would you like your money back?
            </h2>
            {pending.map((o) => (
              <div key={o.id} className="border border-blue/30 bg-blue/[0.04] p-6 lg:p-8">
                <p className="display text-[1.4rem] leading-snug">{o.description}</p>
                <p className="mt-2 text-[0.92rem] text-ink-soft">
                  We’re sorry we had to cancel this. Reason: {o.reason}. You paid {usd(o.amountCents)}.
                </p>
                <OfferChoice
                  offerId={o.id}
                  creditLabel={`Yalla Wallet credit of ${usd(o.amountCents + bonusFor(o.amountCents, o.bonusPercent))}`}
                  creditDetail={`The full ${usd(o.amountCents)} plus ${o.bonusPercent}% as a thank-you for your flexibility, for ${ELIGIBLE_LABEL}. It doesn’t expire.`}
                  refundLabel={`A full refund of ${usd(o.amountCents)}`}
                  refundDetail="Back to your original payment method, processed within 7 business days."
                />
              </div>
            ))}
          </section>
        ) : null}

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          <div className="bg-mist p-8 lg:col-span-2">
            <p className="eyebrow text-[0.62rem] text-ink-soft">Yalla Wallet balance</p>
            <p className="display mt-3 text-[clamp(2.6rem,2rem+2vw,3.6rem)]">{usd(wallet.creditCents)}</p>
            <dl className="mt-6 grid gap-4 text-[0.92rem] sm:grid-cols-2">
              <div>
                <dt className="text-ink-soft">Paid and returned value</dt>
                <dd className="font-serif text-[1.3rem]">{usd(Math.max(0, wallet.creditCents - wallet.walletPromoCents))}</dd>
                <dd className="text-[0.8rem] text-ink-soft">Doesn’t expire.</dd>
              </div>
              {wallet.walletPromoCents ? (
                <div>
                  <dt className="text-ink-soft">Promotional credit</dt>
                  <dd className="font-serif text-[1.3rem]">{usd(wallet.walletPromoCents)}</dd>
                  <dd className="text-[0.8rem] text-ink-soft">Expires after 24 months without Wallet use (dates below).</dd>
                </div>
              ) : null}
            </dl>
            {wallet.reservedCents ? <p className="mt-4 text-[0.85rem] text-ink-soft">{usd(wallet.reservedCents)} is set aside for a booking you’re checking out.</p> : null}
            <Link href="/book" className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-6 text-[0.88rem] text-chalk hover:bg-blue">
              Book Camp Yalla or a Yalla Happening
            </Link>
          </div>
          <div className="border border-line bg-paper p-7">
            <p className="eyebrow text-[0.6rem] text-ink-soft">Your credits</p>
            {credits.length ? (
              <ul className="mt-4 divide-y divide-line">
                {credits.map((c) => (
                  <li key={c.id} className="py-2.5 text-[0.9rem]">
                    <div className="flex items-baseline justify-between gap-4">
                      <span>
                        {usd(c.leftCents)}
                        {c.leftCents !== c.amountCents ? <span className="text-ink-soft"> of {usd(c.amountCents)}</span> : null}
                      </span>
                      <span className="text-right text-[0.8rem] text-ink-soft">
                        {c.expiryPolicy === PROMO_POLICY && c.expiresOn ? <strong className="font-medium text-oxblood">EXPIRES {fmtDate(c.expiresOn, "MMM d, yyyy").toUpperCase()}</strong> : "Doesn’t expire"}
                      </span>
                    </div>
                    <span className="text-[0.78rem] text-ink-soft">{SOURCE_LABEL[c.source] ?? "Credit"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-[0.88rem] text-ink-soft">No credits right now. When you cancel a reservation at least {cutoffHours} hours ahead, what you paid comes back here.</p>
            )}
            <p className="mt-5 text-[0.78rem] text-ink-soft">
              Credits are nontransferable and stay here whether or not you have a Circle membership. No fees, ever.{" "}
              <Link href="/policies#yalla-wallet" className="underline underline-offset-4 hover:text-blue">
                Wallet policy
              </Link>
            </p>
          </div>
        </div>

        {hasPass ? (
          <section className="mt-6 border border-line bg-paper p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <p className="eyebrow text-[0.6rem] text-ink-soft">Circle balance (separate from your Wallet)</p>
                <p className="display mt-2 text-[2rem]">{usd(wallet.passCents)}</p>
                <p className="mt-1 text-[0.85rem] text-ink-soft">Purchased membership value for {ELIGIBLE_LABEL}. It never expires, even if you cancel your membership, and it’s spent oldest first.</p>
              </div>
              <Link href="/portal/circle" className="text-[0.9rem] underline underline-offset-4 hover:text-blue">
                My Circle
              </Link>
            </div>
          </section>
        ) : null}

        {cash > 0 && cash < CASH_REDEMPTION_LIMIT_CENTS ? (
          <section className="mt-6 border border-line bg-paper p-7 text-[0.92rem]">
            <p className="font-medium">Your paid balance is under {usd(CASH_REDEMPTION_LIMIT_CENTS)}, so you can take it as cash.</p>
            <p className="mt-1 text-ink-soft">
              California law lets you redeem a covered balance under {usd(CASH_REDEMPTION_LIMIT_CENTS)} for cash ({usd(cash)} here; promotional credit isn’t included).{" "}
              <a href="https://law.justia.com/codes/california/code-civ/division-3/part-4/title-1-4a/section-1749-5-d-1/" className="underline underline-offset-4 hover:text-blue" target="_blank" rel="noreferrer">
                Civil Code § 1749.5
              </a>
            </p>
            <form action={requestCashAction} className="mt-4">
              <button className="inline-flex h-11 items-center rounded-full border border-ink/25 px-6 text-[0.88rem] hover:border-ink">Request my balance in cash</button>
            </form>
          </section>
        ) : null}

        {decided.length ? (
          <section className="mt-12">
            <h2 className="eyebrow text-ink-soft">Cancellations by Yalla</h2>
            <ul className="mt-4 divide-y divide-line border-y border-line text-[0.9rem]">
              {decided.map((o) => (
                <li key={o.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3">
                  <span>{o.description}</span>
                  <span className="text-ink-soft">{o.status === "credited" ? `Credit of ${usd(o.creditedCents ?? 0)}` : `Refund of ${usd(o.refundedCents ?? o.amountCents)}`}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="mt-12">
          <h2 className="eyebrow text-ink-soft">Activity</h2>
          {activity.length ? (
            <ul className="mt-4 divide-y divide-line border-y border-line text-[0.9rem]">
              {activity.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3">
                  <span>
                    <span className="mr-2 rounded-full bg-ink/[0.06] px-2 py-0.5 text-[0.7rem] tracking-wide text-ink-soft uppercase">{e.account === "play_pass" ? "Circle" : "Wallet"}</span>
                    {ENTRY[e.kind] ?? e.kind}
                    {e.note ? <span className="text-ink-soft"> · {e.note}</span> : null}
                  </span>
                  <span className={`tabular-nums ${e.amountCents > 0 ? "text-blue" : ""}`}>
                    {e.amountCents > 0 ? "+" : ""}
                    {usd(e.amountCents)}
                    <span className="ml-3 text-[0.78rem] text-ink-soft">{fmtDate(localDateOf(e.createdAt), "MMM d")}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-[0.9rem] text-ink-soft">Nothing yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
