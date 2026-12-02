import type { Metadata } from "next";
import Link from "next/link";
import { Facts, PageHero, Section } from "@/components/site/PageParts";
import { GroupTourForm } from "@/components/site/GroupTourForm";
import { TourForm } from "@/components/site/TourForm";
import { Index } from "@/components/ui/primitives";
import { Reveal } from "@/components/ui/Reveal";
import { site } from "@/content/site";
import { getDb, isDbConfigured } from "@/lib/db";
import { upcomingTours } from "@/lib/ops/tours";

export const metadata: Metadata = {
  title: "Book a tour",
  description: "Sign up for a group tour of Yalla in Bankers Hill, San Diego: 4:30pm on the first and third Tuesday of each month.",
};

// Places left change as families sign up.
export const dynamic = "force-dynamic";

const mapsQuery = encodeURIComponent(site.address.value ?? `${site.neighborhood}, ${site.city}`);
const mapsEmbed = `https://www.google.com/maps?q=${mapsQuery}&output=embed`;
const mapsLink = `https://www.google.com/maps/search/?api=1&query=${mapsQuery}`;

export default async function BookATourPage() {
  // Today's tour drops off once sign-ups close at noon; full or called-off dates stay, so families see why.
  const tours = (isDbConfigured() ? await upcomingTours(getDb()).catch(() => []) : []).filter((t) => t.open || t.closed || t.spotsLeft === 0);
  return (
    <>
      <PageHero
        eyebrow="Book a tour"
        mark="arch"
        title={
          <>
            Come see <em>Yalla!</em>
          </>
        }
        lede="We would love to welcome you to Yalla and introduce you to our space, programs, and approach to early childhood care."
        image={{ src: "/photos/garden.jpg", alt: "The shaded play garden at Yalla, with trees and a picnic table" }}
      />

      <section className="pb-20 lg:pb-32">
        <div className="shell grid gap-16 lg:grid-cols-12">
          <Reveal className="bg-paper p-7 sm:p-12 lg:col-span-7">
            <p className="text-ink-soft">To respect the privacy of our enrolled families and preserve the daily rhythm of the children in our care, we offer tours at designated times.</p>

            <h2 className="display mt-10 text-[1.9rem]">Group tours</h2>
            <p className="mt-3 text-ink-soft">
              Group tours are held at <strong className="font-medium text-ink">4:30 PM on the first and third Tuesday of each month</strong>. These tours are a wonderful opportunity to explore our space, learn more about our programs, and ask questions about the Yalla experience.
            </p>
            <div className="mt-8">
              {tours.length ? <GroupTourForm tours={tours.map(({ date, label, spotsLeft, open, closed, closedReason }) => ({ date, label, spotsLeft, open, closed, closedReason }))} /> : <TourForm />}
            </div>

            <div className="hairline mt-14 border-t pt-10">
              <h2 className="display text-[1.9rem]">Private tours</h2>
              <p className="mt-3 text-ink-soft">
                Private tours are for families applying to Club Yalla. Once you’ve applied, if we have a current or upcoming spot for your child, a member of our team will be in touch to schedule a private tour.
              </p>
              <div className="mt-8 flex justify-center">
                <Link href="/apply" className="inline-flex h-14 items-center justify-center rounded-full bg-ink px-10 text-[0.95rem] tracking-[0.04em] text-chalk transition-colors duration-500 hover:bg-blue">
                  Apply for Club Yalla
                </Link>
              </div>
            </div>

            <p className="mt-12 text-[0.95rem] text-ink-soft italic">
              We appreciate your understanding as we balance welcoming prospective families with protecting the calm, consistent, and intentional environment we’ve created for the children who spend their days with us.
            </p>
          </Reveal>

          <div className="lg:col-span-4 lg:col-start-9">
            <Index n="01">Find us</Index>
            <p className="display mt-6 text-[1.9rem]">
              {site.neighborhood}, <em>{site.city}</em>
            </p>
            <p className="mt-3 text-ink-soft">{site.locationLine}</p>
            <div className="relative mt-10 aspect-square overflow-hidden bg-mist">
              <iframe
                title={`Map showing Yalla at ${site.address.value}`}
                src={mapsEmbed}
                className="absolute inset-0 h-full w-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
            </div>
            <p className="mt-5 text-ink-soft">{site.address.value}</p>
            <a href={mapsLink} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[0.85rem] text-ink-soft hover:text-blue">
              <span className="link-underline">Open in Google Maps</span>
            </a>
          </div>
        </div>
      </section>

      <Section tone="paper">
        <div className="shell grid gap-14 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Index n="02">Practical details</Index>
            <h2 className="display mt-6 text-[clamp(2.1rem,1.5rem+2vw,3.3rem)]">
              Getting <em>here.</em>
            </h2>
          </div>
          <div className="lg:col-span-7 lg:col-start-6">
            <Facts
              items={[
                { label: "Neighborhood", value: "Bankers Hill, near Balboa Park’s west entrance" },
                { label: "Hours", value: `Weekday cohorts: ${site.hours}, Early Bird from 8:00am. Weekend, evening and camp times vary.` },
                {
                  label: "Parking",
                  value: (
                    <Link href="/parking" className="underline decoration-blue/40 underline-offset-4 hover:text-blue">
                      See our parking guide
                    </Link>
                  ),
                },
                { label: "Tour times", value: "Group tours at 4:30pm on the first and third Tuesday of each month. Private tours are arranged with Club Yalla applicants when there’s a spot for their child." },
                { label: "Arriving", value: "Your tour guide will meet you in the front lobby at the time of your tour." },
              ]}
            />
          </div>
        </div>
      </Section>

      <Section>
        <div className="shell grid gap-14 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Index n="03">Your visit</Index>
            <h2 className="display mt-6 text-[clamp(2.1rem,1.5rem+2vw,3.3rem)]">
              What to <em>expect.</em>
            </h2>
          </div>
          <div className="lg:col-span-7 lg:col-start-6">
            <div>
              <ol className="space-y-10">
                {[
                  ["A warm welcome", "A Yalla team member will greet you and introduce you to our community."],
                  ["Explore our spaces", "Take a guided walk through our coworking areas, childcare cohorts, play spaces, and shared outdoor environments."],
                  ["Get to know Yalla", "Learn more about our philosophy, daily rhythms, and the programs and experiences we offer."],
                  ["Let’s talk!", "We’ll answer your questions about membership, programming, scheduling, and anything else you’d like to know."],
                ].map(([t, b], i) => (
                  <li key={t} className="hairline grid gap-3 border-t pt-7 sm:grid-cols-[3rem_1fr]">
                    <span className="font-serif text-blue italic">0{i + 1}</span>
                    <div>
                      <p className="display text-[1.6rem]">{t}</p>
                      <p className="mt-2 text-ink-soft">{b}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </Section>
    </>
  );
}
