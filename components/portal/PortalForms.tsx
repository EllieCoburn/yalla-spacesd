"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { cancelItemAction, previewCancelAction, type CancelPreviewState, createAccountAction,
  resendConfirmationAction, requestLinkAction, setPasswordAction, signOutOtherDevicesAction, signFormAction, signInAction, updateCareAction, type PortalState } from "@/app/(site)/portal/actions";

const field = "w-full border-0 border-b border-ink/20 bg-transparent px-0 py-2.5 text-[1rem] focus:border-blue focus:ring-0 focus:outline-none";

function Submit({ children, variant = "solid", pending: pendingLabel }: { children: string; variant?: "solid" | "outline"; pending?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      disabled={pending}
      className={
        variant === "solid"
          ? "h-12 rounded-full bg-ink px-7 text-[0.9rem] text-chalk transition-colors duration-500 hover:bg-blue disabled:opacity-40"
          : "h-10 rounded-full border border-ink/25 px-5 text-[0.82rem] transition-colors hover:border-ink disabled:opacity-40"
      }
    >
      {pending ? (pendingLabel ?? "One moment…") : children}
    </button>
  );
}

function Message({ state }: { state: PortalState }) {
  if (!state) return null;
  if (state.error)
    return (
      <p role="alert" className="text-[0.85rem] text-oxblood">
        {state.error}
      </p>
    );
  return state.message ? (
    <div role="status" className="text-[0.85rem] text-ink-soft">
      {state.message}
      {state.devLink ? (
        <p className="mt-2 text-[0.75rem] break-all">
          Local preview — the email was captured, not sent:{" "}
          <a href={state.devLink} className="text-blue underline">
            open sign-in link
          </a>
        </p>
      ) : null}
    </div>
  ) : null;
}

export function SignInForm({ next }: { next?: string }) {
  const [state, action] = useActionState(requestLinkAction, undefined);
  return (
    <form action={action} className="mt-10 space-y-6">
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="block">
        <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">Email</span>
        <input type="email" name="email" required autoComplete="email" placeholder="you@example.com" className={`${field} placeholder:text-ink/25`} />
      </label>
      <Submit pending="Sending…">Email me a sign-in link</Submit>
      <Message state={state} />
    </form>
  );
}

export function CareForm({ childId, care }: { childId: string; care: { allergies: string | null; medicalNotes: string | null; careNotes: string | null } }) {
  const [state, action] = useActionState(updateCareAction, undefined);
  return (
    <form action={action} className="mt-5 space-y-4">
      <input type="hidden" name="childId" value={childId} />
      {(
        [
          ["allergies", "Allergies"],
          ["medicalNotes", "Medical notes"],
          ["careNotes", "Care notes (rest, comfort, routines)"],
        ] as const
      ).map(([k, l]) => (
        <label key={k} className="block">
          <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">{l}</span>
          <textarea name={k} rows={2} defaultValue={care[k] ?? ""} className={`${field} resize-none`} />
        </label>
      ))}
      <Submit variant="outline" pending="Saving…">
        Save care information
      </Submit>
      <Message state={state} />
    </form>
  );
}

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * Cancel one child's session. The family first sees exactly what returns to their Yalla Wallet (worked out on the
 * server by the same engine that runs the cancellation), then confirms that amount. If it changed in the meantime,
 * nothing is cancelled and the new amount is shown to confirm again.
 */
