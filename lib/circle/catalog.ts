/**
 * What Yalla Circle can be spent on, and what those services cost today: one source for the landing page, the
 * calculator, emails and the portal. Eligibility is Admin → Yalla Circle → Eligible services; prices come from the
 * booking system's own pricing (Flex age-group rates, program prices), never typed into marketing copy.
 */
import { and, eq } from "drizzle-orm";
import type { Executor } from "@/lib/db";
import { programs } from "@/lib/db/schema";
import { FLEX_GROUPS } from "@/lib/booking/flex";
import { FAMILY_RATE } from "@/lib/booking/family-rate";
import { addonsFor } from "@/lib/booking/addons";

export type CircleService = {
  programId: string;
  slug: string;
  kind: string;
  name: string;
  /** Per child unless `perFamily`. */
  priceCents: number | null;
  perFamily: boolean;
  href: string;
  ages: { min: number | null; max: number | null };
};

const HREF: Record<string, string> = {
  "yalla-flex": "/programs/yalla-flex",
  "camp-yalla": "/programs/camp-yalla",
  "immersive-play": "/programs/yalla-happenings#immersive-play",
  "yalla-weekends": "/programs/yalla-happenings#weekend-play",
  "yalla-after-hours": "/programs/yalla-happenings#after-hours",
  "yalla-happenings": "/programs/yalla-happenings",
};

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Published programs a Circle balance can pay for (program-level switches; single sessions can also be turned on). */
export async function circleServices(db: Executor): Promise<CircleService[]> {
  const rows = await db
    .select()
    .from(programs)
    .where(and(eq(programs.playPassEligible, true), eq(programs.walletRedemptionAllowed, true), eq(programs.status, "published")));
  return rows
    .filter((p) => p.kind !== "membership" && p.kind !== "private_event")
    .map((p) => ({
      programId: p.id,
      slug: p.slug,
      kind: p.kind,
      name: p.name,
      priceCents: p.priceCents,
      perFamily: p.bookingUnit === "per_family",
      href: HREF[p.slug] ?? `/programs/${p.slug}`,
      ages: { min: p.minAgeMonths, max: p.maxAgeMonths },
    }));
}

/** "Yalla Flex full and half days, Camp Yalla and Weekend Play Sessions" for emails and copy. */
export async function eligibleServicesLabel(db: Executor) {
  const names = (await circleServices(db)).map((s) => (s.kind === "drop_in" ? `${s.name} full and half days` : s.name));
  if (!names.length) return "eligible Yalla programs";
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Live reference prices for the calculator and the month examples, straight from the booking system. Flex is priced
 * by age group (full and half day); the rest from the program's per-child (or per-family) price.
 */
export type PriceBook = {
  flex: { key: string; label: string; ageLabel: string; fullCents: number; halfCents: number }[] | null;
  services: { slug: string; name: string; kind: string; cents: number; perFamily: boolean; note: string | null; href: string }[];
  afterHoursFamilyCents: number | null;
};

export async function circlePriceBook(db: Executor): Promise<PriceBook> {
  const list = await circleServices(db);
  const flex = list.find((s) => s.kind === "drop_in");
  return {
    flex: flex ? FLEX_GROUPS.map((g) => ({ key: g.key, label: g.cohort, ageLabel: g.label, fullCents: g.fullCents, halfCents: g.halfCents })) : null,
    services: list
      .filter((s) => s.kind !== "drop_in" && s.priceCents != null)
      .map((s) => {
        const cowork = addonsFor(s.kind, s.slug).find((a) => a.perFamily);
        return {
          slug: s.slug,
          name: s.name,
          kind: s.kind,
          cents: s.priceCents!,
          perFamily: s.perFamily,
          note:
            s.kind === FAMILY_RATE.kind
              ? `Siblings on the same evening: ${usd(FAMILY_RATE.familyCents)} for up to ${FAMILY_RATE.childrenIncluded}`
              : cowork
                ? `Optional ${cowork.label.toLowerCase()}: ${usd(cowork.priceCents)} per family`
                : null,
          href: s.href,
        };
      }),
    afterHoursFamilyCents: list.some((s) => s.kind === FAMILY_RATE.kind) ? FAMILY_RATE.familyCents : null,
  };
}
