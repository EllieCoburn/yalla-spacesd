/**
 * How a family attends each program: the two labels families see wherever they compare or book.
 *
 * - Coworking + Onsite Childcare: a parent or designated caregiver stays onsite, in our coworking space, for the
 *   whole of their child's care. Yalla Flex (full and half days) and Club Yalla. A half day of Flex is still Flex.
 * - Drop-Off Session: parents may leave and spend the time however they like, staying reachable by phone.
 *   Immersive Play, Weekend Play and After Hours Evenings (Parents' Night Out), all under four hours, and Camp Yalla,
 *   which is an exception to the four-hour rule.
 *
 * These follow the program rules in the Family Handbook ("Do I stay onsite?"). Yalla Circle doesn't change them.
 * Pop-up Yalla Happenings and anything not listed have no label: each listing says whether parents stay.
 * See CLAUDE.md, "Program attendance".
 */

export type Attendance = "onsite" | "dropoff";

export const ATTENDANCE_LABEL: Record<Attendance, string> = {
  onsite: "Coworking + Onsite Childcare",
  dropoff: "Drop-Off Session",
};

/** One line for each, for comparisons and legends. */
export const ATTENDANCE_LINE: Record<Attendance, string> = {
  onsite: "Work in our coworking space while your child enjoys their day just down the hall.",
  dropoff: "Drop your child off and spend the time however you’d like. We’ll call if we need you.",
};

const BY_SLUG: Record<string, Attendance> = {
  "yalla-flex": "onsite",
  "club-yalla": "onsite",
  "immersive-play": "dropoff",
  "yalla-weekends": "dropoff",
  "yalla-after-hours": "dropoff",
  "camp-yalla": "dropoff",
};

/** The attendance type of a program by its slug, or null when the program doesn't have one fixed type. */
export function attendanceOf(slug: string | null | undefined): Attendance | null {
  return (slug && BY_SLUG[slug]) || null;
}
