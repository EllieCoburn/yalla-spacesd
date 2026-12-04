import { ATTENDANCE_LABEL, attendanceOf, type Attendance } from "@/lib/programs/attendance";

/**
 * "Coworking + Onsite Childcare" or "Drop-Off Session", so families know how they attend before they book.
 * Pass the program's slug (or the type itself). Renders nothing for programs without one fixed type.
 */
export function AttendanceTag({ slug, type, tone = "light", className = "" }: { slug?: string | null; type?: Attendance | null; tone?: "light" | "dark"; className?: string }) {
  const t = type ?? attendanceOf(slug);
  if (!t) return null;
  const look =
    tone === "dark"
      ? t === "onsite"
        ? "bg-chalk/12 text-chalk"
        : "bg-[#a9acf7]/25 text-chalk"
      : t === "onsite"
        ? "bg-ink/[0.06] text-ink"
        : "bg-blue/10 text-blue";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.68rem] leading-none font-medium tracking-[0.04em] whitespace-nowrap ${look} ${className}`}>
      <AttendanceIcon type={t} />
      {ATTENDANCE_LABEL[t]}
    </span>
  );
}

/** A desk for coworking onsite, an arrow out the door for drop-off. */
export function AttendanceIcon({ type, className = "h-3 w-3" }: { type: Attendance; className?: string }) {
  return type === "onsite" ? (
    <svg viewBox="0 0 16 16" aria-hidden className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <rect x="2.5" y="3" width="11" height="7" rx="1.2" />
      <path d="M1 13h14" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" aria-hidden className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 2.5H3.5v11H9" />
      <path d="M7 8h7.5M12 5.5 14.5 8 12 10.5" />
    </svg>
  );
}
