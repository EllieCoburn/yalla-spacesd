"use client";

import Link from "next/link";
import { useActionState } from "react";
import { cancelTourAction, type TourCancelState } from "@/app/(site)/book-a-tour/actions";
import { SendButton } from "./TourForm";

/** Cancel button on the tour page reached from the confirmation email. */
export function CancelTourForm({ r, k, label = "Cancel my spot" }: { r: string; k: string; label?: string }) {
  const [state, action] = useActionState<TourCancelState, FormData>(cancelTourAction, undefined);
  if (state?.ok)
    return (
      <div className="mt-8">
        <p className="text-ink">Done. Thanks for letting us know.</p>
        <Link href="/book-a-tour" className="mt-6 inline-flex h-12 items-center rounded-full bg-ink px-7 text-[0.9rem] text-chalk hover:bg-blue">
          Choose another date
        </Link>
      </div>
    );
  return (
    <form action={action} className="mt-8">
      <input type="hidden" name="r" value={r} />
      <input type="hidden" name="k" value={k} />
      {state?.error ? (
        <p role="alert" className="mb-4 text-[0.9rem] text-oxblood">
          {state.error}
        </p>
      ) : null}
      <SendButton className="inline-flex h-12 items-center rounded-full border border-ink px-7 text-[0.9rem] text-ink transition-colors hover:bg-ink hover:text-chalk">{label}</SendButton>
    </form>
  );
}
