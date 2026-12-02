import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { Mark } from "@/components/brand/Mark";
import { PrivateTourPicker } from "@/components/site/PrivateTourPicker";
import { getDb, isDbConfigured } from "@/lib/db";
import { tourInvites } from "@/lib/db/schema";
import { validLinkKey } from "@/lib/links";
import { tourInviteCalendarPath } from "@/lib/ops/private-tours";
import { fmtDate, fmtTime, localDateOf } from "@/lib/time";

export const metadata: Metadata = { title: "Your private tour", robots: { index: false } };
export const dynamic = "force-dynamic";

/** A family's personal private tour page, from the link in their invitation email. */
export default async function PrivateTourPage({ searchParams }: { searchParams: Promise<{ i?: string; k?: string }> }) {
  const sp = await searchParams;
  const id = String(sp.i ?? "").slice(0, 60);
  const key = String(sp.k ?? "");
  const inv = isDbConfigured() && validLinkKey("tourinvite", id, key) ? (await getDb().select().from(tourInvites).where(eq(tourInvites.id, id)))[0] : undefined;

  if (!inv || inv.status === "cancelled")
    return (
      <section className="flex min-h-[70vh] items-center justify-center px-6 pt-32 pb-20">
        <div className="max-w-md text-center">
          <Mark name="arch" className="mx-auto h-12 w-auto text-blue" />
          <h1 className="display mt-8 text-[2.2rem]">{inv ? "This invitation has closed." : "We couldn’t find this invitation."}</h1>
          <p className="mt-4 text-ink-soft">Please use the link in your email, or get in touch at hello@yallaspacesd.com and we’ll find a time.</p>
          <Link href="/book-a-tour" className="mt-8 inline-flex h-12 items-center rounded-full bg-ink px-7 text-[0.9rem] text-chalk hover:bg-blue">
            See our tour page
          </Link>
        </div>
      </section>
    );

  const now = new Date();
  const options = inv.options.map((at) => {
    const d = new Date(at);
    return { at, day: fmtDate(localDateOf(d), "EEEE, MMMM d"), time: fmtTime(d), past: d <= now };
  });
  return (
    <section className="px-4 pt-36 pb-24 sm:px-6">
      <div className="mx-auto max-w-2xl bg-paper p-7 sm:p-12">
        <PrivateTourPicker
          i={inv.id}
          k={key}
          name={inv.name.split(" ")[0]}
          note={inv.note}
          options={options}
          chosen={inv.status === "booked" && inv.chosenAt ? inv.chosenAt.toISOString() : null}
          hasPhone={!!inv.phone}
          calendarHref={tourInviteCalendarPath(inv.id)}
        />
      </div>
    </section>
  );
}
