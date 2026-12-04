/** Program attendance labels (CLAUDE.md, "Program attendance"): Flex is always onsite, whatever the day length. */
import { describe, expect, it } from "vitest";
import { ATTENDANCE_LABEL, attendanceOf } from "@/lib/programs/attendance";
import { WEEK_SCENARIOS } from "@/content/circle";

describe("program attendance", () => {
  it("labels Flex and Club Yalla as coworking + onsite childcare, and the drop-off programs as drop-off", () => {
    expect(attendanceOf("yalla-flex")).toBe("onsite");
    expect(attendanceOf("club-yalla")).toBe("onsite");
    for (const slug of ["immersive-play", "yalla-weekends", "yalla-after-hours", "camp-yalla"]) expect(attendanceOf(slug), slug).toBe("dropoff");
    expect(attendanceOf("yalla-happenings")).toBeNull();
    expect(Object.values(ATTENDANCE_LABEL)).toEqual(["Coworking + Onsite Childcare", "Drop-Off Session"]);
  });

  it("never describes time away in an example week built only from Flex days", () => {
    for (const w of WEEK_SCENARIOS.filter((w) => w.items.every((i) => i.service.startsWith("flex")))) {
      for (const word of ["errand", "appointment", "doctor", "gym", "run ", "head out"]) expect(w.story.toLowerCase().includes(word), `${w.key}: ${word}`).toBe(false);
    }
  });
});
