import type { Metadata } from "next";
import Link from "next/link";
import { CircleFaq } from "@/components/circle/CircleFaq";
import { circleFaqData } from "@/components/circle/faq-data";
import { CircleMotif } from "@/components/circle/graphics";
import { Arrow, Button, Eyebrow } from "@/components/ui/primitives";

export const metadata: Metadata = {
  title: "Yalla Circle · Questions",
  description: "Answers about Yalla Circle: how the family wallet works, siblings, priority booking, credits and payments, what you can book, and changing or cancelling your membership.",
};
export const dynamic = "force-dynamic";

export default async function CircleQuestions({ searchParams }: { searchParams: Promise<{ topic?: string; q?: string; open?: string }> }) {
  const sp = await searchParams;
  const { items, groups } = await circleFaqData();
  const openTopic = sp.open ? items.find((f) => f.id === sp.open)?.group : undefined;
  return (
    <>
      <section className="pt-28 pb-10 lg:pt-40 lg:pb-14">
        <div className="shell">
          <Link href="/circle" className="eyebrow inline-flex items-center gap-3 text-ink-soft hover:text-ink">
            <Arrow className="h-3 w-4 rotate-180" /> Yalla Circle
          </Link>
          <Eyebrow className="mt-10 flex items-center gap-3">
            <CircleMotif className="h-4 w-8 text-blue" />
            Questions
          </Eyebrow>
          <h1 className="display mt-5 text-[clamp(2.6rem,1.6rem+3.4vw,4.4rem)]">
            How can we <em>help?</em>
          </h1>
          <p className="mt-5 max-w-xl text-[1.05rem] text-ink-soft">Everything about the family wallet, priority booking and your membership, in one place.</p>
        </div>
      </section>
      <section className="border-t border-line pt-12 pb-24 lg:pt-16 lg:pb-32">
        <div className="shell">
          <CircleFaq groups={groups} items={items} initialTopic={openTopic ?? sp.topic} initialQuery={sp.q ?? ""} openId={sp.open ?? null} />
        </div>
      </section>
      <section className="bg-paper py-16 lg:py-20">
        <div className="shell flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
          <div>
            <p className="display text-[clamp(1.6rem,1.3rem+1vw,2.2rem)]">Still wondering?</p>
            <p className="mt-2 text-ink-soft">
              Email{" "}
              <a href="mailto:membership@yallaspacesd.com" className="text-ink underline underline-offset-4">
                membership@yallaspacesd.com
              </a>{" "}
              and we’ll help you choose.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button href="/circle/join">Join the Circle</Button>
            <Button href="/circle#memberships" variant="outline">
              Compare memberships
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
