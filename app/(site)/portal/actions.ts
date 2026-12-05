"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { OpsError } from "@/lib/audit";
import { getDb } from "@/lib/db";
import { claimPortal, redeemFamilyLink, revokeOtherFamilySessions, sendEmailConfirmation, registerFamilyAccount, requestMagicLink, revokeFamilySession, safeNextPath, setFamilyPassword, signInWithPassword } from "@/lib/family-auth";
import { familyCancelItem, familySignForm, familyUpdateCare, previewFamilyCancel } from "@/lib/ops/public-booking";
import { usd } from "@/lib/ops/billing";
import { resolveOffer } from "@/lib/ops/yalla-cancellations";
import { guardianActor } from "@/lib/family-auth";
import { clearFamilyCookie, getGuardian, requestContext, setFamilyCookie } from "./session";
import { allow, throttle } from "@/lib/rate-limit";

export type PortalState = { ok?: boolean; error?: string; message?: string; devLink?: string; at?: number } | undefined;

const safeNext = (n: unknown) => safeNextPath(n);

export async function requestLinkAction(_: PortalState, form: FormData): Promise<PortalState> {
  const email = String(form.get("email") ?? "").slice(0, 200);
  const next = safeNext(form.get("next"));
  const { baseUrl, ip } = await requestContext();
  // Over the limit, nothing is sent, but the reply is the same (it never reveals whether an email is known).
  const { devLink } = (await allow(getDb(), "signInLinkIp", ip)) ? await requestMagicLink(getDb(), email, baseUrl, next) : { devLink: undefined };
  return {
    ok: true,
    message: "If that email belongs to a Yalla family, a sign-in link is on its way. It works once, for 20 minutes.",
    devLink: devLink ? (devLink.includes("&next=") ? devLink : `${devLink}&next=${encodeURIComponent(next)}`) : undefined,
    at: Date.now(),
  };
}

export async function redeemAction(form: FormData) {
  const token = String(form.get("token") ?? "");
  const next = safeNext(form.get("next"));
  const r = await redeemFamilyLink(getDb(), token);
  if (!r) redirect("/portal?expired=1");
  await setFamilyCookie(r.session);
  redirect(next);
}

/** Email and password sign-in. Stays signed in on this browser until signing out. */
export async function signInAction(_: PortalState, form: FormData): Promise<PortalState> {
  const next = safeNext(form.get("next"));
  const { baseUrl, ip } = await requestContext();
  let session: string;
  try {
    await throttle(getDb(), "familySignInIp", ip, "Too many sign-in attempts from this connection. Please wait 15 minutes and try again.");
    await throttle(getDb(), "familySignInEmail", String(form.get("email") ?? ""), "Too many sign-in attempts for this email. Please wait 15 minutes, or reset your password.");
    const r = await signInWithPassword(getDb(), { email: String(form.get("email") ?? "").slice(0, 200), password: String(form.get("password") ?? ""), baseUrl, ip });
    if ("emailed" in r)
      return {
        ok: true,
        message: "You haven’t set a password yet. We’ve emailed you a link to set one. It works once, for 20 minutes.",
        devLink: r.devLink,
        at: Date.now(),
      };
    session = r.session;
  } catch (e) {
    if (e instanceof OpsError) return { ok: false, error: e.message, at: Date.now() };
    throw e;
  }
  await setFamilyCookie(session);
  redirect(next);
}

/** Create a Family Portal account from an invitation (with at least one child) and sign in. */
export async function createAccountAction(_: PortalState, form: FormData): Promise<PortalState> {
  const { baseUrl, ip } = await requestContext();
  const firsts = form.getAll("childFirstName").map(String);
  const lasts = form.getAll("childLastName").map(String);
  const births = form.getAll("childBirthDate").map(String);
  let session: string;
  try {
    await throttle(getDb(), "signUpIp", ip, "Too many attempts from this connection. Please try again in an hour, or call us at 619.775.4008.");
    const r = await registerFamilyAccount(
      getDb(),
      {
        inviteToken: String(form.get("invite") ?? ""),
        firstName: String(form.get("firstName") ?? "").slice(0, 80),
        lastName: String(form.get("lastName") ?? "").slice(0, 80),
        email: "",
        phone: String(form.get("phone") ?? "").slice(0, 40),
        password: String(form.get("password") ?? ""),
        children: firsts.slice(0, 12).map((n, i) => ({ firstName: n.slice(0, 80), lastName: (lasts[i] ?? "").slice(0, 80), birthDate: births[i] ?? "" })),
      },
      baseUrl,
    );
    session = r.session;
  } catch (e) {
    if (e instanceof OpsError) return { ok: false, error: e.message, at: Date.now() };
    throw e;
  }
  await setFamilyCookie(session);
  redirect("/portal/home?welcome=1");
}

