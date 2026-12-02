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
  await cancelTourRegistration(db, str("id"), { actor }, { baseUrl: await baseUrl() });
  revalidatePath("/admin/tours");
  revalidatePath("/book-a-tour");
  return "Sign-up cancelled (the family isn’t emailed). If anyone was on the waitlist, the first family got the place and was emailed.";
});

export const tourAttendanceAction = adminAction("families.manage", async ({ db, actor, str }) => {
  const v = str("attendance");
  if (!["attended", "no_show", ""].includes(v)) throw new OpsError("invalid", "Choose came or didn’t come.");
  await setTourAttendance(db, actor, str("id"), (v || null) as "attended" | "no_show" | null);
  revalidatePath("/admin/tours");
  return v === "attended" ? "Marked as came." : v === "no_show" ? "Marked as didn’t come." : "Cleared.";
});

export const createTourInviteAction = adminAction("families.manage", async ({ db, actor, str, num }) => {
  const { createTourInvite, tourTimeLabel } = await import("@/lib/ops/private-tours");
  const options = [1, 2, 3, 4, 5, 6].map((n) => ({ date: str(`date${n}`), time: str(`time${n}`) }));
  const inv = await createTourInvite(db, actor, { name: str("name"), email: str("email"), phone: str("phone") || null, note: str("note") || null, options, minutes: num("minutes") ?? 45, baseUrl: await baseUrl() });
  revalidatePath("/admin/tours");
  return `Invitation sent to ${inv.email} with ${inv.options.length} time${inv.options.length === 1 ? "" : "s"} (${inv.options.map((o) => tourTimeLabel(o)).join("; ")}).`;
});

export const resendTourInviteAction = adminAction("families.manage", async ({ db, str }) => {
  const { eq } = await import("drizzle-orm");
  const { tourInvites } = await import("@/lib/db/schema");
  const { sendTourInvite } = await import("@/lib/ops/private-tours");
  const [inv] = await db.select().from(tourInvites).where(eq(tourInvites.id, str("id")));
  if (!inv || inv.status === "cancelled") throw new OpsError("invalid", "That invitation is closed.");
  await sendTourInvite(db, inv, await baseUrl());
  return `Invitation re-sent to ${inv.email}.`;
});

export const cancelTourInviteAction = adminAction("families.manage", async ({ db, actor, str }) => {
  const { cancelTourInvite } = await import("@/lib/ops/private-tours");
  await cancelTourInvite(db, actor, str("id"));
  revalidatePath("/admin/tours");
  return "Invitation withdrawn. The family’s link no longer works (they aren’t emailed).";
});

export const inviteAttendanceAction = adminAction("families.manage", async ({ db, actor, str }) => {
  const v = str("attendance");
  if (!["attended", "no_show", ""].includes(v)) throw new OpsError("invalid", "Choose came or didn’t come.");
  const { setInviteAttendance } = await import("@/lib/ops/private-tours");
  await setInviteAttendance(db, actor, str("id"), (v || null) as "attended" | "no_show" | null);
  revalidatePath("/admin/tours");
  return v === "attended" ? "Marked as came." : v === "no_show" ? "Marked as didn’t come." : "Cleared.";
});

export const addTourGuestAction = adminAction("families.manage", async ({ db, actor, str }) => {
  const { addTourGuest } = await import("@/lib/ops/tours");
  const r = await addTourGuest(db, actor, { tourDate: str("date"), name: str("name"), email: str("email") || null, phone: str("phone") || null, message: str("message") || null });
  revalidatePath("/admin/tours");
  revalidatePath("/book-a-tour");
  return `${r.name} added to the tour (no email sent).`;
});
