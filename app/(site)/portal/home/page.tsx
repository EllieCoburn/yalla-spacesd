import type { Metadata } from "next";
import Link from "next/link";
import { PromoExpiryNotice } from "@/components/portal/PromoExpiryNotice";
import { redirect } from "next/navigation";
import { Mark } from "@/components/brand/Mark";
import { CancelForm, CareForm, ResendConfirmationForm, SignForm } from "@/components/portal/PortalForms";
import { ResourceHub } from "@/components/portal/ResourceHub";
import { getDb, isDbConfigured } from "@/lib/db";
import { familyPortalData } from "@/lib/ops/public-booking";
import { familySignedCopies } from "@/lib/ops/forms";
import { walletSummary } from "@/lib/circle/wallet";
import { PORTAL_OPEN_PREVIEW, previewGuardian, samplePortalData } from "@/lib/portal-preview";
import { ageLabel, fmtDate, fmtTime, todayLA } from "@/lib/time";
import { payInvoiceAction, signOutAction } from "../actions";
import { getPolicy } from "@/lib/ops/settings";
import { familyCampLists, familyFlexLists } from "@/lib/ops/what-to-bring";
import { ensureCheckinCode } from "@/lib/ops/checkin";
import { familyTodayFeeds } from "@/lib/ops/day-feed";
import { FeedTimeline } from "@/components/feed/FeedTimeline";
import { FeedRefresh, FeedReply } from "@/components/portal/FeedReply";
import { getGuardian } from "../session";

export const metadata: Metadata = { title: "Family Portal", robots: { index: false } };
export const dynamic = "force-dynamic";

const usd = (c: number) => `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toFixed(2)}`;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STATE_LABEL: Record<string, string> = { complete: "Complete", missing: "Needed", unsigned: "Needs signature", expired: "Expired — please renew", needs_resign: "Updated — please sign again" };

