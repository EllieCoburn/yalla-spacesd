import Link from "next/link";
import { ActionForm, SelectField, TextField } from "@/components/admin/forms";
import { Card, Empty, PageHeader } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { usd } from "@/lib/ops/billing";
import { reconciliationReviews } from "@/lib/ops/reconcile";
import { fmtDateTime } from "@/lib/time";
import { resolveReconciliationAction } from "../actions";

export const metadata = { title: "Cancellation reviews" };

/** Cancellations the engine wouldn't calculate on its own. The spots are released; nothing has been credited yet. */
export default async function CancellationReviewsPage() {
  const staff = await requirePermission("billing.view");
  const rows = await reconciliationReviews(getDb());
  const decide = can(staff, "billing.refund");
  return (
    <>
      <PageHeader
        title="Cancellation reviews"
        subtitle="Cancellations, no-shows and exceptions where the booking’s payment history wasn’t enough to work out the credit safely. The spots are already released and nothing has been credited. Recalculate once the cause is fixed, or settle it with an amount you choose, which is recorded as a discretionary adjustment."
      />
      {rows.length === 0 ? (
        <Empty title="Nothing to review">Cancellations appear here when a credit can’t be worked out automatically.</Empty>
      ) : (
        <Card padded={false}>
          <ul className="divide-y divide-ink/8">
            {rows.map(({ r, reference, familyName }) => (
              <li key={r.id} className="px-5 py-4">
                <p className="text-[0.9rem] text-ink">
                  <Link href={`/admin/bookings/${r.bookingId}`} className="font-medium hover:text-blue">
                    {reference}
                  </Link>{" "}
                  · <Link href={`/admin/families/${r.familyId}`} className="hover:text-blue">{familyName}</Link>
                </p>
                <p className="mt-1 text-[0.82rem] text-ink-soft">{r.familySummary}</p>
                <p className="mt-1 text-[0.8rem] text-[#7a5200]">{(r.reviewReasons ?? []).join(" ")}</p>
                <p className="mt-1 text-[0.75rem] text-ink-soft">
                  Paid {usd(r.collectedCents)} · owed {usd(r.owedBeforeCents)} before · {r.reason} · {r.actorName}, {fmtDateTime(r.createdAt)}
                </p>
                {decide ? (
                  <div className="mt-3 max-w-md">
                    <ActionForm action={resolveReconciliationAction} submit={{ label: "Resolve", variant: "secondary" }}>
                      <input type="hidden" name="id" value={r.id} />
                      <SelectField
                        name="action"
                        label="Decision"
                        defaultValue="retry"
                        options={[
                          { value: "retry", label: "Recalculate (the cause has been fixed)" },
                          { value: "settle", label: "Settle with an amount I choose" },
                        ]}
                      />
                      <TextField name="amount" label="Amount to return to the Yalla Wallet (when settling)" hint="Never more than is left to return on the booking." />
                      <TextField name="note" label="Note" required />
                    </ActionForm>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
