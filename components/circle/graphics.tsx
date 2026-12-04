/**
 * Yalla Circle's explanatory graphics. Built from HTML and small SVGs (not pictures of text) so they stay legible at
 * phone width, follow the brand's colors and type, and read the same to screen readers as they look. Motion starts
 * when a graphic scrolls into view (inside a Reveal) and is off for anyone who prefers reduced motion.
 */
import type { ReactNode } from "react";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * The Yalla Circle mark: eight dots of different sizes gathered in a ring (one household, many days and children).
 * `brand` uses Yalla's palette; `mono` takes the text colour (dark grounds, tiny sizes). Decorative unless `title`.
 */
const CIRCLE_DOTS = [
  { cx: 278, cy: 76, r: 31, tone: "ink" },
  { cx: 392, cy: 102, r: 54.5, tone: "blue" },
  { cx: 416, cy: 221, r: 48, tone: "tint" },
  { cx: 371, cy: 313, r: 36, tone: "stone" },
  { cx: 276, cy: 364, r: 50, tone: "ink" },
  { cx: 164, cy: 305, r: 52.5, tone: "oxblood" },
  { cx: 134, cy: 208, r: 32.5, tone: "tint" },
  { cx: 185, cy: 121, r: 42.5, tone: "stone" },
] as const;
const DOT_FILL: Record<(typeof CIRCLE_DOTS)[number]["tone"], string> = {
  ink: "var(--color-ink)",
  blue: "var(--color-blue)",
  tint: "#a9acf7",
  stone: "var(--color-stone)",
  oxblood: "var(--color-oxblood)",
};

export function CircleMark({ className = "", tone = "brand", title }: { className?: string; tone?: "brand" | "mono"; title?: string }) {
  return (
    <svg viewBox="98 38 384 384" className={className} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {CIRCLE_DOTS.map((d) => (
        <circle key={`${d.cx}-${d.cy}`} cx={d.cx} cy={d.cy} r={d.r} fill={tone === "mono" ? "currentColor" : DOT_FILL[d.tone]} />
      ))}
    </svg>
  );
}

/** Older name for the mark, kept so every Circle surface uses the same drawing. */
export const CircleMotif = CircleMark;

/** A soft hatch for Yalla's complimentary credit, so it reads as different from the family's own money without color alone. */
function GiftFill({ id }: { id: string }) {
  return (
    <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill="var(--color-blue)" />
      <rect width="2" height="6" fill="var(--color-chalk)" opacity="0.28" />
    </pattern>
  );
}

/**
 * What the family pays beside what Yalla adds, in proportion: "You contribute $900 · Yalla adds $100 · You have $1,000
 * to spend". The complimentary share is hatched and gently animated.
 */