export function CancelForm({ itemId }: { itemId: string; label?: string; credit?: boolean }) {
  const [state, action] = useActionState(cancelItemAction, undefined);
  const [preview, setPreview] = useState<CancelPreviewState | null>(null);
  const [loading, startLoading] = useTransition();
  const load = () => startLoading(async () => setPreview(await previewCancelAction(itemId)));
  // A failed confirmation (usually "the amount has changed") reloads the preview so the family sees the new amount.
  useEffect(() => {
    if (state && !state.ok && preview) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.at]);

  if (state?.ok) return <p className="max-w-xs text-right text-[0.82rem] text-blue">{state.message}</p>;
  if (!preview)
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" onClick={load} disabled={loading} className="h-10 rounded-full border border-ink/25 px-5 text-[0.82rem] transition-colors hover:border-ink disabled:opacity-40">
          {loading ? "One moment…" : "Cancel"}
        </button>
      </div>
    );
  if (!preview.ok)
    return (
      <div className="flex max-w-xs flex-col items-end gap-2 text-right">
        <p role="alert" className="text-[0.85rem] text-oxblood">
          {preview.error}
        </p>
        <button type="button" onClick={() => setPreview(null)} className="text-[0.8rem] text-ink-soft underline underline-offset-4">
          Close
        </button>
      </div>
    );
  const p = preview;
  const lostDiscount = p.siblings.filter((x) => x.changeCents > 0);
  return (
    <div role="dialog" aria-label="Cancel this booking?" className="w-full max-w-sm border border-line bg-chalk p-5 text-left sm:w-96">
      <p className="font-display text-[1.15rem] text-ink">Cancel this booking?</p>
      <p className="mt-2 text-[0.88rem] text-ink">
        {p.child} · {p.label}
      </p>
      <p className="text-[0.8rem] text-ink-soft">{p.time}</p>
      <dl className="mt-4 space-y-1.5 text-[0.88rem]">
        <div className="flex justify-between gap-4">
          <dt className="text-ink-soft">Amount paid for this booking</dt>
          <dd className="text-ink">{money(p.paidCents)}</dd>
        </div>
        {p.eligible && !p.review
          ? lostDiscount.map((x) => (
              <div key={x.child + x.label} className="flex justify-between gap-4">
                <dt className="text-ink-soft">Sibling discount adjustment for {x.child}</dt>
                <dd className="text-ink">−{money(x.changeCents)}</dd>
              </div>
            ))
          : null}
        <div className="flex justify-between gap-4 border-t border-line pt-1.5">
          <dt className="text-ink">Yalla Wallet credit</dt>
          <dd className="font-medium text-ink">{p.review ? "To be confirmed" : money(p.creditCents)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-[0.82rem] leading-relaxed text-ink-soft">
        {p.review
          ? "Our team needs to take a quick look at the payment on this booking. Your child’s spot is released right away, and we’ll let you know what returns to your Yalla Wallet."
          : !p.eligible
            ? `This booking is less than ${p.cutoff} hours away, so it isn’t eligible for Yalla Wallet credit. If your child is unwell or something unexpected came up, please reply to your cancellation email and let us know.`
            : p.summary}
      </p>
      {state && !state.ok ? (
        <p role="alert" className="mt-3 text-[0.82rem] text-oxblood">
          {state.error}
        </p>
      ) : null}
      <form action={action} className="mt-5 flex flex-wrap justify-end gap-2">
        <input type="hidden" name="itemId" value={itemId} />
        {p.review ? null : <input type="hidden" name="expectedCents" value={p.creditCents} />}
        <button type="button" onClick={() => setPreview(null)} className="h-10 rounded-full border border-ink/25 px-5 text-[0.82rem] transition-colors hover:border-ink">
          Keep booking
        </button>
        <Submit pending="Cancelling…">{p.creditCents > 0 && !p.review ? `Cancel and receive ${money(p.creditCents)}` : "Cancel booking"}</Submit>
      </form>
    </div>
  );
}

export function SignForm({ templateId, childId, requiresSignature, body, version }: { templateId: string; childId: string | null; requiresSignature: boolean; body: string; version: number }) {
  const [state, action] = useActionState(signFormAction, undefined);
  if (state?.ok) return <p className="mt-3 text-[0.85rem] text-blue">{state.message}</p>;
  return (
    <form action={action} className="mt-4 space-y-3">
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="childId" value={childId ?? ""} />
      <div className="max-h-40 overflow-y-auto border border-line bg-chalk p-3 text-[0.82rem] whitespace-pre-wrap text-ink-soft">{body}</div>
      <p className="eyebrow text-[0.55rem] text-ink-soft">Version {version}</p>
      {requiresSignature ? (
        <label className="block">
          <span className="text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase">Type your full name to sign</span>
          <input name="signatureText" required className={field} />
        </label>
      ) : null}
      <label className="flex items-start gap-2.5 text-[0.85rem]">
        <input type="checkbox" name="consent" required className="mt-1 h-4 w-4" />
        {requiresSignature ? "I’ve read this and agree to sign electronically." : "I confirm this information."}
      </label>
      <Submit variant="outline" pending="Submitting…">
        {requiresSignature ? "Sign" : "Confirm"}
      </Submit>
      <Message state={state} />
    </form>
  );
}

const label = "block text-[0.7rem] tracking-[0.16em] text-ink-soft uppercase";

function PasswordInput({ name, autoComplete, placeholder }: { name: string; autoComplete: string; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input type={show ? "text" : "password"} name={name} required autoComplete={autoComplete} placeholder={placeholder} minLength={8} className={`${field} pr-14 placeholder:text-ink/25`} />
      <button type="button" onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-0 -translate-y-1/2 text-[0.75rem] text-ink-soft hover:text-ink">
        {show ? "Hide" : "Show"}
      </button>
    </div>
  );
}

/** Email and password. */
export function PasswordSignInForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signInAction, undefined);
  return (
    <form action={action} className="mt-10 space-y-6">
      <input type="hidden" name="next" value={next ?? ""} />
      <label className="block">
        <span className={label}>Email</span>
        <input type="email" name="email" required autoComplete="email" placeholder="you@example.com" className={`${field} placeholder:text-ink/25`} />
      </label>
      <label className="block">
        <span className={label}>Password</span>
        <PasswordInput name="password" autoComplete="current-password" />
      </label>
      <div className="flex justify-center">
        <Submit pending="Signing in…">Sign in</Submit>
      </div>
      <Message state={state} />
    </form>
  );
}