/** "Open my Family Portal" on a new family's booking confirmation page (works once, soon after booking). */
export async function claimPortalAction(form: FormData) {
  const ref = String(form.get("ref") ?? "").slice(0, 40);
  const k = String(form.get("k") ?? "").slice(0, 80);
  const pass = String(form.get("pass") ?? "").slice(0, 80);
  const session = await claimPortal(getDb(), pass ? { playPass: pass } : { booking: ref }, k);
  if (!session) redirect("/portal?claim=expired");
  await setFamilyCookie(session);
  redirect(pass ? "/portal/home?welcome=playpass" : "/portal/home?welcome=booking");
}

/** Re-sends the "confirm your email" link to the signed-in guardian. */
export async function resendConfirmationAction(_: PortalState): Promise<PortalState> {
  const g = await getGuardian();
  if (!g) return { ok: false, error: "Please sign in again.", at: Date.now() };
  const { baseUrl } = await requestContext();
  if (!(await allow(getDb(), "signInLinkEmail", g.email))) return { ok: false, error: "We’ve sent a few already. Please check your inbox (and spam folder), or try again in an hour.", at: Date.now() };
  const r = await sendEmailConfirmation(getDb(), g.guardianId, baseUrl);
  return { ok: true, message: `Sent! Check ${g.email} for the link.`, devLink: r.devLink, at: Date.now() };
}

/** Signs this guardian out on every other device (a lost phone, a shared computer). */
export async function signOutOtherDevicesAction(_: PortalState): Promise<PortalState> {
  return run(async () => {
    const g = await guardianOrFail();
    await revokeOtherFamilySessions(getDb(), g.guardianId, g.sessionId);
    return "Signed out on every other device.";
  });
}

export async function setPasswordAction(_: PortalState, form: FormData): Promise<PortalState> {
  return run(async () => {
    const g = await guardianOrFail();
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) throw new OpsError("invalid", "The two passwords don’t match.");
    await setFamilyPassword(getDb(), g, password);
    return "Password saved. You can now sign in with your email and password.";
  });
}

export async function signOutAction() {
  const g = await getGuardian();
  if (g) await revokeFamilySession(getDb(), g.sessionId);
  await clearFamilyCookie();
  redirect("/portal");
}

async function run(fn: () => Promise<string>): Promise<PortalState> {
  try {
    const message = await fn();
    // e.g. a cancellation returned money to the Yalla Wallet: the email goes now that it's saved.
    const { sendSavedWalletCreditEmails } = await import("@/lib/admin/action");
    await sendSavedWalletCreditEmails();
    revalidatePath("/portal/home");
    return { ok: true, message, at: Date.now() };
  } catch (e) {
    if (e instanceof OpsError) return { ok: false, error: e.message, at: Date.now() };
    console.error("[portal action failed]", (e as Error).message?.slice(0, 200));
    return { ok: false, error: "Something went wrong and nothing was changed. Please try again.", at: Date.now() };
  }
}

async function guardianOrFail() {
  const g = await getGuardian();
  if (!g) throw new OpsError("signed_out", "Your session has ended. Please sign in again.");
  return g;
}

export async function updateCareAction(_: PortalState, form: FormData): Promise<PortalState> {
  return run(async () => {
    const g = await guardianOrFail();
    await familyUpdateCare(getDb(), g, String(form.get("childId")), {
      allergies: String(form.get("allergies") ?? "").slice(0, 1000),
      medicalNotes: String(form.get("medicalNotes") ?? "").slice(0, 2000),
      careNotes: String(form.get("careNotes") ?? "").slice(0, 2000),
    });
    return "Saved. Yalla’s team will see the update.";
  });
}

export type CancelPreviewState =
  | { ok: true; eligible: boolean; cutoff: number; child: string; label: string; time: string; paidCents: number; creditCents: number; review: boolean; siblings: { child: string; label: string; changeCents: number }[]; summary: string }
  | { ok: false; error: string };

/** What cancelling would return, before the family confirms. The same calculation the cancellation runs. */
export async function previewCancelAction(itemId: string): Promise<CancelPreviewState> {
  try {
    const g = await guardianOrFail();
    return { ok: true, ...(await previewFamilyCancel(getDb(), g, String(itemId))) };
  } catch (e) {
    if (e instanceof OpsError) return { ok: false, error: e.message };
    console.error("[portal cancel preview failed]", (e as Error).message?.slice(0, 200));
    return { ok: false, error: "We couldn’t work out this cancellation just now. Please try again." };
  }
}

