import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { Mark } from "@/components/brand/Mark";
import { CancelTourForm } from "@/components/site/CancelTourForm";
import { site } from "@/content/site";
import { getDb, isDbConfigured } from "@/lib/db";
import { tourRegistrations } from "@/lib/db/schema";
import { validLinkKey } from "@/lib/links";
import { TOUR_TIME_LABEL, tourCalendarPath, tourDateLabel, tourStartsAt } from "@/lib/ops/tours";

export const metadata: Metadata = { title: "Your tour", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Opened from the link in a tour confirmation or reminder: the details, and a way to cancel. */
export default async function ManageTour({ searchParams }: { searchParams: Promise<{ r?: string; k?: string }> }) {
  const sp = await searchParams;
  const id = String(sp.r ?? "").slice(0, 60);
  const key = String(sp.k ?? "");
  const r = isDbConfigured() && validLinkKey("tour", id, key) ? (await getDb().select().from(tourRegistrations).where(eq(tourRegistrations.id, id)))[0] : undefined;

  return (
    <section className="flex min-h-[70vh] items-center justify-center px-6 pt-32 pb-20">
      <div className="max-w-md text-center">
        <Mark name="arch" className="mx-auto h-12 w-auto text-blue" />
        {!r ? (
          <>
            <h1 className="display mt-8 text-[2.2rem]">We couldn’t find that tour.</h1>
            <p className="mt-4 text-ink-soft">Please use the link in your email, or sign up for a date on our tour page.</p>
            <Link href="/book-a-tour" className="mt-8 inline-flex h-12 items-center rounded-full bg-ink px-7 text-[0.9rem] text-chalk hover:bg-blue">
              See tour dates
            </Link>
          </>
        ) : r.status === "cancelled" ? (
          <>
            <h1 className="display mt-8 text-[2.2rem]">This tour is cancelled.</h1>
            <p className="mt-4 text-ink-soft">Your spot on {tourDateLabel(r.tourDate)} was cancelled. We’d still love to show you around.</p>
            <Link href="/book-a-tour" className="mt-8 inline-flex h-12 items-center rounded-full bg-ink px-7 text-[0.9rem] text-chalk hover:bg-blue">
              Choose another date
            </Link>
          </>
        ) : r.status === "waitlist" ? (
          <>
            <h1 className="display mt-8 text-[2.2rem]">You’re on the waitlist.</h1>
            <p className="mt-4 text-ink-soft">
              The group tour on <strong className="font-medium text-ink">{tourDateLabel(r.tourDate)}</strong> is full. If a spot opens, it’s yours, and we’ll email you right away.
            </p>
            {tourStartsAt(r.tourDate) > new Date() ? (
              <>
                <p className="mt-10 text-[0.9rem] text-ink-soft">Rather choose another date? Leave the waitlist, then sign up for a different tour.</p>
                <CancelTourForm r={r.id} k={key} label="Leave the waitlist" />
              </>
            ) : null}
          </>
        ) : (
          <>
            <h1 className="display mt-8 text-[2.2rem]">See you {tourStartsAt(r.tourDate) > new Date() ? "soon" : "again"}, {r.name.split(" ")[0]}.</h1>
            <p className="mt-4 text-ink-soft">
              Your group tour is on <strong className="font-medium text-ink">{tourDateLabel(r.tourDate)}</strong> at {TOUR_TIME_LABEL}, at {site.address.value}. Your tour guide will meet you in the front lobby.
            </p>
            <p className="mt-3 text-[0.9rem]">
              <a href={tourCalendarPath(r.id)} className="underline decoration-blue/40 underline-offset-4 hover:text-blue">
                Add it to your calendar
              </a>
              <span className="text-ink-soft"> · </span>
              <Link href="/parking" className="underline decoration-blue/40 underline-offset-4 hover:text-blue">
                Parking guide
              </Link>
            </p>
            {tourStartsAt(r.tourDate) > new Date() ? (
              <>
                <p className="mt-10 text-[0.9rem] text-ink-soft">Can’t make it? Cancelling frees your spot for another family.</p>
                <CancelTourForm r={r.id} k={key} />
              </>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
