"use server";

import { revalidatePath } from "next/cache";
import { adminAction } from "@/lib/admin/action";
import { OpsError } from "@/lib/audit";
import { requestMeta } from "@/lib/auth/session";
import { trustedBaseUrl } from "@/lib/base-url";
import { cancelTourRegistration, closeTourDate, reopenTourDate, setTourAttendance } from "@/lib/ops/tours";

async function baseUrl() {
  return trustedBaseUrl((await requestMeta()).host);
}

export const closeTourDateAction = adminAction("families.manage", async ({ db, actor, str, bool }) => {
  const n = await closeTourDate(db, actor, { date: str("date"), reason: str("reason") || null, notify: bool("notify"), baseUrl: await baseUrl() });
  revalidatePath("/admin/tours");
  revalidatePath("/book-a-tour");
  return n ? `Tour called off. ${n} ${n === 1 ? "family was" : "families were"} cancelled${bool("notify") ? " and emailed a link to choose another date" : " (not emailed)"}.` : "Tour called off. Nobody had signed up yet.";
});

export const reopenTourDateAction = adminAction("families.manage", async ({ db, actor, str }) => {
  await reopenTourDate(db, actor, str("date"));
  revalidatePath("/admin/tours");
  revalidatePath("/book-a-tour");
  return "Tour date reopened for sign-ups.";
});

export const cancelTourSignupAction = adminAction("families.manage", async ({ db, actor, str }) => {
  await cancelTourRegistration(db, str("id"), { actor });
  revalidatePath("/admin/tours");
  revalidatePath("/book-a-tour");
  return "Sign-up cancelled (the family isn’t emailed).";
});

export const tourAttendanceAction = adminAction("families.manage", async ({ db, actor, str }) => {
  const v = str("attendance");
  if (!["attended", "no_show", ""].includes(v)) throw new OpsError("invalid", "Choose came or didn’t come.");
  await setTourAttendance(db, actor, str("id"), (v || null) as "attended" | "no_show" | null);
  revalidatePath("/admin/tours");
  return v === "attended" ? "Marked as came." : v === "no_show" ? "Marked as didn’t come." : "Cleared.";
});