/** A new family: the guardian, a password, and their children. */
export function CreateAccountForm({ invite, email, firstName, lastName, childrenRequired }: { invite: string; email: string; firstName?: string; lastName?: string; childrenRequired: boolean }) {
  const [state, action] = useActionState(createAccountAction, undefined);
  const [rows, setRows] = useState([0]);
  return (
    <form action={action} className="mt-10 space-y-6">
      <input type="hidden" name="invite" value={invite} />
      <div className="grid gap-6 sm:grid-cols-2">
        <label className="block">
          <span className={label}>First name</span>
          <input name="firstName" required autoComplete="given-name" defaultValue={firstName} className={field} />
        </label>
        <label className="block">
          <span className={label}>Last name</span>
          <input name="lastName" required autoComplete="family-name" defaultValue={lastName} className={field} />
        </label>
      </div>
      <label className="block">
        <span className={label}>Email</span>
        <input type="email" value={email} readOnly autoComplete="email" className={`${field} text-ink-soft`} />
        <span className="mt-1 block text-[0.78rem] text-ink-soft">Your invitation was sent to this address, so it’s already confirmed.</span>
      </label>
      <label className="block">
        <span className={label}>Mobile</span>
        <input type="tel" name="phone" required autoComplete="tel" className={field} />
      </label>
      <label className="block">
        <span className={label}>Password</span>
        <PasswordInput name="password" autoComplete="new-password" placeholder="At least 8 characters" />
      </label>

      <fieldset className="border-t border-line pt-6">
        <legend className="display pr-3 text-[1.4rem]">Your children</legend>
        <p className="mt-1 text-[0.85rem] text-ink-soft">
          {childrenRequired ? "Add at least one child. You can add more children, and their care details, anytime in the portal." : "We already have your children on file. Add anyone new here, or anytime in the portal."}
        </p>
        <div className="mt-4 space-y-5">
          {rows.map((r, i) => (
            <div key={r} className="grid grid-cols-2 items-end gap-4 sm:grid-cols-[1fr_1fr_10rem_auto]">
              <label className="block">
                <span className={label}>Child’s first name</span>
                <input name="childFirstName" required={childrenRequired && i === 0} autoComplete="off" className={field} />
              </label>
              <label className="block">
                <span className={label}>Last name</span>
                <input name="childLastName" required={childrenRequired && i === 0} autoComplete="off" defaultValue={i === 0 ? lastName : undefined} className={field} />
              </label>
              <label className="block">
                <span className={label}>Date of birth</span>
                <input type="date" name="childBirthDate" required={childrenRequired && i === 0} max={new Date().toISOString().slice(0, 10)} className={field} />
              </label>
              {rows.length > 1 ? (
                <button type="button" onClick={() => setRows((x) => x.filter((k) => k !== r))} className="pb-3 text-left text-[0.8rem] text-ink-soft hover:text-ink" aria-label="Remove this child">
                  Remove
                </button>
              ) : (
                <span className="hidden sm:block" />
              )}
            </div>
          ))}
        </div>
        {rows.length < 8 ? (
          <button type="button" onClick={() => setRows((x) => [...x, Math.max(...x) + 1])} className="mt-4 text-[0.88rem] text-blue underline-offset-4 hover:underline">
            + Add another child
          </button>
        ) : null}
      </fieldset>

      <div className="flex justify-center">
        <Submit pending="Creating your account…">Create account</Submit>
      </div>
      <Message state={state} />
    </form>
  );
}

/** "Didn't get it? Send it again" for the confirm-your-email banner. */
export function ResendConfirmationForm() {
  const [state, action] = useActionState(resendConfirmationAction, undefined);
  return (
    <form action={action} className="inline">
      <button className="text-[0.88rem] text-ink underline underline-offset-4 hover:text-blue">Send the link again</button>
      <Message state={state} />
    </form>
  );
}

export function SetPasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [state, action] = useActionState(setPasswordAction, undefined);
  return (
    <form action={action} className="space-y-6">
      <label className="block">
        <span className={label}>{hasPassword ? "New password" : "Password"}</span>
        <PasswordInput name="password" autoComplete="new-password" placeholder="At least 8 characters" />
      </label>
      <label className="block">
        <span className={label}>Confirm password</span>
        <PasswordInput name="confirm" autoComplete="new-password" />
      </label>
      <Submit pending="Saving…">{hasPassword ? "Change password" : "Set password"}</Submit>
      <Message state={state} />
    </form>
  );
}

/** Signs out every other device (a lost phone, a shared computer). */
export function SignOutOthersForm() {
  const [state, action] = useActionState(signOutOtherDevicesAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <button className="h-11 rounded-full border border-ink/25 px-6 text-[0.88rem] hover:border-ink">Sign out on every other device</button>
      <Message state={state} />
    </form>
  );
}
