/**
 * Yalla's brand architecture at a glance ("Which Yalla offering is right for your family?"), on the Experience page.
 * Each line says what the offering is for, when it fits best and how you join, in the same order across columns.
 */
import type { MarkName } from "@/components/brand/marks";
import type { Attendance } from "@/lib/programs/attendance";

export type Offering = { key: string; name: string; href: string; mark: MarkName | "circle"; purpose: string; attend: Attendance[]; best: string; how: string[] };

export const OFFERINGS: Offering[] = [
  {
    key: "club-yalla",
    name: "Club Yalla",
    href: "/club-yalla",
    mark: "sprig",
    purpose: "Consistent, recurring weekday childcare and coworking",
    attend: ["onsite"],
    best: "You need the same days every week, in a small cohort with familiar caregivers.",
    how: ["Apply", "Monthly tuition", "Fixed weekly days"],
  },
  {
    key: "circle",
    name: "Yalla Circle",
    href: "/circle",
    mark: "circle",
    purpose: "A flexible monthly membership with shared spending credit and priority Flex booking",
    attend: ["onsite", "dropoff"],
    best: "Your weeks change. You want care you can count on without committing to set days.",
    how: ["Join online", "One household wallet", "Book any eligible day"],
  },
  {
    key: "flex",
    name: "Yalla Flex",
    href: "/programs/yalla-flex",
    mark: "window",
    purpose: "Pay-as-you-go coworking days with onsite childcare",
    attend: ["onsite"],
    best: "You want a productive workday now and then with your little one nearby, without a membership.",
    how: ["Book a day when a spot opens", "Standard pricing"],
  },
  {
    key: "happenings",
    name: "Yalla Happenings",
    href: "/programs/yalla-happenings",
    mark: "sun",
    purpose: "Drop-off play sessions, evenings out, seasonal programming and community events",
    attend: ["dropoff"],
    best: "You’re here for Saturday play, an evening out or something seasonal.",
    how: ["Book by the session", "Standard pricing"],
  },
];
