/**
 * Where each bookable program lives on the public site. The one map for every link to a program
 * (Circle services, admin "Public page" links, coupon pages), so none of them can drift to a page or
 * anchor that doesn't exist. Happenings sections are `#about-<type>` on the Happenings page.
 */
const PUBLIC_HREF: Record<string, string> = {
  "yalla-flex": "/programs/yalla-flex",
  "camp-yalla": "/programs/camp-yalla",
  "yalla-happenings": "/programs/yalla-happenings",
  "immersive-play": "/programs/yalla-happenings#about-immersive",
  "yalla-weekends": "/programs/yalla-happenings#about-weekend",
  "yalla-after-hours": "/programs/yalla-happenings#about-evening",
  "club-yalla": "/club-yalla",
};

/** The public page for a program, or null when it has none (e.g. private events). */
export const programPublicHref = (slug: string): string | null => PUBLIC_HREF[slug] ?? null;

/** Programs whose page has a bookable "#dates" section. */
export const hasDatesSection = (slug: string) => slug === "yalla-flex" || slug === "camp-yalla";
