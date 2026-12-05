import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";
const preview = process.env.VERCEL_ENV === "preview";

/**
 * Content Security Policy. Scripts and styles come only from this site (Next.js needs inline
 * bootstrap scripts, hence 'unsafe-inline'); the only embedded third party is the Google Maps
 * frame on Book a tour, plus the Google tag (Tag Manager / Google Ads measurement) on public pages.
 * Nothing may frame Yalla's pages. Card payments happen on Stripe's own
 * hosted page, reached by redirect.
 */
// Google tag (GTM-KKFHJL8K) for Google Ads: Tag Manager, Analytics and Ads conversion endpoints.
const google = {
  script: "https://www.googletagmanager.com https://*.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://www.google.com",
  connect: "https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://www.google.com https://google.com",
  img: "https://*.googletagmanager.com https://*.google-analytics.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://www.google.com https://google.com",
  frame: "https://www.googletagmanager.com https://td.doubleclick.net https://*.doubleclick.net",
};

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${google.script}${dev ? " 'unsafe-eval'" : ""}${preview ? " https://vercel.live" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${google.img}`,
  "font-src 'self' data:",
  `connect-src 'self' ${google.connect}${preview ? " https://vercel.live wss://ws-us3.pusher.com" : ""}`,
  `frame-src https://www.google.com ${google.frame}${preview ? " https://vercel.live" : ""}`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com",
  ...(dev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Invoice PDFs read Yalla's fonts and logo from disk at runtime.
  outputFileTracingIncludes: { "/portal/invoices/[id]/pdf": ["./lib/billing/assets/**"], "/portal/circle/receipts/[id]/pdf": ["./lib/billing/assets/**"] },
  images: { formats: ["image/avif", "image/webp"] },
  // Finance → Import reads uploaded budget PDFs on the server with pdf.js (plain Node, not bundled).
  serverExternalPackages: ["pdfjs-dist"],
  // Day-feed photos are resized in the browser (about 0.3–1MB) but can be up to 2.5MB; the server checks again.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Pages opened from emailed sign-in and reset links: never send the address (and its key) onward.
      { source: "/portal/verify", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/admin/reset", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/book/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/pay/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/circle/welcome", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/portal/join", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      // Yalla at Home is shared by link only: search engines must not list it (or its images).
      { source: "/yalla-at-home", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, noimageindex" }] },
    ];
  },
  // Pricing is now public on the Membership page; old portal links land there.
  async redirects() {
    return [
      // Play Passes are now Yalla Circle: every old address (emails, bookmarks, search results) lands on its Circle page.
      { source: "/play-passes", destination: "/circle", permanent: true },
      { source: "/play-passes/join", destination: "/circle/join", permanent: true },
      { source: "/play-passes/welcome", destination: "/circle/welcome", permanent: true },
      { source: "/play-passes/:path*", destination: "/circle", permanent: true },
      { source: "/play-pass", destination: "/circle", permanent: true },
      { source: "/portal/play-pass", destination: "/portal/circle", permanent: true },
      { source: "/portal/play-pass/:path*", destination: "/portal/circle/:path*", permanent: true },
      { source: "/admin/play-passes", destination: "/admin/circle", permanent: true },
      { source: "/admin/play-passes/:path*", destination: "/admin/circle/:path*", permanent: true },
      { source: "/prospective", destination: "/membership", permanent: false },
      { source: "/prospective/:path*", destination: "/membership", permanent: false },
      { source: "/programs/club-yalla", destination: "/club-yalla", permanent: true },
      // Yalla Weekends is now Weekend Play Sessions, part of Yalla Happenings.
      { source: "/programs/yalla-weekends", destination: "/programs/yalla-happenings#weekend-play", permanent: false },
      // Yalla After Hours is now After Hours Evenings, part of Yalla Happenings.
      { source: "/programs/yalla-after-hours", destination: "/programs/yalla-happenings#after-hours", permanent: false },
      // Yalla Celebrations is paused for now.
      { source: "/programs/yalla-celebrations", destination: "/programs/yalla-happenings", permanent: false },
      // The parking guide is public now (it was only in the Family Portal).
      { source: "/portal/parking", destination: "/parking", permanent: false },
      // The Visit page is now Book a tour.
      { source: "/visit", destination: "/book-a-tour", permanent: false },
      // The Spaces page now lives on the About page.
      { source: "/spaces", destination: "/about#our-space", permanent: false },
      // Yalla's previous (Squarespace) website: common addresses that still appear in Google go to
      // the matching page here. Permanent, so Google replaces the old listings with the new pages.
      ...[
        ["/home", "/"],
        ["/drop-in", "/programs/yalla-flex"],
        ["/dropin", "/programs/yalla-flex"],
        ["/drop-in-childcare", "/programs/yalla-flex"],
        ["/drop-in-childcare-coworking", "/programs/yalla-flex"],
        ["/drop-in-childcare-and-coworking", "/programs/yalla-flex"],
        ["/weekday-cohort", "/club-yalla"],
        ["/weekday-cohorts", "/club-yalla"],
        ["/cohort", "/club-yalla"],
        ["/cohorts", "/club-yalla"],
        ["/membership-options", "/membership"],
        ["/pricing", "/membership"],
        ["/rates", "/membership"],
        ["/tuition", "/membership"],
        ["/our-philosophy", "/approach"],
        ["/philosophy", "/approach"],
        ["/our-approach", "/approach"],
        ["/join-our-waitlist", "/apply"],
        ["/join-the-waitlist", "/apply"],
        ["/waitlist", "/apply"],
        ["/contact", "/book-a-tour"],
        ["/contact-us", "/book-a-tour"],
        ["/tour", "/book-a-tour"],
        ["/about-us", "/about"],
        ["/our-story", "/about"],
        ["/team", "/about/team"],
        ["/our-team", "/about/team"],
        ["/camp", "/programs/camp-yalla"],
        ["/camps", "/programs/camp-yalla"],
        ["/events", "/programs/yalla-happenings"],
        ["/faqs", "/faq"],
      ].map(([source, destination]) => ({ source, destination, permanent: true })),
    ];
  },
};

export default nextConfig;
