/**
 * Facts about Yalla used across the site. Anything still marked `confirm: true`
 * is shown on the site with a small "to confirm" marker until Yalla signs off.
 */
export const site = {
  name: "Yalla",
  fullName: "Yalla Coworking & Childcare",
  neighborhood: "Bankers Hill",
  city: "San Diego",
  locationLine: "Historic Bankers Hill, near Balboa Park’s west entrance",
  ages: "4 months – 5 years",
  /** Weekday cohort hours (Club Yalla and Yalla Flex). Other programs list their own times. */
  hours: "Weekdays, 8:30am – 4:30pm",
  extendedCare: "Early Bird care from 8:00am",
  yearRound: true,
  email: { value: "hello@yallaspacesd.com", confirm: false },
  address: { value: "408 Nutmeg Street, San Diego, CA 92103" as string | null, confirm: false },
  phone: { value: "619.775.4008" as string | null, confirm: false },
  instagram: { value: "https://www.instagram.com/yallachildcare/", confirm: false },
  pinterest: { value: "https://www.pinterest.com/yallachildcare/_saved/", confirm: false },
  amazon: { value: "https://www.amazon.com/shop/yallachildcare", confirm: false },
};

export const nav = [
  { href: "/experience", label: "The Yalla Experience", short: "Experience" },
  { href: "/club-yalla", label: "Club Yalla", short: "Club Yalla" },
  { href: "/circle", label: "Yalla Circle", short: "Circle" },
  { href: "/programs", label: "Programs", short: "Programs" },
  { href: "/coworking", label: "Coworking", short: "Coworking" },
  { href: "/about", label: "About Yalla", short: "About" },
] as const;

export const secondaryNav = [
  { href: "/faq", label: "FAQ" },
  { href: "/book", label: "Book Care" },
] as const;

/**
 * The strip across the top of every page. Set `announcement` to null to turn it off; it also
 * disappears by itself after `until` (a San Diego date).
 */
export const announcement: { text: string; short: string; linkLabel: string; href: string; until: string } | null = {
  text: "Camp Yalla is now booking for November & December",
  short: "Camp Yalla is now booking",
  linkLabel: "Book camp days",
  href: "/book?offering=camp",
  until: "2026-12-30",
};

/** The business as it appears at the top of every invoice PDF (as Yalla supplied it). */
export const invoiceIssuer = {
  name: "Yalla Childcare",
  lines: ["408 Nutmeg Street", "San Diego, CA, 92103", "EIN# 991151503"],
};