export function ContributionBar({ priceCents, allocationCents, size = "md", label, tone = "light" }: { priceCents: number; allocationCents: number; size?: "sm" | "md"; label?: string; tone?: "light" | "dark" }) {
  const bonus = allocationCents - priceCents;
  const dark = tone === "dark";
  const share = (priceCents / allocationCents) * 100;
  const id = `gift-${priceCents}-${size}`;
  return (
    <figure aria-label={label ?? `You contribute ${usd(priceCents)}. Yalla adds ${usd(bonus)}. You have ${usd(allocationCents)} to spend.`} className="w-full">
      <div aria-hidden className={`relative w-full overflow-hidden rounded-full ${dark ? "bg-chalk/15" : "bg-sand"} ${size === "sm" ? "h-3" : "h-5"}`}>
        <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 10">
          <defs>
            <GiftFill id={id} />
          </defs>
          <rect className="circle-grow" style={{ ["--d" as string]: "150ms" }} x="0" y="0" width={share} height="10" fill={dark ? "var(--color-chalk)" : "var(--color-ink)"} />
          <rect className="circle-grow circle-gift" style={{ ["--d" as string]: "900ms" }} x={share} y="0" width={100 - share} height="10" fill={`url(#${id})`} />
        </svg>
      </div>
      <figcaption className={`mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 ${size === "sm" ? "text-[0.8rem]" : "text-[0.9rem]"}`}>
        <span className={`flex items-center gap-2 ${dark ? "text-chalk/75" : "text-ink-soft"}`}>
          <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-full ${dark ? "bg-chalk" : "bg-ink"}`} />
          You contribute
        </span>
        <span className="text-right tabular-nums">{usd(priceCents)}</span>
        <span className={`flex items-center gap-2 ${dark ? "text-[#c4c6ff]" : "text-blue"}`}>
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-blue ring-2 ring-blue/25" />
          Yalla adds
        </span>
        <span className={`text-right tabular-nums ${dark ? "text-[#c4c6ff]" : "text-blue"}`}>+{usd(bonus)}</span>
        <span className={`mt-1 border-t pt-2 font-medium ${dark ? "border-chalk/20 text-chalk" : "border-line text-ink"}`}>You have to spend</span>
        <span className={`mt-1 border-t pt-2 text-right font-medium tabular-nums ${dark ? "border-chalk/20" : "border-line"}`}>{usd(allocationCents)}</span>
      </figcaption>
    </figure>
  );
}

/** $500 becomes $550: the family's contribution and Yalla's credit meeting in one balance. */
export function ContributionMerge({ priceCents, allocationCents }: { priceCents: number; allocationCents: number }) {
  const bonus = allocationCents - priceCents;
  return (
    <figure aria-label={`A ${usd(priceCents)} monthly contribution, plus ${usd(bonus)} from Yalla, becomes ${usd(allocationCents)} to spend.`} className="mx-auto w-full max-w-[34rem]">
      <svg viewBox="0 0 540 250" className="h-auto w-full" aria-hidden>
        <defs>
          <GiftFill id="merge-gift" />
        </defs>
        {/* Your contribution */}
        <g className="circle-pop" style={{ ["--d" as string]: "150ms" }}>
          <circle cx="112" cy="120" r="92" fill="var(--color-ink)" />
          <text x="112" y="112" textAnchor="middle" fill="var(--color-chalk)" fontFamily="var(--font-serif)" fontSize="40">
            {usd(priceCents)}
          </text>
          <text x="112" y="142" textAnchor="middle" fill="var(--color-chalk)" opacity="0.75" fontFamily="var(--font-sans)" fontSize="13" letterSpacing="1.5">
            YOU CONTRIBUTE
          </text>
        </g>
        {/* From Yalla */}
        <g className="circle-pop" style={{ ["--d" as string]: "650ms" }}>
          <circle cx="270" cy="46" r="34" fill="url(#merge-gift)" />
          <text x="270" y="53" textAnchor="middle" fill="var(--color-chalk)" fontFamily="var(--font-serif)" fontSize="20">
            +{usd(bonus)}
          </text>
          <text x="270" y="102" textAnchor="middle" fill="var(--color-blue)" fontFamily="var(--font-sans)" fontSize="12" letterSpacing="1.4">
            FROM YALLA
          </text>
        </g>
        {/* Arrow */}
        <path d="M226 158 C 262 182, 300 180, 334 154" fill="none" stroke="var(--color-blue)" strokeWidth="1.6" strokeDasharray="4 5" />
        <path d="M326 150 l9 4 -7 7" fill="none" stroke="var(--color-blue)" strokeWidth="1.6" />
        {/* The balance */}
        <g className="circle-pop" style={{ ["--d" as string]: "1150ms" }}>
          <circle cx="438" cy="120" r="96" fill="none" stroke="var(--color-blue)" strokeWidth="2" />
          <circle cx="438" cy="120" r="84" fill="var(--color-mist)" />
          <text x="438" y="114" textAnchor="middle" fill="var(--color-ink)" fontFamily="var(--font-serif)" fontSize="44">
            {usd(allocationCents)}
          </text>
          <text x="438" y="144" textAnchor="middle" fill="var(--color-ink-soft)" fontFamily="var(--font-sans)" fontSize="13" letterSpacing="1.5">
            TO SPEND
          </text>
        </g>
      </svg>
    </figure>
  );
}

type WalletDebit = { child: string; what: string; when: string; cents: number };

/** One household wallet funding different children's reservations. */
export function FamilyWallet({ startCents, debits }: { startCents: number; debits: WalletDebit[] }) {
  let running = startCents;
  const rows = debits.map((d) => ({ ...d, after: (running -= d.cents) }));
  const left = rows.at(-1)?.after ?? startCents;
  return (
    <figure aria-label={`One family wallet of ${usd(startCents)} pays for ${debits.length} reservations across ${new Set(debits.map((d) => d.child)).size} children, leaving ${usd(left)}.`} className="grid items-center gap-8 sm:grid-cols-[auto_1fr]">
      <div aria-hidden className="relative mx-auto grid h-44 w-44 place-items-center rounded-full bg-ink text-center text-chalk sm:h-52 sm:w-52">
        <div className="absolute inset-[-10px] rounded-full border border-blue/40" />
        <div>
          <p className="eyebrow text-[0.58rem] text-chalk/70">Family wallet</p>
          <p className="display mt-2 text-[2.4rem]">{usd(startCents)}</p>
          <p className="mt-1 text-[0.78rem] text-chalk/70">this month</p>
        </div>
      </div>
      <ol aria-hidden className="relative space-y-2.5 border-l border-dashed border-blue/50 pl-6">
        {rows.map((r, i) => (
          <li key={i} className="circle-merge relative flex items-center justify-between gap-4 bg-paper px-4 py-3" style={{ ["--d" as string]: `${200 + i * 160}ms`, ["--from-x" as string]: "-16px" }}>
            <span className="absolute top-1/2 -left-6 h-px w-6 bg-blue/50" />
            <span className="min-w-0">
              <span className="block text-[0.92rem] text-ink">
                <span className="font-medium">{r.child}</span> · {r.what}
              </span>
              <span className="block text-[0.76rem] text-ink-soft">{r.when}</span>
            </span>
            <span className="shrink-0 text-right tabular-nums">
              <span className="block text-[0.92rem]">−{usd(r.cents)}</span>
              <span className="block text-[0.72rem] text-ink-soft">{usd(r.after)} left</span>
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type MonthTile = { week: number; day: number; label: string; kind: "full" | "half" | "weekend" | "evening" | "immersive" | "camp"; child?: string };

const TILE: Record<MonthTile["kind"], { cls: string; short: string }> = {
  full: { cls: "bg-ink text-chalk", short: "Full day" },
  half: { cls: "bg-ink/70 text-chalk", short: "Half day" },
  weekend: { cls: "bg-blue text-chalk", short: "Weekend" },
  evening: { cls: "bg-oxblood text-chalk", short: "Evening" },
  immersive: { cls: "bg-blue/75 text-chalk", short: "Play" },
  camp: { cls: "bg-stone text-ink", short: "Camp" },
};

/** A month where every week looks different: no fixed schedule. */
export function FlexibleMonth({ tiles, notes }: { tiles: MonthTile[]; notes: string[] }) {
  return (
    <figure aria-label={`An example month: ${notes.join(" ")}`} className="w-full">
      <div aria-hidden className="grid grid-cols-[2.6rem_repeat(7,minmax(0,1fr))] gap-1 text-[0.62rem] sm:grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] sm:gap-1.5 sm:text-[0.7rem]">
        <span />
        {DAYS.map((d, i) => (
          <span key={d} className={`pb-1 text-center uppercase tracking-[0.14em] ${i >= 5 ? "text-blue" : "text-ink-soft"}`}>
            {d.slice(0, 1)}
            <span className="hidden sm:inline">{d.slice(1)}</span>
          </span>
        ))}
        {[0, 1, 2, 3].map((w) => (
          <Row key={w} week={w} tiles={tiles.filter((t) => t.week === w)} />
        ))}
      </div>
      <figcaption className="mt-6 grid gap-x-8 gap-y-2 text-[0.88rem] text-ink-soft sm:grid-cols-2">
        {notes.map((n, i) => (
          <p key={n} className="flex gap-3">
            <span className="font-serif text-blue italic">{i + 1}</span>
            {n}
          </p>
        ))}
      </figcaption>
    </figure>
  );
}

function Row({ week, tiles }: { week: number; tiles: MonthTile[] }) {
  return (
    <>
      <span className="self-center pr-1 font-serif text-[0.78rem] text-ink-soft italic sm:text-[0.9rem]">
        <span className="sm:hidden">W{week + 1}</span>
        <span className="hidden sm:inline">Week {week + 1}</span>
      </span>
      {DAYS.map((_, d) => {
        const here = tiles.filter((t) => t.day === d);
        return (
          <span key={d} className={`relative flex min-h-12 flex-col gap-1 rounded-sm p-0.5 sm:min-h-16 ${d >= 5 ? "bg-mist/70" : "bg-sand/45"}`}>
            {here.map((t, i) => (
              <span key={i} className={`circle-pop flex items-end rounded-sm px-1 py-1 leading-tight ${t.kind === "half" && here.length === 1 ? "basis-[55%]" : "flex-1"} ${TILE[t.kind].cls}`} style={{ ["--d" as string]: `${200 + week * 180 + i * 80}ms` }}>
                <span className="hidden sm:block">{t.label}</span>
                <span className="sm:hidden">{TILE[t.kind].short.split(" ")[0]}</span>
              </span>
            ))}
          </span>
        );
      })}
    </>
  );
}

/** Two children, one membership: one on a weekday, the other on Saturday, both drawing on the same balance. */
export function SiblingWeek({ a, b, startCents }: { a: { name: string; what: string; day: number; cents: number }; b: { name: string; what: string; day: number; cents: number }; startCents: number }) {
  const lane = (c: typeof a, tone: string) => (
    <div className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] items-center gap-1 sm:grid-cols-[6rem_repeat(7,minmax(0,1fr))]">
      <span className="font-serif text-[1rem] text-ink">{c.name}</span>
      {DAYS.map((d, i) => (
        <span key={d} className={`relative h-11 rounded-sm ${i >= 5 ? "bg-mist/70" : "bg-sand/45"}`}>
          {i === c.day ? (
            <span className={`circle-pop absolute inset-0.5 flex items-center justify-center rounded-sm text-center text-[0.62rem] leading-tight text-chalk sm:text-[0.72rem] ${tone}`}>
              {c.what}
            </span>
          ) : null}
        </span>
      ))}
    </div>
  );
  return (
    <figure aria-label={`${a.name} and ${b.name} share one membership: ${a.name} has ${a.what} on ${DAYS[a.day]}, ${b.name} has ${b.what} on ${DAYS[b.day]}. Both are paid from the same ${usd(startCents)} balance.`}>
      <div aria-hidden className="space-y-1.5">
        <div className="grid grid-cols-[4.5rem_repeat(7,minmax(0,1fr))] gap-1 text-center text-[0.62rem] tracking-[0.14em] text-ink-soft uppercase sm:grid-cols-[6rem_repeat(7,minmax(0,1fr))] sm:text-[0.68rem]">
          <span />
          {DAYS.map((d) => (
            <span key={d}>{d.slice(0, 2)}</span>
          ))}
        </div>
        {lane(a, "bg-ink")}
        {lane(b, "bg-blue")}
      </div>
      <figcaption aria-hidden className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-[0.88rem]">
        <span className="flex items-center gap-2">
          <CircleMark className="h-5 w-5" />
          One balance: {usd(startCents)}
        </span>
        <span className="tabular-nums text-ink-soft">
          −{usd(a.cents)} {a.name} · −{usd(b.cents)} {b.name}
        </span>
        <span className="font-medium tabular-nums">{usd(startCents - a.cents - b.cents)} left</span>
      </figcaption>
    </figure>
  );
}

/** The weekly release: Circle families first, then everyone, then the week itself, with unused Circle spots released. */
export function ReleaseTimeline({ releaseLabel, publicLabel, windowHours, unusedHours }: { releaseLabel: string; publicLabel: string; windowHours: number; unusedHours: number }) {
  const steps: { when: string; title: string; body: ReactNode; tone: string }[] = [
    { when: releaseLabel, title: "Next week opens to Circle families", body: "See every cohort’s availability for Monday to Sunday and book the days that fit.", tone: "bg-blue" },
    ...(windowHours > 0 ? [{ when: publicLabel, title: "Then to everyone", body: `After ${windowHours} hours of Circle priority, the remaining spots open to all families.`, tone: "bg-ink" }] : []),
    { when: unusedHours > 0 ? `${unusedHours} hours before each session` : "Until each session starts", title: "Unused Circle spots are released", body: "Spots set aside for Circle families that aren’t booked open up, so no place goes to waste.", tone: "bg-stone" },
    { when: "Monday to Sunday", title: "Your week, your way", body: "A full day to work, a Saturday together, an evening to yourselves. Different every week.", tone: "bg-oxblood" },
  ];
  return (
    <ol className="relative grid gap-8 md:grid-cols-4 md:gap-6">
      <span aria-hidden className="absolute top-3 right-0 left-3 hidden h-px bg-line md:block" />
      <span aria-hidden className="absolute top-3 bottom-0 left-3 w-px bg-line md:hidden" />
      {steps.map((s, i) => (
        <li key={s.title} className="relative pl-10 md:pl-0">
          <span aria-hidden className={`circle-pop absolute top-0 left-0 grid h-6 w-6 place-items-center rounded-full text-[0.7rem] md:relative ${s.tone} ${s.tone === "bg-stone" ? "text-ink" : "text-chalk"}`} style={{ ["--d" as string]: `${200 + i * 200}ms` }}>
            {i + 1}
          </span>
          <p className="eyebrow mt-0 text-[0.6rem] text-blue md:mt-5">{s.when}</p>
          <p className="display mt-2 text-[1.35rem]">{s.title}</p>
          <p className="mt-2 text-[0.92rem] text-ink-soft">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

/** A cohort's day with some spots set aside for Circle families (part of its capacity, never extra). */
export function CohortSpots({ total = 10, circle = 3 }: { total?: number; circle?: number }) {
  return (
    <figure aria-label={`A cohort day with ${total} spots, ${circle} of them set aside for Circle families. They’re part of the cohort’s usual capacity.`}>
      <div aria-hidden className="flex flex-wrap gap-2">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`circle-pop grid h-9 w-9 place-items-center rounded-full sm:h-11 sm:w-11 ${i < circle ? "border-2 border-blue bg-mist" : "border border-ink/25 bg-paper"}`}
            style={{ ["--d" as string]: `${150 + i * 60}ms` }}
          >
            {i < circle ? <CircleMark className="h-4 w-4 sm:h-5 sm:w-5" /> : null}
          </span>
        ))}
      </div>
      <figcaption className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[0.84rem] text-ink-soft">
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-3 w-3 rounded-full border-2 border-blue bg-mist" />
          Set aside for Circle families
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-3 w-3 rounded-full border border-ink/25 bg-paper" />
          Open to every family
        </span>
      </figcaption>
    </figure>
  );
}
