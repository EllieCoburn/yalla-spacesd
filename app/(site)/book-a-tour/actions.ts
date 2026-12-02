"use server";

import { revalidatePath } from "next/cache";
import { OpsError } from "@/lib/audit";
import { getDb, isDbConfigured } from "@/lib/db";
import { validLinkKey } from "@/lib/links";
import { cancelTourRegistration, registerForTour } from "@/lib/ops/tours";
import { requestContext } from "../portal/session";

export type TourSignupState = { ok?: boolean; date?: string; email?: string; waitlist?: boolean; error?: string; at?: number } | undefined;

const FALLBACK = "We couldn’t sign you up just now. Please email hello@yallaspacesd.com or call 619.775.4008.";

/** A family signs up for a group tour from the Book a tour page. */
export async function signUpForTourAction(_: TourSignupState, form: FormData): Promise<TourSignupState> {
  const v = (k: string) => String(form.get(k) ?? "").trim();
  // Hidden field people never see; a filled one is treated as automated and quietly ignored.
  if (v("yx_hp")) return { ok: true, date: v("tourDate"), at: Date.now() };
  if (!isDbConfigured()) return { error: FALLBACK, at: Date.now() };
  if (!v("tourDate")) return { error: "Please choose a tour date.", at: Date.now() };
  try {
    const { baseUrl, ip } = await requestContext();
    const r = await registerForTour(getDb(), {
      tourDate: v("tourDate"),
      name: v("name"),
      email: v("email"),
      phone: v("phone"),
      childBirth: v("childBirth") || null,
      interests: v("interests") || null,
      message: v("message") || null,
      ip,
      baseUrl,
    });
    revalidatePath("/book-a-tour");
    return { ok: true, date: r.tourDate, email: r.email, waitlist: r.status === "waitlist", at: Date.now() };
  } catch (e) {
    if (e instanceof OpsError) return { error: e.message, at: Date.now() };
    console.error("[tour sign-up failed]", (e as Error).message?.slice(0, 200));
    return { error: FALLBACK, at: Date.now() };
  }
}

export type TourCancelState = { ok?: boolean; error?: string } | undefined;

/** Cancelling from the private link in the confirmation email. */
export async function cancelTourAction(_: TourCancelState, form: FormData): Promise<TourCancelState> {
  const id = String(form.get("r") ?? "").slice(0, 60);
  const key = String(form.get("k") ?? "");
  if (!isDbConfigured() || !validLinkKey("tour", id, key)) return { error: "This link isn’t valid. Please use the link in your email." };
  try {
    const { baseUrl } = await requestContext();
    await cancelTourRegistration(getDb(), id, { family: true }, { baseUrl });
    revalidatePath("/book-a-tour");
    return { ok: true };
  } catch (e) {
    return { error: e instanceof OpsError ? e.message : FALLBACK };
  }
}

export type PrivateTourState = { ok?: boolean; at?: string; released?: boolean; error?: string; t?: number } | undefined;

/** A family picks (or changes) their private tour time from their personal link. */
export async function bookPrivateTourAction(_: PrivateTourState, form: FormData): Promise<PrivateTourState> {
  const v = (k: string) => String(form.get(k) ?? "").trim();
  const id = v("i").slice(0, 60);
  if (!isDbConfigured() || !validLinkKey("tourinvite", id, v("k"))) return { error: "This link isn’t valid. Please use the link in your email.", t: Date.now() };
  if (!v("at")) return { error: "Please choose a time.", t: Date.now() };
  try {
    const { baseUrl } = await requestContext();
    const { bookTourInvite } = await import("@/lib/ops/private-tours");
    const inv = await bookTourInvite(getDb(), { id, at: v("at"), phone: v("phone") || null, childBirth: v("childBirth") || null, message: v("message") || null, baseUrl });
    revalidatePath("/book-a-tour/private");
    return { ok: true, at: inv.chosenAt!.toISOString(), t: Date.now() };
  } catch (e) {
    if (e instanceof OpsError) return { error: e.message, t: Date.now() };
    console.error("[private tour booking failed]", (e as Error).message?.slice(0, 200));
    return { error: FALLBACK, t: Date.now() };
  }
}

/** "I can’t make it": frees their time so they can pick another. */
export async function releasePrivateTourAction(_: PrivateTourState, form: FormData): Promise<PrivateTourState> {
  const id = String(form.get("i") ?? "").slice(0, 60);
  if (!isDbConfigured() || !validLinkKey("tourinvite", id, String(form.get("k") ?? ""))) return { error: "This link isn’t valid. Please use the link in your email." };
  const { releaseTourInvite } = await import("@/lib/ops/private-tours");
  await releaseTourInvite(getDb(), id);
  revalidatePath("/book-a-tour/private");
  return { released: true, t: Date.now() };
}
