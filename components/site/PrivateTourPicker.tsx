"use client";

import { useActionState, useEffect, useState } from "react";
import { bookPrivateTourAction, releasePrivateTourAction, type PrivateTourState } from "@/app/(site)/book-a-tour/actions";
import { Mark } from "@/components/brand/Mark";
import { Field, SendButton } from "./TourForm";

export type PrivateOption = { at: string; day: string; time: string; past: boolean };

const legend = "text-[0.7rem] tracking-[0.18em] text-ink-soft uppercase";
const primary = "inline-flex h-14 items-center justify-center rounded-full bg-ink px-10 text-[0.95rem] tracking-[0.04em] text-chalk transition-colors duration-500 hover:bg-blue";

/** A family's personal private tour page: only the times staff offered them. */
export function PrivateTourPicker({ i, k, name, note, options, chosen, hasPhone, calendarHref }: { i: string; k: string; name: string; note: string | null; options: PrivateOption[]; chosen: string | null; hasPhone: boolean; calendarHref: string }) {
  const [state, book] = useActionState<PrivateTourState, FormData>(bookPrivateTourAction, undefined);
  const [released, release] = useActionState<PrivateTourState, FormData>(releasePrivateTourAction, undefined);
  // Whichever happened last wins: booking (or changing) a time, or "I can't make it".
  const lastBook = state?.ok ? (state.t ?? 1) : 0;
  const lastRelease = released?.released ? (released.t ?? 1) : 0;
  const bookedAt = lastBook || lastRelease ? (lastBook > lastRelease ? state!.at! : null) : chosen;
  const [changing, setChanging] = useState(false);
  useEffect(() => {
    if (state?.ok) setChanging(false);
  }, [state]);
  const open = options.filter((o) => !o.past);
  const [pick, setPick] = useState(open.find((o) => o.at !== bookedAt)?.at ?? "");
  const label = (at: string) => {
    const o = options.find((x) => new Date(x.at).getTime() === new Date(at).getTime());
    return o ? `${o.day} at ${o.time}` : "";
  };

  if (bookedAt && !changing)
    return (
      <div className="text-center">
        <Mark name="arch" className="mx-auto h-14 w-auto text-blue" />
        <h1 className="display mt-8 text-[2.4rem]">{lastBook > lastRelease ? "You’re booked." : "Your private tour"}</h1>
        <p className="mx-auto mt-4 max-w-md text-[1.1rem]">{label(bookedAt)}</p>
        <p className="mx-auto mt-2 max-w-md text-ink-soft">
          {lastBook > lastRelease ? "We’ve emailed you the details. " : ""}Your tour guide will meet you in the front lobby.
        </p>
        <p className="mt-4 text-[0.9rem]">
          <a href={calendarHref} className="underline decoration-blue/40 underline-offset-4 hover:text-blue">
            Add it to your calendar
          </a>
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          {open.length > 1 ? (
            <button type="button" onClick={() => setChanging(true)} className="inline-flex h-12 items-center rounded-full border border-ink/25 px-7 text-[0.9rem] hover:border-ink">
              Choose a different time
            </button>
          ) : null}
          <form action={release}>
            <input type="hidden" name="i" value={i} />
            <input type="hidden" name="k" value={k} />
            <SendButton className="inline-flex h-12 items-center rounded-full border border-ink/25 px-7 text-[0.9rem] text-ink-soft hover:border-ink hover:text-ink">I can’t make it</SendButton>
          </form>
        </div>
      </div>
    );

  if (!open.length)
    return (
      <div className="text-center">
        <Mark name="arch" className="mx-auto h-14 w-auto text-blue" />
        <h1 className="display mt-8 text-[2.2rem]">These times have passed.</h1>
        <p className="mx-auto mt-4 max-w-md text-ink-soft">
          We’d still love to show you around. Email <a href="mailto:hello@yallaspacesd.com" className="underline decoration-blue/40 underline-offset-4">hello@yallaspacesd.com</a> and we’ll find another time.
        </p>
      </div>
    );

  return (
    <form action={book} className="relative space-y-8">
      <input type="hidden" name="i" value={i} />
      <input type="hidden" name="k" value={k} />
      <div className="text-center">
        <Mark name="arch" className="mx-auto h-12 w-auto text-blue" />
        <h1 className="display mt-6 text-[2.4rem]">
          {lastRelease > lastBook ? "Choose another time" : changing ? "Choose a different time" : <>Hi {name}, choose your tour time</>}
        </h1>
        <p className="mx-auto mt-3 max-w-md text-ink-soft">Team Yalla is inviting you for a private tour of our community. Choose the time that works best for you.</p>
        {note ? <p className="mx-auto mt-2 max-w-md text-ink-soft">{note}</p> : null}
      </div>

      <fieldset>
        <legend className={legend}>Your times</legend>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {options.map((o) => {
            const on = pick === o.at;
            const current = bookedAt && new Date(bookedAt).getTime() === new Date(o.at).getTime();
            const disabled = o.past || !!current;
            return (
              <label
                key={o.at}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors ${
                  disabled ? "cursor-not-allowed border-ink/10 text-ink/40" : on ? "cursor-pointer border-ink bg-ink text-chalk" : "cursor-pointer border-ink/20 hover:border-ink/60"
                }`}
              >
                <input type="radio" name="at" value={o.at} checked={on} disabled={disabled} onChange={() => setPick(o.at)} className="sr-only" />
                <span className="text-[0.95rem]">{o.day}</span>
                <span className={`text-[0.85rem] ${on ? "text-chalk/85" : "text-ink-soft"}`}>{current ? "Your time" : o.past ? "Passed" : o.time}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {!changing && !(lastRelease > lastBook) ? (
        <>
          <div className="grid gap-7 sm:grid-cols-2">
            {hasPhone ? null : (
              <Field name="phone" type="tel">
                Phone
              </Field>
            )}
            <Field name="childBirth" type="date">
              Child’s birthday
            </Field>
          </div>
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
        </>
      ) : null}

      {state?.error ? (
        <p role="alert" className="text-center text-[0.9rem] text-oxblood">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-center gap-3">
        <SendButton className={primary}>{changing ? "Change to this time" : "Book this time"}</SendButton>
        {changing ? (
          <button type="button" onClick={() => setChanging(false)} className="inline-flex h-14 items-center rounded-full px-6 text-[0.9rem] text-ink-soft hover:text-ink">
            Keep my time
          </button>
        ) : null}
      </div>
    </form>
  );
}
