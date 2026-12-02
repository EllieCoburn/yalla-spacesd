"use client";

import { useActionState, useState } from "react";
import { signUpForTourAction, type TourSignupState } from "@/app/(site)/book-a-tour/actions";
import { Mark } from "@/components/brand/Mark";
import { programs } from "@/content/programs";
import { Field, SendButton } from "./TourForm";

export type TourOption = { date: string; label: string; spotsLeft: number; open: boolean; waitlistOpen: boolean; closed: boolean; closedReason: string | null };

const legend = "text-[0.7rem] tracking-[0.18em] text-ink-soft uppercase";

/** Group tour sign-up: choose one of the upcoming dates, then your details. */
export function GroupTourForm({ tours }: { tours: TourOption[] }) {
  const [state, action] = useActionState<TourSignupState, FormData>(signUpForTourAction, undefined);
  const firstOpen = (tours.find((t) => t.open) ?? tours.find((t) => t.waitlistOpen))?.date ?? "";
  const [date, setDate] = useState(firstOpen);
  const [interests, setInterests] = useState<string[]>([]);

  if (state?.ok) {
    const t = tours.find((x) => x.date === state.date);
    return (
      <div className="flex min-h-[24rem] flex-col items-center justify-center text-center">
        <Mark name="arch" className="h-14 w-auto text-blue" />
        <h3 className="display mt-8 text-[2.2rem]">{state.waitlist ? "You’re on the waitlist." : "You’re signed up."}</h3>
        <p className="mt-4 max-w-sm text-ink-soft">
          {state.waitlist ? (
            <>The tour {t ? <>on {t.label}</> : null} is full. If a spot opens, it’s yours, and we’ll email you{state.email ? <> at {state.email}</> : null} right away.</>
          ) : (
            <>
              See you {t ? <>on {t.label}</> : "soon"} at 4:30pm. We’ve sent the details{state.email ? <> to {state.email}</> : null}, and we’ll send a reminder the evening before.
            </>
          )}
        </p>
      </div>
    );
  }

  if (!tours.some((t) => t.open || t.waitlistOpen))
    return (
      <p className="text-ink-soft">
        All of our upcoming group tours are full. Please check back soon, or email <a href="mailto:hello@yallaspacesd.com" className="underline decoration-blue/40 underline-offset-4">hello@yallaspacesd.com</a>.
      </p>
    );

  return (
    <form action={action} className="relative space-y-8">
      <input type="hidden" name="interests" value={interests.map((s) => programs.find((p) => p.slug === s)?.name ?? s).join(", ")} />
      <input type="text" name="yx_hp" tabIndex={-1} autoComplete="new-password" data-1p-ignore data-lpignore="true" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />

      <fieldset>
        <legend className={legend}>Choose a date</legend>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {tours.map((t) => {
            const on = date === t.date;
            const choosable = t.open || t.waitlistOpen;
            const note = t.closed ? (t.closedReason ? `No tour: ${t.closedReason}` : "No tour this day") : t.waitlistOpen ? "Tour full · Join waitlist" : !t.open ? "Sign-ups closed" : t.spotsLeft <= 2 ? `${t.spotsLeft} ${t.spotsLeft === 1 ? "place" : "places"} left` : "4:30pm";
            return (
              <label
                key={t.date}
                className={`flex gap-3 rounded-2xl border px-4 py-3 transition-colors ${t.waitlistOpen ? "flex-col items-start gap-0.5" : "items-center justify-between"} ${
                  !choosable
                    ? "cursor-not-allowed border-ink/10 text-ink/40"
                    : t.waitlistOpen
                      ? on
                        ? "cursor-pointer border-ink/50 bg-ink/10 text-ink"
                        : "cursor-pointer border-dashed border-ink/20 text-ink/50 hover:border-ink/40"
                      : on
                        ? "cursor-pointer border-ink bg-ink text-chalk"
                        : "cursor-pointer border-ink/20 hover:border-ink/60"
                }`}
              >
                <input type="radio" name="tourDate" value={t.date} checked={on} disabled={!choosable} onChange={() => setDate(t.date)} className="sr-only" />
                <span className="text-[0.95rem]">{t.label}</span>
                <span className={`text-[0.78rem] whitespace-nowrap ${on && t.open ? "text-chalk/80" : "text-ink-soft"} ${!choosable ? "text-ink/40" : ""}`}>{note}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-7 sm:grid-cols-2">
        <Field name="name" required>
          Your name
        </Field>
        <Field name="email" type="email" required>
          Email
        </Field>
        <Field name="phone" type="tel" required>
          Phone
        </Field>
        <Field name="childBirth" type="date" required>
          Child’s date of birth or due date
        </Field>
      </div>

      <fieldset>
        <legend className={legend}>I’m curious about (optional)</legend>
        <div className="mt-4 flex flex-wrap gap-2">
          {programs.map((p) => {
            const on = interests.includes(p.slug);
            return (
              <button
                type="button"
                key={p.slug}
                aria-pressed={on}
                onClick={() => setInterests((xs) => (on ? xs.filter((x) => x !== p.slug) : [...xs, p.slug]))}
                className={`rounded-full border px-4 py-2 text-[0.85rem] transition-all duration-300 ${on ? "border-ink bg-ink text-chalk" : "border-ink/20 hover:border-ink/60"}`}
              >
                {p.name}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="relative block">
        <textarea
          name="message"
          rows={2}
          placeholder="Anything else"
          className="peer w-full resize-none border-0 border-b border-ink/20 bg-transparent px-0 pt-6 pb-2.5 text-[1rem] text-ink placeholder-transparent focus:border-blue focus:ring-0 focus:outline-none"
        />
        <span className="pointer-events-none absolute top-0 left-0 text-[0.7rem] tracking-[0.18em] text-ink-soft uppercase transition-all peer-placeholder-shown:top-6 peer-placeholder-shown:text-[0.95rem] peer-placeholder-shown:tracking-normal peer-placeholder-shown:normal-case peer-focus:top-0 peer-focus:text-[0.7rem] peer-focus:tracking-[0.18em] peer-focus:uppercase">
          Anything you’d like us to know (optional)
        </span>
      </label>

      {state?.error ? (
        <p role="alert" className="text-center text-[0.9rem] text-oxblood">
          {state.error}
        </p>
      ) : null}
      <div className="flex justify-center">
        <SendButton className="inline-flex h-14 w-full items-center justify-center rounded-full bg-ink text-[0.95rem] tracking-[0.04em] text-chalk transition-colors duration-500 hover:bg-blue sm:w-auto sm:px-10">{tours.find((t) => t.date === date)?.waitlistOpen ? "Join the waitlist" : "Sign up for this tour"}</SendButton>
      </div>
    </form>
  );
}
