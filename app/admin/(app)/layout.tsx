import { signOut } from "@/app/admin/(auth)/actions";
import { Shell, type NavItem } from "@/components/admin/Shell";
import { requireStaff } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import type { Permission } from "@/lib/auth/permissions";
import { notificationsMode } from "@/lib/notify";
import { paymentsStatus } from "@/lib/payments/provider";
import { searchAll } from "./search-action";
import { flexClubOnly } from "@/lib/auth/flex-club";

const NAV: (NavItem & { perm: Permission | Permission[] })[] = [
  { href: "/admin", label: "Today", icon: "today", group: "Daily", perm: "dashboard.view", mobile: true },
  { href: "/admin/flex-club", label: "Club Yalla operations", icon: "memberships", group: "Daily", perm: "flexclub.view", mobile: true },
  { href: "/admin/drop-ins", label: "Drop-ins", icon: "roster", group: "Daily", perm: "dropins.view", mobile: true },
  { href: "/admin/my-day", label: "Day feed", icon: "families", group: "Daily", perm: ["feed.post", "feed.manage"], mobile: true },
  { href: "/admin/roster", label: "Roster", icon: "roster", group: "Daily", perm: "roster.view", mobile: true },
  { href: "/admin/calendar", label: "Calendar", icon: "roster", group: "Daily", perm: "roster.view" },
  { href: "/admin/kiosk", label: "Check-in kiosk", icon: "roster", group: "Daily", perm: "attendance.manage" },
  { href: "/admin/inbox", label: "Inbox", icon: "inbox", group: "Daily", perm: "families.view", mobile: true },
  { href: "/admin/tours", label: "Tours", icon: "schedule", group: "Daily", perm: "families.view" },
  { href: "/admin/bookings", label: "Bookings", icon: "bookings", group: "Daily", perm: "bookings.view", mobile: true },
  { href: "/admin/carts", label: "Carts & checkouts", icon: "bookings", group: "Daily", perm: "bookings.view" },
  { href: "/admin/waitlist", label: "Waitlist", icon: "waitlist", group: "Daily", perm: "bookings.view" },
  { href: "/admin/spaces", label: "Space reservations", icon: "spaces", group: "Daily", perm: "spaces.view" },
  { href: "/admin/families", label: "Families", icon: "families", group: "People", perm: "families.view", mobile: true },
  { href: "/admin/memberships", label: "Club Yalla", icon: "memberships", group: "People", perm: "memberships.view" },
  { href: "/admin/play-passes", label: "Play Passes", icon: "playpass", group: "People", perm: "playpass.view" },
  { href: "/admin/forms", label: "Forms & waivers", icon: "forms", group: "People", perm: "forms.view" },
  { href: "/admin/schedule", label: "Schedule", icon: "schedule", group: "Programs", perm: "programs.view" },
  { href: "/admin/flex", label: "Yalla Flex spots", icon: "spaces", group: "Programs", perm: "programs.view" },
  { href: "/admin/programs", label: "Programs", icon: "programs", group: "Programs", perm: "programs.view" },
  { href: "/admin/billing", label: "Billing", icon: "billing", group: "Business", perm: "billing.view" },
  { href: "/admin/communications", label: "Messages", icon: "messages", group: "Business", perm: "communications.view" },
  { href: "/admin/reports", label: "Reports", icon: "reports", group: "Business", perm: "reports.view" },
  { href: "/admin/faqs", label: "FAQs", icon: "faq", group: "Admin", perm: "content.manage" },
  { href: "/admin/settings", label: "Settings", icon: "settings", group: "Admin", perm: ["settings.manage", "staff.manage"] },
  { href: "/admin/audit", label: "Audit trail", icon: "audit", group: "Admin", perm: "audit.view" },
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  const nav = NAV.filter((n) => (Array.isArray(n.perm) ? n.perm.some((p) => can(staff, p)) : can(staff, n.perm))).map(({ perm: _p, ...n }) => n);
  // Finance is shown only to people an owner has turned it on for (never by role).
  if (staff.financeAccess) nav.splice(nav.findIndex((n) => n.href === "/admin/billing") + 1 || nav.length, 0, { href: "/admin/finance", label: "Finance", icon: "reports", group: "Business" });
  const pay = paymentsStatus();
  const mail = notificationsMode();
  const banners = (
    <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-ink/8 bg-[#ecebf8] px-4 py-1.5 text-[0.74rem] text-[#3d40b8] sm:px-6 lg:px-10">
      {pay.provider === "test" ? <span>● Test payments — no real charges</span> : pay.live ? <span className="text-[#8a2333]">● LIVE payments</span> : <span>● Stripe test mode</span>}
      {mail === "test" ? <span>● Emails captured, not sent</span> : <span className="text-[#8a2333]">● Emails are being delivered</span>}
      {pay.problem ? <span className="text-[#8a5212]">{pay.problem}</span> : null}
    </div>
  );
  return (
    <Shell nav={nav} user={{ name: staff.name, role: staff.roleName, version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null }} banners={flexClubOnly(staff) ? null : banners} search={searchAll} signOut={signOut}>
      {children}
    </Shell>
  );
}
