import Link from "next/link";
import { Mark } from "@/components/brand/Mark";
import { CircleMark } from "@/components/circle/graphics";
import { AttendanceTag } from "@/components/site/AttendanceTag";
import { Arrow } from "@/components/ui/primitives";
import { Reveal } from "@/components/ui/Reveal";
import { OFFERINGS } from "@/content/offerings";

/**
 * Club Yalla, Yalla Circle, Yalla Flex and Yalla Happenings side by side. Each column's rows (what it is, the name,
 * when it fits, how you join) line up across all four on wide screens, so families can read across and compare.
 */
export function OfferingCompare() {
  return (
    <div className="grid gap-px overflow-hidden bg-line sm:grid-cols-2 lg:grid-cols-4 lg:grid-rows-[auto_auto_1fr_auto_auto]">
      {OFFERINGS.map((o, i) => (
        <Reveal key={o.key} delay={i * 90} className="bg-chalk lg:row-span-5 lg:grid lg:grid-rows-subgrid">
          <Link href={o.href} className="group flex h-full flex-col p-7 lg:row-span-5 lg:grid lg:grid-rows-subgrid lg:p-8">
            <p className="flex items-start gap-3">
              {o.mark === "circle" ? <CircleMark className="h-6 w-6 shrink-0" /> : <Mark name={o.mark} className="h-6 w-auto shrink-0 text-blue" />}
            </p>
            <div className="mt-5 lg:mt-6">
              <p className="display text-[1.75rem] transition-colors group-hover:text-blue">{o.name}</p>
              <p className="mt-2 text-[0.9rem] text-ink-soft">{o.purpose}</p>
              <p className="mt-3 flex flex-wrap gap-1.5">
                {o.attend.map((t) => (
                  <AttendanceTag key={t} type={t} />
                ))}
              </p>
            </div>
            <div className="mt-6 border-t border-line pt-5">
              <p className="eyebrow text-[0.56rem] text-blue">Best when</p>
              <p className="mt-2 text-[1rem]">{o.best}</p>
            </div>
            <ul className="mt-6 space-y-1 border-t border-line pt-5 text-[0.85rem] text-ink-soft">
              {o.how.map((h) => (
                <li key={h} className="flex items-center gap-2">
                  <span aria-hidden className="h-1 w-1 shrink-0 rounded-full bg-ink-soft/60" />
                  {h}
                </li>
              ))}
            </ul>
            <span className="mt-7 inline-flex items-center gap-3 text-[0.85rem]">
              <span className="link-underline">Explore {o.name}</span>
              <Arrow className="h-3 w-5 transition-transform group-hover:translate-x-1" />
            </span>
          </Link>
        </Reveal>
      ))}
    </div>
  );
}