/** Cancels with the amount the family saw. If it changed in the meantime, nothing happens and they see the new amount. */
export async function cancelItemAction(_: PortalState, form: FormData): Promise<PortalState> {
  const itemId = String(form.get("itemId") ?? "");
  const state = await run(async () => {
    const g = await guardianOrFail();
    const expected = form.get("expectedCents");
    const r = await familyCancelItem(getDb(), g, String(form.get("itemId")), new Date(), { expectedCreditCents: expected === null || expected === "" ? undefined : Number(expected) });
    if (r.review) return "Cancelled, and the spot is released. Our team is reviewing the payment on this booking, and we’ll let you know what returns to your Yalla Wallet.";
    return r.credited
      ? `Cancelled. ${usd(r.credited)} is back in your Yalla Wallet.`
      : r.late
        ? "Cancelled. This cancellation wasn’t eligible for credit. If your child is unwell, please reply to your cancellation email and let us know."
        : "Cancelled.";
  });
  // The cancelled row re-renders without the form, so the result is shown at the top of the page instead.
  if (state?.ok) redirect(`/portal/home?tab=bookings&cancelled=${encodeURIComponent(itemId)}`);
  return state;
}

export async function signFormAction(_: PortalState, form: FormData): Promise<PortalState> {
  return run(async () => {
    const g = await guardianOrFail();
    const ctx = await requestContext();
    await familySignForm(getDb(), g, {
      templateId: String(form.get("templateId")),
      childId: form.get("childId") ? String(form.get("childId")) : null,
      signatureText: String(form.get("signatureText") ?? "").slice(0, 120),
      consent: form.get("consent") === "on",
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return "Thank you — received.";
  });
}

/** After Yalla cancels: the family chooses Yalla Wallet credit (plus the bonus) or a full refund. */
export async function chooseOfferAction(_: PortalState, form: FormData): Promise<PortalState> {
  const choice = String(form.get("choice"));
  const res = await run(async () => {
    const g = await guardianOrFail();
    if (choice !== "credit" && choice !== "refund") throw new OpsError("invalid", "Choose credit or a refund.");
    await resolveOffer(getDb(), guardianActor(g), { offerId: String(form.get("offerId")), familyId: g.familyId, choice });
    revalidatePath("/portal", "layout");
    return "Done.";
  });
  if (res?.ok) redirect(`/portal/wallet?chosen=${choice}`);
  return res;
}

/** An online form: answers (including drawn signature and initials) are checked on the server. */
export async function submitOnlineFormAction(_: PortalState, form: FormData): Promise<PortalState> {
  let answers: Record<string, string> = {};
  try {
    const parsed = JSON.parse(String(form.get("answers") ?? "{}"));
    if (parsed && typeof parsed === "object") answers = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
  } catch {
    return { ok: false, error: "Something went wrong reading the form. Please try again.", at: Date.now() };
  }
  const res = await run(async () => {
    const g = await guardianOrFail();
    const ctx = await requestContext();
    await familySignForm(getDb(), g, {
      templateId: String(form.get("templateId")),
      childId: String(form.get("childId") || "") || null,
      signatureText: String(form.get("signatureText") ?? ""),
      consent: form.get("consent") === "on",
      answers,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    revalidatePath("/portal", "layout");
    return "Signed.";
  });
  if (res?.ok) redirect("/portal/home?tab=forms&signed=1");
  return res;
}

/** A parent's reply on their child's day feed, seen by the team that day. */
export async function feedReplyAction(_: PortalState, form: FormData): Promise<PortalState> {
  return run(async () => {
    const g = await guardianOrFail();
    const { familyReply } = await import("@/lib/ops/day-feed");
    await familyReply(getDb(), g, String(form.get("childId") ?? ""), String(form.get("body") ?? ""));
    revalidatePath("/portal/home");
    return "Sent to the team.";
  });
}

/**
 * Pay what's left on an invoice by card, from the Payments tab. Anything in the family's Yalla Wallet is used first.
 * Goes straight to checkout, or back to Payments when the wallet covered it.
 */
export async function payInvoiceAction(form: FormData) {
  const g = await getGuardian();
  if (!g) redirect("/portal?signin=1&next=%2Fportal%2Fhome%3Ftab%3Dpayments");
  const invoiceId = String(form.get("invoiceId") ?? "");
  const back = "/portal/home?tab=payments";
  let to: string;
  try {
    if (!g.canViewBilling) throw new OpsError("forbidden", "Billing isn’t shared with your sign-in. Please ask the family’s primary contact to pay.");
    const db = getDb();
    const { invoices } = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const [inv] = await db.select({ familyId: invoices.familyId }).from(invoices).where(eq(invoices.id, invoiceId));
    if (!inv || inv.familyId !== g.familyId) throw new OpsError("not_found", "We couldn’t find that invoice.");
    const { payInvoiceOnline } = await import("@/lib/ops/billing");
    const r = await payInvoiceOnline(db, guardianActor(g), invoiceId, (await requestContext()).baseUrl);
    to = r.url ?? `${back}&paid=${encodeURIComponent(r.invoiceNumber)}`;
  } catch (e) {
    if (!(e instanceof OpsError)) {
      console.error("[portal pay failed]", (e as Error).message?.slice(0, 200));
      to = `${back}&payError=${encodeURIComponent("Something went wrong and nothing was charged. Please try again.")}`;
    } else to = `${back}&payError=${encodeURIComponent(e.message)}`;
  }
  revalidatePath("/portal/home");
  redirect(to);
}