export default async function PortalHome({ searchParams }: { searchParams: Promise<{ tab?: string; signed?: string; welcome?: string; paid?: string; payError?: string; cancelled?: string }> }) {
  const g = isDbConfigured() ? await getGuardian() : null;
  if (!g && !PORTAL_OPEN_PREVIEW) {
    // Signed-out visitors always go to sign-in (there is no sample portal once it's locked).
    redirect("/portal");
  }
  // Open preview: no one is signed in, so show a made-up sample family instead of real records.
  const preview = !g;
  const who = g ?? previewGuardian;
  const { tab = "overview", signed, welcome, paid, payError, cancelled } = await searchParams;
  // Straight after a cancellation: what happened to the money, from the cancellation's own record.
  const cancelledNote = g && cancelled && tab === "bookings" ? await cancellationNotice(getDb(), g.familyId, cancelled) : null;
  const data = g ? await familyPortalData(getDb(), g) : samplePortalData();
  const outstanding = data.forms.filter((f) => f.state !== "complete");
  const signedCopies = g && tab === "forms" ? await familySignedCopies(getDb(), g) : [];
  // Yalla Wallet and Circle are separate accounts, shown separately.
  const balances = g ? await walletSummary(getDb(), g.familyId) : null;
  const walletBalance = balances?.creditCents ?? 0;
  const passBalance = balances?.passCents ?? 0;
  const today = todayLA();
  const cutoffHours = isDbConfigured() ? await getPolicy(getDb(), "booking.creditCutoffHours") : 24;
  // Children with upcoming Flex days get a what-to-bring list (private, in the portal only).
  const flexLists = g ? await familyFlexLists(getDb(), g.familyId, today) : [];
  const campLists = g ? await familyCampLists(getDb(), g.familyId, today) : [];
  const checkinCode = g ? await ensureCheckinCode(getDb(), g.familyId) : null;
  // On a day a child is at Yalla, their day feed shows on the Overview; the next day it's gone from here.
  const feeds = g && tab === "overview" ? await familyTodayFeeds(getDb(), g.familyId) : [];
  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "children", label: "Children" },
    { key: "bookings", label: "Bookings" },
    { key: "memberships", label: "Memberships" },
    { key: "wallet", label: "Yalla Wallet", href: "/portal/wallet" },
    { key: "forms", label: "Forms", count: outstanding.length },
    ...(data.billing ? [{ key: "payments", label: "Payments" }] : []),
    { key: "spaces", label: "Book a Space", href: "/portal/spaces" },
    // Packing lists are there from the moment a Flex or camp booking is confirmed.
    ...(flexLists.length || campLists.length ? [{ key: "bring", label: "What to bring", href: "/portal/what-to-bring" }] : []),
  ];
  // Guides and policies (parking, illness policy and more) live in the resource hub below, not here.

  const bookingList = (items: typeof data.upcoming, cancellable: boolean) =>
    items.length === 0 ? (
      <p className="mt-6 text-ink-soft">Nothing here yet.</p>
    ) : (
      <ul className="mt-6 divide-y divide-line">
        {items.map((b) => (
          <li key={b.itemId} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-4 py-4">
            <span className="text-center leading-none">
              <span className="eyebrow block text-[0.55rem] text-ink-soft">{fmtDate(b.localDate, "MMM")}</span>
              <span className="display mt-1 block text-[1.8rem]">{fmtDate(b.localDate, "d")}</span>
            </span>
            <span>
              <span className="block">{b.title}</span>
              <span className="text-[0.8rem] text-ink-soft">
                {b.child ? `${b.child} · ` : ""}
                {fmtDate(b.localDate, "EEE")} {fmtTime(b.startsAt)} – {fmtTime(b.endsAt)}
                {b.dayLabel ? ` (${b.dayLabel.toLowerCase()})` : ""} · {b.reference}
              </span>
              {cancellable && b.itemStatus === "confirmed" ? <span className="block text-[0.75rem] text-ink-soft">{b.cancelNote}</span> : null}
              {b.itemStatus === "confirmed" && b.bookingStatus === "confirmed" && new Date(b.endsAt) > new Date() ? (
                <Link href={`/portal/extras/${b.localDate}`} className="mt-1 inline-block text-[0.78rem] text-blue underline-offset-4 hover:underline">
                  Add coworking &amp; extras →
                </Link>
              ) : null}
            </span>
            {b.itemStatus === "cancelled" ? (
              <span className="eyebrow text-[0.55rem] text-ink-soft">Cancelled</span>
            ) : cancellable && b.canCancel ? (
              <CancelForm itemId={b.itemId} label={`${b.title} on ${fmtDate(b.localDate)}`} credit={b.creditOnCancel} />
            ) : (
              <span className="eyebrow text-[0.55rem] text-ink-soft">{b.bookingStatus === "confirmed" ? "Confirmed" : b.bookingStatus === "requested" ? "Awaiting approval" : b.bookingStatus.replace("_", " ")}</span>
            )}
          </li>
        ))}
      </ul>
    );

  return (
    <div className="pt-28 pb-24 lg:pt-36">
      <div className="shell">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="eyebrow text-ink-soft">Family Portal · {data.children.length ? who.familyName : ""}</p>
            <h1 className="display mt-5 text-[clamp(2.4rem,1.8rem+2.4vw,4rem)]">
              Good to see you, <em>{who.firstName}.</em>
            </h1>
          </div>
          <div className="flex items-center gap-4">
            {walletBalance > 0 ? (
              <Link href="/portal/wallet" className="text-right text-[0.85rem] leading-tight hover:text-blue">
                <span className="block text-[0.62rem] tracking-[0.12em] text-ink-soft uppercase">Yalla Wallet</span>
                {usd(walletBalance)}
              </Link>
            ) : null}
            {passBalance > 0 ? (
              <Link href="/portal/circle" className="text-right text-[0.85rem] leading-tight hover:text-blue">
                <span className="block text-[0.62rem] tracking-[0.12em] text-ink-soft uppercase">Circle balance</span>
                {usd(passBalance)}
              </Link>
            ) : null}
            <Link href="/book" className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-[0.88rem] text-chalk hover:bg-blue">
              Book care
            </Link>
            <Link href="/portal/account" className="text-[0.85rem] text-ink-soft underline-offset-4 hover:text-ink hover:underline">
              Account
            </Link>
            {preview ? null : (
              <form action={signOutAction}>
                <button className="text-[0.85rem] text-ink-soft underline-offset-4 hover:text-ink hover:underline">Sign out</button>
              </form>
            )}
          </div>
        </div>

        {balances?.promoExpiries.length ? (
          <div className="mt-8">
            <PromoExpiryNotice expiries={balances.promoExpiries} walletCents={balances.creditCents} today={today} />
          </div>
        ) : null}

        {preview ? (
          <p className="mt-8 max-w-2xl border-l-2 border-oxblood/40 pl-4 text-[0.82rem] text-oxblood">
            Preview with a made-up sample family, open to anyone while the portal is being built. Buttons here don’t change anything. Families who sign in see only their own details.
          </p>
        ) : null}

        {g && welcome ? (
          <div className="mt-8 rounded-3xl bg-blue p-6 text-chalk sm:p-8">
            <p className="display text-[1.6rem] leading-tight">{welcome === "confirmed" ? "Thank you, your email is confirmed." : "Welcome to your Family Portal!"}</p>
            <p className="mt-2 max-w-2xl text-[0.95rem] text-chalk/85">
              {welcome === "booking" ? "Your booking is below. " : welcome === "playpass" ? "Your Circle membership is active and ready to spend. " : ""}
              {outstanding.length
                ? `There ${outstanding.length === 1 ? "is 1 form" : `are ${outstanding.length} forms`} to finish before your child’s first day, and the Family Handbook and our resources are always here for you.`
                : "Your bookings, forms, and the Family Handbook and resources are all here for you."}
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {outstanding.length ? (
                <Link href="/portal/home?tab=forms" className="inline-flex h-11 items-center rounded-full bg-chalk px-6 text-[0.88rem] text-ink hover:bg-sand">
                  Finish my forms
                </Link>
              ) : null}
              <Link href="/portal/handbook" className="inline-flex h-11 items-center rounded-full border border-chalk/40 px-6 text-[0.88rem] hover:border-chalk">
                Family Handbook
              </Link>
            </div>
          </div>
        ) : null}
        {g && (!g.emailVerified || !g.hasPassword) ? (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {!g.emailVerified ? (
              <div className="rounded-2xl border border-line bg-paper p-5">
                <p className="text-[0.95rem]">
                  <strong className="font-medium">Please confirm your email.</strong> We sent a link to {g.email}. Nothing here waits on it, but it lets you sign in again anytime.
                </p>
                <div className="mt-2">
                  <ResendConfirmationForm />
                </div>
              </div>
            ) : null}
            {!g.hasPassword ? (
              <div className="rounded-2xl border border-line bg-paper p-5">
                <p className="text-[0.95rem]">
                  <strong className="font-medium">Choose a password</strong> so you can sign in with your email and password next time.
                </p>
                <Link href="/portal/account" className="mt-2 inline-block text-[0.88rem] text-ink underline underline-offset-4 hover:text-blue">
                  Set a password
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        <nav aria-label="Portal sections" className="no-scrollbar -mx-[clamp(1.25rem,4vw,3.5rem)] mt-10 flex gap-8 overflow-x-auto border-b border-line px-[clamp(1.25rem,4vw,3.5rem)] md:mx-0 md:px-0">
          {tabs.map((t) => (
            <Link key={t.key} href={"href" in t && t.href ? t.href : `/portal/home?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={`relative shrink-0 pb-4 text-[0.92rem] ${tab === t.key ? "text-ink" : "text-ink-soft hover:text-ink"}`}>
              {t.label}
              {"count" in t && t.count ? <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-oxblood px-1.5 text-[0.65rem] text-chalk">{t.count}</span> : null}
              {tab === t.key ? <span className="absolute inset-x-0 -bottom-px h-[2px] bg-blue" /> : null}
            </Link>
          ))}
        </nav>

        <div className="mt-10">
          {tab === "overview" ? (
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="border border-line bg-paper p-7 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <p className="display text-[1.6rem]">Coming up</p>
                  <Link href="/portal/home?tab=bookings" className="text-[0.85rem] text-blue underline-offset-4 hover:underline">
                    All bookings
                  </Link>
                </div>
                {bookingList(data.upcoming.slice(0, 4), false)}
                {flexLists.length ? (
                  <Link href="/portal/what-to-bring" className="mt-5 flex items-center justify-between gap-4 border border-blue/30 bg-blue/[0.04] px-5 py-4 transition-colors hover:border-blue">
                    <span>
                      <span className="block text-[0.98rem] text-ink">What to bring for Yalla Flex</span>
                      <span className="block text-[0.82rem] text-ink-soft">
                        {flexLists.map((k) => `${k.name} · ${k.cohort}`).join(", ")}
                      </span>
                    </span>
                    <span aria-hidden className="text-blue">→</span>
                  </Link>
                ) : null}
                {campLists.length ? (
                  <Link href="/portal/what-to-bring#camp" className="mt-3 flex items-center justify-between gap-4 border border-blue/30 bg-blue/[0.04] px-5 py-4 transition-colors hover:border-blue">
                    <span>
                      <span className="block text-[0.98rem] text-ink">What to bring for Camp Yalla</span>
                      <span className="block text-[0.82rem] text-ink-soft">
                        {campLists.map((k) => `${k.name} · ${k.group}`).join(", ")}
                      </span>
                    </span>
                    <span aria-hidden className="text-blue">→</span>
                  </Link>
                ) : null}
                {checkinCode ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-4 border border-line bg-paper px-5 py-4">
                    <span>
                      <span className="block text-[0.98rem] text-ink">Your family’s check-in code</span>
                      <span className="block max-w-md text-[0.82rem] text-ink-soft">
                        Enter it at the kiosk in our lobby to check in and out for camp, weekend sessions and Happenings. Yalla Flex and Club Yalla check in with Brightwheel.
                      </span>
                    </span>
                    <span className="display text-[2rem] tracking-[0.18em] text-blue" aria-label={`Check-in code ${checkinCode.split("").join(" ")}`}>
                      {checkinCode}
                    </span>
                  </div>
                ) : null}
                {feeds.length ? (
                  <section aria-labelledby="today-feed" className="mt-8 border-t border-line pt-7">
                    <FeedRefresh />
                    <p id="today-feed" className="display text-[1.6rem]">
                      Today at <em>Yalla</em>
                    </p>
                    <div className="mt-6 space-y-10">
                      {feeds.map((f) => (
                        <div key={f.childId}>
                          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4">
                            <p className="text-[1.15rem] text-ink">{f.name}’s day</p>
                            {f.sessions.length ? (
                              <p className="text-[0.82rem] text-ink-soft">
                                {f.sessions.map((x) => `${x.program} · ${fmtTime(x.startsAt)}–${fmtTime(x.endsAt)}`).join(" · ")}
                              </p>
                            ) : null}
                          </div>
                          <FeedTimeline entries={f.entries} photoBase="/portal/feed-photo/" empty={`The team will share photos, meals, naps and more about ${f.name}’s day here.`} />
                          <FeedReply childId={f.childId} childName={f.name} />
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
                {data.memberships.length ? (
                  <div className="mt-6 border-t border-line pt-5">
                    <p className="eyebrow text-[0.6rem] text-ink-soft">Club Yalla</p>
                    <ul className="mt-2 space-y-1 text-[0.92rem]">
                      {data.memberships.map((m) => (
                        <li key={m.id}>
                          {m.child}: {m.weekdays.map((d) => WEEKDAY[d]).join(", ")} · {m.dayLength === "half" ? "half days" : "full days"}
                          {m.status === "upcoming" ? ` · starts ${fmtDate(m.startsOn)}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-col gap-6">
                <div className={`p-7 ${outstanding.length ? "bg-blue text-chalk" : "border border-line bg-paper"}`}>
                  <Mark name="dotsun" className="h-10 w-auto" />
                  <p className="display mt-6 text-[1.5rem]">{outstanding.length ? `${outstanding.length} form${outstanding.length === 1 ? "" : "s"} need attention` : "Paperwork is complete"}</p>
                  {outstanding.length ? (
                    <Link href="/portal/home?tab=forms" className="mt-5 inline-block text-[0.85rem] underline underline-offset-4">
                      Review forms
                    </Link>
                  ) : null}
                </div>
                <Link href="/portal/spaces" className="group border border-line bg-paper p-7 transition-colors hover:border-ink/40">
                  <p className="eyebrow text-[0.6rem] text-ink-soft">Book a Space</p>
                  <p className="display mt-3 text-[1.4rem]">Your workspace, when you need it.</p>
                  <p className="mt-2 text-[0.88rem] text-ink-soft">Find a quiet corner, take a call, or settle in for a productive day.</p>
                  <span className="mt-4 inline-block text-[0.85rem] text-blue underline-offset-4 group-hover:underline">Find a space</span>
                </Link>
                <div className="border border-line bg-paper p-7">
                  <p className="eyebrow text-[0.6rem] text-ink-soft">Your children</p>
                  <ul className="mt-4 space-y-3">
                    {data.children.map((c) => (
                      <li key={c.id} className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-t-full bg-mist font-serif text-blue">{(c.preferredName || c.firstName)[0]}</span>
                        <span>
                          <span className="block">{c.preferredName || c.firstName}</span>
                          <span className="text-[0.8rem] text-ink-soft">
                            {ageLabel(c.birthDate, today)}
                            {c.cohort ? ` · ${c.cohort}` : ""}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : tab === "memberships" ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="border border-line bg-paper p-7">
                <p className="eyebrow text-[0.6rem] text-ink-soft">Club Yalla</p>
                {data.memberships.length ? (
                  <ul className="mt-4 divide-y divide-line">
                    {data.memberships.map((m) => (
                      <li key={m.id} className="py-3">
                        <p className="display text-[1.25rem]">{m.child}</p>
                        <p className="mt-1 text-[0.9rem] text-ink-soft">
                          {m.weekdays.map((d) => WEEKDAY[d]).join(", ")} · {m.dayLength === "half" ? "half days" : "full days"}
                          {m.status === "upcoming" ? ` · starts ${fmtDate(m.startsOn)}` : m.status === "ended" ? " · ended" : ""}
                          {m.endsOn && m.status !== "ended" ? ` · until ${fmtDate(m.endsOn)}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <p className="display mt-3 text-[1.4rem]">Weekday childcare and coworking.</p>
                    <p className="mt-2 text-[0.88rem] text-ink-soft">Consistent days each week with a small cohort and familiar caregivers, while you work onsite.</p>
                    <Link href="/club-yalla" className="mt-4 inline-block text-[0.85rem] text-blue underline-offset-4 hover:underline">
                      About Club Yalla
                    </Link>
                  </>
                )}
              </div>
              <Link href="/portal/circle" className="group border border-line bg-paper p-7 transition-colors hover:border-ink/40">
                <p className="eyebrow text-[0.6rem] text-ink-soft">Yalla Circle</p>
                <p className="display mt-3 text-[1.4rem]">My Circle</p>
                <p className="mt-2 text-[0.88rem] text-ink-soft">Your family wallet, priority booking, transaction history, and changing, pausing or cancelling your membership.</p>
                <span className="mt-4 inline-block text-[0.85rem] text-blue underline-offset-4 group-hover:underline">Open My Circle</span>
              </Link>
            </div>
          ) : tab === "children" ? (
            <div className="grid gap-6 md:grid-cols-2">
              {data.children.map((c) => (
                <div key={c.id} className="border border-line bg-paper p-7">
                  <p className="display text-[1.7rem]">
                    {c.preferredName || c.firstName} {c.lastName}
                  </p>
                  <p className="mt-1 text-[0.88rem] text-ink-soft">
                    Born {fmtDate(c.birthDate, "MMMM d, yyyy")} · {ageLabel(c.birthDate, today)}
                    {c.cohort ? ` · ${c.cohort}` : ""}
                  </p>
                  {c.care ? (
                    <>
                      <CareForm childId={c.id} care={c.care} />
                      {c.care.updatedAt ? <p className="mt-3 text-[0.75rem] text-ink-soft">Last updated {new Date(c.care.updatedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium" })}</p> : null}
                    </>
                  ) : (
                    <p className="mt-5 text-[0.85rem] text-ink-soft">Care and medical details are visible to guardians with access to them. Ask your family’s primary guardian.</p>
                  )}
                </div>
              ))}
              <div className="flex min-h-48 flex-col items-center justify-center border border-dashed border-ink/25 p-7 text-center text-[0.9rem] text-ink-soft">
                Adding a child? Include them in your next booking, or let Yalla know.
              </div>
            </div>
          ) : tab === "bookings" ? (
            <div className="grid gap-6 lg:grid-cols-2">
              {cancelledNote ? (
                <p role="status" className="border-l-2 border-blue/50 pl-4 text-[0.92rem] text-blue lg:col-span-2">
                  {cancelledNote}
                </p>
              ) : null}
              <div className="border border-line bg-paper p-7">
                <p className="display text-[1.6rem]">Upcoming</p>
                {bookingList(data.upcoming, true)}
                {flexLists.length || campLists.length ? (
                  <Link href="/portal/what-to-bring" className="mt-5 flex items-center justify-between gap-4 border border-blue/30 bg-blue/[0.04] px-5 py-4 transition-colors hover:border-blue">
                    <span>
                      <span className="block text-[0.98rem] text-ink">What to bring</span>
                      <span className="block text-[0.82rem] text-ink-soft">
                        {[...flexLists.map((k) => `${k.name} · Yalla Flex`), ...campLists.map((k) => `${k.name} · Camp Yalla`)].join(", ")}
                      </span>
                    </span>
                    <span aria-hidden className="text-blue">→</span>
                  </Link>
                ) : null}
                <p className="mt-6 text-[0.78rem] text-ink-soft">Cancel at least {cutoffHours} hours ahead and what you paid returns to your Yalla Wallet as credit. Club Yalla days are managed with the Yalla team.</p>
              </div>
              <div className="border border-line bg-paper p-7">
                <p className="display text-[1.6rem]">Past & cancelled</p>
                {bookingList(data.past, false)}
              </div>
            </div>
          ) : tab === "forms" ? (
            <>
            {signed ? (
              <p role="status" className="mb-6 border-l-2 border-blue/50 pl-4 text-[0.92rem] text-blue">
                Thank you. Your form is signed and saved.
              </p>
            ) : null}
            {data.forms.length === 0 ? (
              <p className="text-ink-soft">No forms are required right now.</p>
            ) : (
              <ul className="space-y-4">
                {data.forms.map((f) => (
                  <li key={`${f.templateId}:${f.childId ?? "family"}`} className="border border-line bg-paper p-6">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <span>
                        <span className="display block text-[1.25rem]">{f.title}</span>
                        <span className="text-[0.8rem] text-ink-soft">{f.forChild ? `For ${f.forChild}` : "For your family"}</span>
                      </span>
                      <span className={`eyebrow text-[0.6rem] ${f.state === "complete" ? "text-ink-soft" : "text-oxblood"}`}>{STATE_LABEL[f.state] ?? f.state}</span>
                    </div>
                    {f.state !== "complete" ? (
                      f.completableOnline ? (
                        <Link href={`/portal/forms/${f.templateId}${f.childId ? `?child=${f.childId}` : ""}`} className="mt-4 inline-flex h-11 items-center rounded-full bg-ink px-6 text-[0.88rem] text-chalk hover:bg-blue">
                          {f.requiresSignature ? "Complete and sign" : "Complete form"}
                        </Link>
                      ) : (
                        <p className="mt-3 text-[0.85rem] text-ink-soft">This one needs a document. Please send it to Yalla and we’ll add it to your file.</p>
                      )
                    ) : f.signedAt ? (
                      <p className="mt-2 text-[0.8rem] text-ink-soft">
                        Completed {new Date(f.signedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium" })}
                        {f.completableOnline ? (
                          <>
                            {" · "}
                            <Link href={`/portal/forms/${f.templateId}${f.childId ? `?child=${f.childId}` : ""}`} className="underline underline-offset-4 hover:text-ink">
                              Update
                            </Link>
                          </>
                        ) : null}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {signedCopies.length ? (
              <div className="mt-10">
                <p className="display text-[1.6rem]">Signed copies</p>
                <p className="mt-1 text-[0.85rem] text-ink-soft">Your signed agreements and forms, exactly as you signed them.</p>
                <ul className="mt-5 divide-y divide-line border-y border-line">
                  {signedCopies.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-3 py-4">
                      <span>
                        <span className="block">{c.title}</span>
                        <span className="text-[0.8rem] text-ink-soft">
                          {c.childName ? `For ${c.childName} · ` : ""}
                          {c.bookingReference ? `Booking ${c.bookingReference} · ` : ""}
                          Signed {new Date(c.signedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium" })}
                        </span>
                      </span>
                      <Link href={`/portal/forms/signed/${c.id}`} className="text-[0.88rem] text-ink underline underline-offset-4 hover:text-blue">
                        View signed copy
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            </>
          ) : tab === "payments" && data.billing ? (
            <div className="border border-line bg-paper p-7">
              {paid ? (
                <p role="status" className="mb-6 border-l-2 border-blue/50 pl-4 text-[0.92rem] text-blue">
                  Invoice {paid.slice(0, 40)} is paid in full from your Yalla Wallet. Thank you.
                </p>
              ) : null}
              {payError ? (
                <p role="alert" className="mb-6 border-l-2 border-oxblood/60 pl-4 text-[0.92rem] text-oxblood">
                  {payError.slice(0, 300)}
                </p>
              ) : null}
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <p className="eyebrow text-[0.6rem] text-ink-soft">Outstanding</p>
                  <p className="display mt-2 text-[2.2rem]">{usd(data.billing.outstandingCents)}</p>
                </div>
                <div>
                  <p className="eyebrow text-[0.6rem] text-ink-soft">Yalla Wallet</p>
                  <p className="display mt-2 text-[2.2rem]">{usd(walletBalance + data.billing.creditCents)}</p>
                  {passBalance ? <p className="mt-1 text-[0.82rem] text-ink-soft">Circle balance (separate): {usd(passBalance)}</p> : null}
                </div>
              </div>
              <ul className="mt-8 divide-y divide-line border-y border-line">
                {data.billing.invoices.map((i) => (
                  <li key={i.id} className="grid gap-2 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
                    <span>
                      <span className="block">{i.description ?? i.number}</span>
                      <span className="text-[0.8rem] text-ink-soft">
                        {i.number} · {new Date(i.issuedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium" })}
                      </span>
                    </span>
                    <span className="text-[0.88rem] sm:text-right">
                      Total {usd(i.totalCents)} · Paid {usd(i.paidCents)}
                      {i.refundedCents ? ` · Refunded ${usd(i.refundedCents)}` : ""}
                      {i.returnedCents ? ` · Returned to Yalla Wallet ${usd(i.returnedCents)}` : ""}
                      <span className={`block text-[0.8rem] ${i.balanceCents > 0 && i.status === "open" ? "text-oxblood" : "text-ink-soft"}`}>
                        {i.status === "void" ? "Void" : i.balanceCents > 0 ? `Balance ${usd(i.balanceCents)}` : "Paid in full"}
                      </span>
                      {i.status === "open" && i.balanceCents > 0 && !preview ? (
                        <form action={payInvoiceAction} className="my-2">
                          <input type="hidden" name="invoiceId" value={i.id} />
                          <button type="submit" className="h-10 rounded-full bg-ink px-5 text-[0.85rem] text-chalk hover:bg-blue">
                            Pay {usd(i.balanceCents)}
                          </button>
                        </form>
                      ) : null}
                      <a href={`/portal/invoices/${i.id}/pdf`} className="mt-1 inline-block text-[0.8rem] text-ink underline decoration-blue/40 underline-offset-4 hover:text-blue">
                        Download PDF
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[0.78rem] text-ink-soft">When you pay a balance, anything in your Yalla Wallet is applied first and the rest goes to your card. Questions about an invoice? Reply to any Yalla email or speak with the team.</p>
            </div>
          ) : (
            <p className="text-ink-soft">Choose a section above.</p>
          )}
        </div>

        <div className="mt-20 border-t border-line pt-10">
          <ResourceHub limit={4} />
        </div>
      </div>
    </div>
  );
}

/** The family's own summary of a cancellation they just made (only their own family's records). */
async function cancellationNotice(db: ReturnType<typeof getDb>, familyId: string, itemId: string) {
  const { bookingReconciliations } = await import("@/lib/db/schema");
  const { and, desc, eq, sql } = await import("drizzle-orm");
  const [r] = await db
    .select({ summary: bookingReconciliations.familySummary })
    .from(bookingReconciliations)
    .where(and(eq(bookingReconciliations.familyId, familyId), sql`${bookingReconciliations.changes} @> ${JSON.stringify([{ itemId: itemId.slice(0, 64) }])}::jsonb`))
    .orderBy(desc(bookingReconciliations.createdAt))
    .limit(1);
  return r?.summary ? `Cancelled. ${r.summary}` : null;
}
