/**
 * Yalla Circle's explanatory graphics. Built from HTML and small SVGs (not pictures of text) so they stay legible at
 * phone width, follow the brand's colors and type, and read the same to screen readers as they look. Motion starts
 * when a graphic scrolls into view (inside a Reveal) and is off for anyone who prefers reduced motion.
 */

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
 * The monthly membership beside Yalla's complimentary credit, in proportion: "Monthly membership $900 · Complimentary
 * Yalla credit $100 · Total monthly credit $1,000". The complimentary share is hatched and gently animated.
 */
export function ContributionBar({ priceCents, allocationCents, size = "md", label, tone = "light" }: { priceCents: number; allocationCents: number; size?: "sm" | "md"; label?: string; tone?: "light" | "dark" }) {
  const bonus = allocationCents - priceCents;
  const dark = tone === "dark";
  const share = (priceCents / allocationCents) * 100;
  const id = `gift-${priceCents}-${size}`;
  return (
    <figure aria-label={label ?? `Monthly membership ${usd(priceCents)}. Complimentary Yalla credit ${usd(bonus)}. Total monthly credit ${usd(allocationCents)}.`} className="w-full">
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
          Monthly membership
        </span>
        <span className="text-right tabular-nums">{usd(priceCents)}</span>
        <span className={`flex items-center gap-2 ${dark ? "text-[#c4c6ff]" : "text-blue"}`}>
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-blue ring-2 ring-blue/25" />
          Complimentary Yalla credit
        </span>
        <span className={`text-right tabular-nums ${dark ? "text-[#c4c6ff]" : "text-blue"}`}>+{usd(bonus)}</span>
        <span className={`mt-1 border-t pt-2 font-medium ${dark ? "border-chalk/20 text-chalk" : "border-line text-ink"}`}>Total monthly credit</span>
        <span className={`mt-1 border-t pt-2 text-right font-medium tabular-nums ${dark ? "border-chalk/20" : "border-line"}`}>{usd(allocationCents)}</span>
      </figcaption>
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



/** A month where every week looks different: no fixed schedule. */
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

/**
 * Small illustrations for "How it works", drawn from the Circle mark's dots: choosing a membership, getting first
 * pick on Friday evening, building a week from different kinds of care, and a next week that looks different.
 */
export function StepArt({ step, className = "" }: { step: 1 | 2 | 3 | 4; className?: string }) {
  const ink = "var(--color-ink)";
  const blue = "var(--color-blue)";
  const tint = "#a9acf7";
  const stone = "var(--color-stone)";
  const ox = "var(--color-oxblood)";
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden>
      {step === 1 ? (
        <g>
          {/* Three memberships, the chosen one held in a ring */}
          <circle cx="28" cy="78" r="13" fill={stone} />
          <circle cx="60" cy="66" r="19" fill={tint} />
          <circle cx="60" cy="66" r="27" fill="none" stroke={blue} strokeWidth="2" strokeDasharray="3 5" strokeLinecap="round" />
          <circle cx="96" cy="52" r="15" fill={ink} />
          <circle className="circle-pop" style={{ ["--d" as string]: "500ms" }} cx="74" cy="44" r="7" fill={blue} />
        </g>
      ) : step === 2 ? (
        <g>
          {/* Friday evening: a moon over the week's first page */}
          <rect x="22" y="34" width="68" height="62" rx="12" fill="var(--color-paper)" stroke={ink} strokeWidth="2" />
          <path d="M22 50h68" stroke={ink} strokeWidth="2" />
          {[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => <circle key={`${r}${c}`} cx={38 + c * 18} cy={62 + r * 0} r="4.5" fill={r === 0 && c === 0 ? blue : stone} />))}
          <circle cx="38" cy="80" r="4.5" fill={stone} />
          <circle cx="56" cy="80" r="4.5" fill={stone} />
          <circle cx="74" cy="80" r="4.5" fill={stone} />
          <circle className="circle-pop" style={{ ["--d" as string]: "400ms" }} cx="94" cy="30" r="14" fill={blue} />
          <circle cx="100" cy="25" r="11" fill="var(--color-chalk)" />
        </g>
      ) : step === 3 ? (
        <g>
          {/* A week built from different kinds of care */}
          <rect x="14" y="40" width="22" height="46" rx="11" fill={ink} />
          <rect x="40" y="40" width="22" height="24" rx="11" fill="#4a4e7a" />
          <rect x="66" y="58" width="22" height="28" rx="11" fill={ox} />
          <rect className="circle-pop" style={{ ["--d" as string]: "350ms" }} x="92" y="40" width="22" height="30" rx="11" fill={blue} />
          <circle cx="51" cy="78" r="8" fill={tint} />
          <circle cx="77" cy="44" r="6" fill={stone} />
        </g>
      ) : (
        <g>
          {/* This week and next, arranged differently */}
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <circle key={`a${i}`} cx={18 + i * 14} cy="44" r="5" fill={[0, 2, 3].includes(i) ? ink : stone} />
          ))}
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <circle key={`b${i}`} className="circle-pop" style={{ ["--d" as string]: `${300 + i * 60}ms` }} cx={18 + i * 14} cy="80" r="5" fill={[1, 4].includes(i) ? ox : i === 5 ? blue : stone} />
          ))}
          <path d="M104 50c10 8 10 20 0 26" fill="none" stroke={blue} strokeWidth="2" strokeLinecap="round" />
          <path d="M100 73l4 4 5-3" fill="none" stroke={blue} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}
