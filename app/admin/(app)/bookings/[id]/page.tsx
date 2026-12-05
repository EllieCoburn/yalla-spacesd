import Link from "next/link";
import { childDay } from "@/lib/booking/addons";
import { validity, VALIDITY_CLASS } from "@/components/admin/agreements/validity";
import { notFound } from "next/navigation";
import { MovePanel } from "@/components/admin/bookings/MovePanel";
import { PaymentPill, StatusLabel } from "@/components/admin/bookings/pills";
import { ActionForm, Checkbox, Disclosure, SelectField, TextArea, TextField } from "@/components/admin/forms";
import { Card, DL, Money, Notice, PageHeader, Pill, Status } from "@/components/admin/ui";
import { bookingDetail, moveTargets } from "@/lib/admin/queries/bookings";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { attendanceRecords } from "@/lib/db/schema";
import { usd } from "@/lib/ops/billing";
import { PAPERWORK_LABEL } from "@/lib/ops/forms";
import { ageLabel, fmtDate, fmtDateTime, fmtTime, todayLA, localDateOf } from "@/lib/time";
import { emailedPhrase } from "@/lib/notify";
import { STAFF_LINK_HOLD_HOURS } from "@/lib/ops/bookings";
import { and, eq, inArray } from "drizzle-orm";
import { staffCancelModeOptions, staffCancelPreview } from "@/lib/ops/yalla-cancellations";
import { bookingReconciliationHistory, previewReconciliation } from "@/lib/ops/reconcile";
import { getPolicy } from "@/lib/ops/settings";
import {
  absenceAction,
  addChildAction,
  cancelAction,
  confirmNowAction,
  creditExceptionAction,
  decideAction,
  moveAction,
  noteAction,
  paymentLinkAction,
  previewMoveAction,
  resendAction,
  undoAbsenceAction,
  extendCareAction,
  applyBookingCouponAction,
} from "../actions";
import { bookingCoupon, extensionOptions, staffCoupons } from "@/lib/ops/extend-care";
import { walletSummary } from "@/lib/circle/wallet";

export const metadata = { title: "Booking" };

const EVENT_LABEL: Record<string, string> = {
  created: "Booking created",
  checkout_started: "Checkout started",
  confirmed: "Confirmed",
  needs_attention: "Flagged for attention",
  approved: "Request approved",
  cancelled: "Booking cancelled",
  items_cancelled: "Items cancelled",
  moved: "Item moved",
  child_added: "Child added",
  extended: "Care extended",
  note: "Note",
  confirmation_resent: "Confirmation resent",
};

const DONE: Record<string, string> = {
  moved: "Moved. The booking history was updated, and any price difference was invoiced separately.",
  cancelled: "Cancelled and the spots released. Nothing was paid back.",
  cancelled_credit: "Cancelled and the spots released. What the family paid is back in their Yalla Wallet as credit.",
  cancelled_review: "Cancelled and the spots released. The payment on this booking needs a look before anything returns to the family, so it’s waiting in Billing → Cancellation reviews.",
  cancelled_offer: "Cancelled and the spots released. The family has been asked to choose Yalla Wallet credit (plus the bonus) or a full refund in their Family Portal.",
  child_added: "Child added. Any charge for the extra place was added as a new invoice.",
};

export default async function BookingDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; done?: string }> }) {
  const staff = await requirePermission("bookings.view");
  const { id } = await params;
  const { created, done } = await searchParams;
  const db = getDb();
  const d = await bookingDetail(db, id);
  if (!d) notFound();
  const { booking: b, family, items } = d;
  const manage = can(staff, "bookings.manage");
  const billing = can(staff, "billing.view");
  const care = can(staff, "children.care");
  const forms = can(staff, "forms.view");
  const docs = can(staff, "forms.documents");
  const contacts = can(staff, "families.view");
  const active = items.filter((i) => i.item.status === "held" || i.item.status === "confirmed");
  const shown = items.filter((i) => i.item.status !== "moved");
  const refund = can(staff, "billing.refund");
  // What each cancellation choice would return, from the same engine the cancellation runs (lib/ops/reconcile.ts).
  const cancelPreview = billing && active.length ? await staffCancelPreview(db, id) : null;
  const itemPreviews = new Map<string, Awaited<ReturnType<typeof staffCancelPreview>>>();
  if (billing && active.length > 1) for (const i of active.filter((x) => x.item.status === "confirmed")) itemPreviews.set(i.item.id, await staffCancelPreview(db, id, [i.item.id]));
  // Late cancellations and no-shows an admin could approve credit for.
  const exceptions = new Map<string, Awaited<ReturnType<typeof previewReconciliation>>>();
  if (refund)
    for (const i of items.filter((x) => x.item.financialOutcome === "forfeited" || (x.item.status === "confirmed" && !x.item.financialOutcome && ["absent", "no_show"].includes(x.item.attendance ?? ""))))
      exceptions.set(i.item.id, await previewReconciliation(db, id, [{ itemId: i.item.id, outcome: "released" }]));
  const history = billing ? await bookingReconciliationHistory(db, id) : [];
  const cancelModes = staffCancelModeOptions(await getPolicy(db, "booking.creditCutoffHours"));
  const att = items.length
    ? await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            inArray(
              attendanceRecords.sessionId,
              items.map((i) => i.session.id),
            ),
            inArray(
              attendanceRecords.childId,
              items.map((i) => i.item.childId ?? "").filter(Boolean),
            ),
          ),
        )
    : [];
  const attFor = (sessionId: string, childId: string | null) => att.find((a) => a.sessionId === sessionId && a.childId === childId);
  const childIds = [...new Set(items.map((i) => i.item.childId).filter(Boolean) as string[])];
  const bookedKids = d.familyChildren.filter((c) => childIds.includes(c.id));
  const today = todayLA();

  // Targets for moving each confirmed item (same program, upcoming).
  const targetsByItem = new Map<string, { id: string; label: string; remaining: number }[]>();
  if (manage)
    for (const i of active.filter((x) => x.item.status === "confirmed" && x.session.endsAt > new Date())) {
      const t = await moveTargets(db, i.program.id, i.session.id, today);
      targetsByItem.set(
        i.item.id,
        t.map((s) => ({ id: s.id, label: `${fmtDate(s.localDate, "EEE, MMM d")} · ${fmtTime(s.startsAt)}${s.cohortName ? ` · ${s.cohortName}` : ""}`, remaining: s.remaining })),
      );
    }
  // Sessions this booking covers, for adding a child.
  const bookingSessions = [...new Map(active.map((i) => [i.session.id, i])).values()].filter((i) => i.session.endsAt > new Date());
  const addableKids = d.familyChildren.filter((c) => !active.some((i) => i.item.childId === c.id));
  // Extending care in person (late stay, Early Bird, half day → full day) goes on this booking's invoice.
  const canExtend = manage && can(staff, "billing.manage") && b.status === "confirmed";
  const extendOpts = canExtend ? await extensionOptions(db, b.id) : [];
  const codes = canExtend ? await staffCoupons(db) : [];
  const ownCoupon = canExtend ? await bookingCoupon(db, b.id) : null;
  const walletAvailable = canExtend ? (await walletSummary(db, b.familyId)).availableCents : 0;
  const codeLabel = (c: { code: string | null; kind: string; value: number }) => `${c.code} · ${c.kind === "percent" ? `${c.value}% off` : `${usd(c.value)} off`}`;
  const hasHeld = active.some((i) => i.item.status === "held");

  return (
    <>
      <PageHeader
        back={{ href: "/admin/bookings", label: "Bookings" }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {b.reference}
            <Status kind="booking" value={b.status} />
          </span>
        }
        subtitle={
          <>
            <Link href={`/admin/families/${family.id}`} className="text-ink hover:text-blue">
              {family.name}
            </Link>{" "}
            · Booked {fmtDateTime(b.createdAt)} {b.source === "admin" ? `by ${d.staffNames.get(b.createdByStaffId ?? "") ?? "staff"}` : b.source === "waitlist" ? "from a waitlist offer" : "online"}
          </>
        }
        actions={
          manage && b.status === "confirmed" ? (
            <ActionForm action={resendAction} submit={{ label: "Resend confirmation", variant: "secondary", pending: "Sending…" }} className="flex items-center gap-2">
              <input type="hidden" name="bookingId" value={b.id} />
            </ActionForm>
          ) : null
        }
      />

      {created ? (
        <div className="mb-5">
          <Notice tone="positive" title="Booking created">
            {b.status === "held" || b.status === "pending_payment"
              ? `The spots are held until ${b.holdExpiresAt ? fmtDateTime(b.holdExpiresAt) : "the hold ends"}, and the payment link was ${emailedPhrase()}. The booking confirms as soon as they pay.`
              : "Saved and confirmed."}
          </Notice>
        </div>
      ) : null}

      {done && DONE[done] ? (
        <div className="mb-5">
          <Notice tone="positive">{DONE[done]}</Notice>
        </div>
      ) : null}

      {b.status === "needs_attention" ? (
        <div className="mb-5">
          <Notice tone="critical" title="This booking needs attention">
            The family paid after their checkout hold expired, and the spot had already been taken. Nothing has been overbooked. Choose one: move the child to another session below, refund the payment from{" "}
            {billing && d.payment.invoices[0] ? (
              <Link className="underline" href={`/admin/billing/invoices/${d.payment.invoices[0].id}`}>
                the invoice
              </Link>
            ) : (
              "Billing"
            )}
            , or — if staffing allows — confirm with a recorded capacity override from the session page.
          </Notice>
          {manage ? (
            <div className="mt-3">
              <ActionForm action={confirmNowAction} submit={{ label: "Try confirming again", variant: "secondary" }}>
                <input type="hidden" name="bookingId" value={b.id} />
              </ActionForm>
            </div>
          ) : null}
        </div>
      ) : null}

      {b.status === "requested" && manage ? (
        <Card title="Awaiting your approval" className="mb-5">
          <p className="mb-3 text-[0.85rem] text-ink-soft">The spots are held until you decide. Approving emails the family a payment link that holds the spots for {STAFF_LINK_HOLD_HOURS} hours (or until the first session, if sooner), and the booking confirms when they pay. Declining cancels the request, releases the spots and emails the family.</p>
          <ActionForm action={decideAction} submit={{ label: "Record decision" }} className="space-y-3">
            <input type="hidden" name="bookingId" value={b.id} />
            <SelectField
              name="decision"
              label="Decision"
              options={[
                { value: "approve", label: "Approve" },
                { value: "decline", label: "Decline" },
              ]}
            />
            <TextField name="note" label="Note for the family (optional, included in the email)" />
          </ActionForm>
        </Card>
      ) : null}

      {(b.status === "held" || b.status === "pending_payment") && manage ? (
        <Card title="Spots are on hold" className="mb-5">
          <p className="mb-3 text-[0.85rem] text-ink-soft">
            Held until {b.holdExpiresAt ? fmtDateTime(b.holdExpiresAt) : "—"}. After that, the spots are released automatically. Sending a payment link keeps them held for as long as the link works: {STAFF_LINK_HOLD_HOURS} hours, or until the first session starts if that’s sooner. The booking confirms when the payment goes through.
          </p>
          <div className="flex flex-wrap gap-3">
            <ActionForm action={paymentLinkAction} submit={{ label: "Send payment link", variant: "secondary", pending: "Sending…" }}>
              <input type="hidden" name="bookingId" value={b.id} />
              <TextArea name="note" label="Personal note (optional)" rows={2} placeholder="e.g. We’ve added some extra discounts to your booking. It’s ready whenever you are." hint="Shown at the top of the email." />
            </ActionForm>
            <ActionForm action={confirmNowAction} submit={{ label: "Confirm now, bill later" }} confirm={{ title: "Confirm without waiting for payment?", body: "An invoice will be left open for the amount due.", confirmLabel: "Confirm booking" }}>
              <input type="hidden" name="bookingId" value={b.id} />
              <input type="hidden" name="invoice" value="on" />
              <input type="hidden" name="notify" value="on" />
            </ActionForm>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[1.65fr_1fr]">
        <div className="space-y-6">
          <Card title="Care booked" padded={false}>
            <ul className="divide-y divide-ink/8">
              {shown.map((i) => {
                const a = attFor(i.session.id, i.item.childId);
                const child = i.child;
                const past = i.session.endsAt < new Date();
                return (
                  <li key={i.item.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[0.95rem] font-medium text-ink">
                          {child ? (
                            <Link href={`/admin/children/${child.id}`} className="hover:text-blue">
                              {child.preferredName || child.firstName} {child.lastName}
                            </Link>
                          ) : (
                            "Family booking"
                          )}
                          {child ? <span className="ml-2 text-[0.8rem] font-normal text-ink-soft">{ageLabel(child.birthDate, i.session.localDate)} on {fmtDate(i.session.localDate, "MMM d")}</span> : null}
                        </p>
                        <p className="mt-0.5 text-[0.85rem] text-ink">
                          {i.program.name} ·{" "}
                          <Link href={`/admin/sessions/${i.session.id}`} className="hover:text-blue">
                            {fmtDate(i.session.localDate, "EEEE, MMMM d")}, {fmtTime(i.session.startsAt)}–{fmtTime(childDay(i.program, i.session, i.item.addons).endsAt)}
                            {childDay(i.program, i.session, i.item.addons).label ? <span className="ml-1.5 rounded-full bg-[#e9e9fb] px-2 py-0.5 text-[0.72rem] font-medium text-[#3d40b8]">{childDay(i.program, i.session, i.item.addons).label}</span> : null}
                          </Link>
                        </p>
                        <p className="text-[0.78rem] text-ink-soft">
                          {i.location?.name ?? "Location not set"}
                          {i.cohort ? ` · ${i.cohort.name}` : ""}
                          {i.item.adults ? ` · ${i.item.adults} adult(s)` : ""}
                          {i.item.spots !== 1 ? ` · ${i.item.spots} spot(s)` : ""}
                        </p>
                        {(i.program.arrivalInstructions ?? i.location?.arrivalInstructions) && i.item.status !== "cancelled" ? (
                          <p className="mt-1 text-[0.78rem] text-ink-soft">
                            <span className="font-medium text-ink">Arrival:</span> {i.program.arrivalInstructions ?? i.location?.arrivalInstructions}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-4">
                        <div>
                          <StatusLabel>Booking</StatusLabel>
                          <Status kind="item" value={i.item.status} />
                        </div>
                        {i.item.status === "confirmed" ? (
                          <div>
                            <StatusLabel>Attendance</StatusLabel>
                            <Status kind="attendance" value={a?.status ?? i.item.attendance} />
                          </div>
                        ) : null}
                        {billing ? (
                          <div>
                            <StatusLabel>Price</StatusLabel>
                            <Money cents={i.item.priceCents} />
                          </div>
                        ) : null}
                      </div>
                    </div>
                    {a?.checkedInAt || a?.checkedOutAt ? (
                      <p className="mt-2 text-[0.78rem] text-ink-soft">
                        {a.checkedInAt ? `In ${fmtTime(a.checkedInAt)} (${a.checkedInBy})` : ""}
                        {a.checkedOutAt ? ` · Out ${fmtTime(a.checkedOutAt)}, collected by ${a.collectedByName}` : ""}
                      </p>
                    ) : null}
                    {manage && i.item.status === "confirmed" ? (
                      <div className="mt-3 grid gap-2">
                        {!past && targetsByItem.get(i.item.id)?.length ? (
                          <Disclosure label="Move to another session">
                            <MovePanel itemId={i.item.id} targets={targetsByItem.get(i.item.id)!} preview={previewMoveAction} move={moveAction} showMoney={billing} />
                          </Disclosure>
                        ) : null}
                        {child ? (
                          <Disclosure label={a?.status === "absent" || i.item.attendance === "absent" ? "Absence recorded" : "Record an absence"}>
                            {a?.status === "absent" || i.item.attendance === "absent" ? (
                              <ActionForm action={undoAbsenceAction} submit={{ label: "Reset to expected", variant: "secondary" }}>
                                <input type="hidden" name="sessionId" value={i.session.id} />
                                <input type="hidden" name="childId" value={child.id} />
                              </ActionForm>
                            ) : (
                              <ActionForm action={absenceAction} submit={{ label: "Record absence", variant: "secondary" }}>
                                <p className="text-[0.8rem] text-ink-soft">Records a no-show. The payment is kept, and no credit is given unless you approve an exception afterwards.</p>
                                <input type="hidden" name="sessionId" value={i.session.id} />
                                <input type="hidden" name="childId" value={child.id} />
                                <TextField name="note" label="Note (optional)" />
                              </ActionForm>
                            )}
                          </Disclosure>
                        ) : null}
                        {active.length > 1 ? (
                          <Disclosure label={child ? `Remove ${child.preferredName || child.firstName} from this session` : "Cancel this item"}>
                            <ActionForm
                              action={cancelAction}
                              submit={{ label: "Cancel this item", variant: "danger" }}
                              confirm={{ title: "Cancel this item?", body: "The spot is released, and the payment is handled as chosen.", confirmLabel: "Yes, cancel item", danger: true }}
                            >
                              {itemPreviews.get(i.item.id) ? <CancelAmounts p={itemPreviews.get(i.item.id)!} /> : null}
                              <input type="hidden" name="bookingId" value={b.id} />
                              <input type="hidden" name="itemIds" value={i.item.id} />
                              <SelectField name="mode" label="Who’s cancelling?" defaultValue="family_policy" options={cancelModes} />
                              <TextField name="reason" label="Reason" required />
                              <Checkbox name="notify" label="Email the family" defaultChecked />
                            </ActionForm>
                          </Disclosure>
                        ) : null}
                      </div>
                    ) : null}
                    {exceptions.get(i.item.id) ? (
                      <div className="mt-3">
                        <Disclosure label="Approve a credit exception">
                          <ActionForm action={creditExceptionAction} submit={{ label: exceptions.get(i.item.id)!.review ? "Send to review" : `Approve and return ${usd(exceptions.get(i.item.id)!.creditCents)}`, variant: "secondary" }}>
                            <p className="text-[0.8rem] text-ink-soft">
                              {i.item.status === "cancelled" ? "This was cancelled after the credit cutoff, so the payment was kept." : "This was marked as a no-show, so the payment was kept."} Approving treats it as cancelled in time. {exceptions.get(i.item.id)!.familySummary}
                            </p>
                            <input type="hidden" name="bookingId" value={b.id} />
                            <input type="hidden" name="itemId" value={i.item.id} />
                            <input type="hidden" name="expectedCents" value={exceptions.get(i.item.id)!.creditCents} />
                            <TextField name="reason" label="Reason (illness, emergency…)" required />
                          </ActionForm>
                        </Disclosure>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>

          {care ? (
            <Card title="Care information & departure">
              {bookedKids.length === 0 ? <p className="text-[0.85rem] text-ink-soft">No children on this booking.</p> : null}
              <div className="space-y-5">
                {bookedKids.map((c) => {
                  const pickups = d.pickups.filter((p) => !p.childId || p.childId === c.id);
                  return (
                    <div key={c.id}>
                      <p className="text-[0.9rem] font-medium text-ink">{c.preferredName || c.firstName}</p>
                      <div className="mt-2">
                        <DL
                          items={[
                            { label: "Allergies", value: c.allergies ? <span className="font-medium text-[#8a2333]">⚠ {c.allergies}</span> : "None recorded" },
                            { label: "Medical notes", value: c.medicalNotes },
                            { label: "Care notes (from family)", value: c.careNotes, full: true },
                          ]}
                        />
                      </div>
                      <p className="mt-1 text-[0.72rem] text-ink-soft">Family-provided information last updated {c.infoUpdatedAt ? `${fmtDateTime(c.infoUpdatedAt)} by ${c.infoUpdatedBy}` : "— not recorded"}</p>
                      <p className="mt-3 text-[0.72rem] font-medium tracking-[0.04em] text-ink-soft uppercase">Who may collect</p>
                      <ul className="mt-1 space-y-1 text-[0.85rem]">
                        {d.guardians.map((g) => (
                          <li key={g.id}>
                            ✓ {g.firstName} {g.lastName} <span className="text-ink-soft">· {g.relationship ?? "Guardian"}</span>
                          </li>
                        ))}
                        {pickups.map((p) =>
                          p.isRestricted ? (
                            <li key={p.id} className="rounded-md bg-[#f6e3e5] px-2 py-1 font-medium text-[#8a2333]">
                              ✕ NOT permitted: {p.name}
                              {p.restrictionNote ? <span className="block text-[0.78rem] font-normal">{p.restrictionNote}</span> : null}
                            </li>
                          ) : (
                            <li key={p.id}>
                              ✓ {p.name} <span className="text-ink-soft">· {p.relationship ?? "Authorized"}{p.phone ? ` · ${p.phone}` : ""}</span>
                            </li>
                          ),
                        )}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : null}

          <Card title="Notes & history" padded={false}>
            {manage ? (
              <div className="border-b border-ink/8 p-5">
                <ActionForm action={noteAction} submit={{ label: "Add note", variant: "secondary" }} resetOnSuccess>
                  <input type="hidden" name="bookingId" value={b.id} />
                  <TextArea name="body" label="Internal note" rows={2} placeholder="Visible to staff only" />
                </ActionForm>
              </div>
            ) : null}
            <ol className="divide-y divide-ink/6">
              {d.events.map((e) => {
                const detail = (e.detail ?? {}) as Record<string, unknown>;
                return (
                  <li key={e.id} className="px-5 py-3">
                    <p className="text-[0.86rem] text-ink">
                      <span className="font-medium">{EVENT_LABEL[e.type] ?? e.type}</span>
                      {e.type === "note" ? <span className="mt-0.5 block whitespace-pre-wrap">{String(detail.body ?? "")}</span> : null}
                      {detail.reason && e.type !== "note" ? <span className="text-ink-soft"> — {String(detail.reason)}</span> : null}
                      {e.type === "moved" && billing && typeof detail.difference === "number" && detail.difference !== 0 ? <span className="text-ink-soft"> · price difference {usd(detail.difference)}</span> : null}
                    </p>
                    <p className="text-[0.72rem] text-ink-soft">
                      {e.actorName ?? "System"} · {fmtDateTime(e.at)}
                    </p>
                  </li>
                );
              })}
              {d.overrides.map((o) => (
                <li key={o.id} className="px-5 py-3">
                  <p className="text-[0.86rem] text-ink">
                    <span className="font-medium">Capacity override +{o.extraSpots}</span> — {o.reason}
                  </p>
                  <p className="text-[0.72rem] text-ink-soft">
                    {d.staffNames.get(o.staffId) ?? "Staff"} · {fmtDateTime(o.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Payment" actions={billing && d.payment.invoices.length ? <Link href={`/admin/billing/invoices/${d.payment.invoices[0].id}`} className="text-blue">Invoice →</Link> : null}>
            <div className="mb-3">
              <PaymentPill state={billing ? d.payment.state : d.payment.state === "partial" ? "unpaid" : d.payment.state} />
            </div>
            {billing ? (
              d.payment.invoices.length ? (
                <ul className="space-y-3">
                  {d.payment.invoices.map((inv) => (
                    <li key={inv.id} className="rounded-lg border border-ink/10 p-3 text-[0.84rem]">
                      <div className="flex items-center justify-between">
                        <Link href={`/admin/billing/invoices/${inv.id}`} className="font-medium text-ink hover:text-blue">
                          {inv.number}
                        </Link>
                        <Status kind="invoice" value={inv.status} />
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[0.8rem]">
                        <dt className="text-ink-soft">Total</dt>
                        <dd className="text-right">
                          <Money cents={inv.totals.total} />
                        </dd>
                        <dt className="text-ink-soft">Paid</dt>
                        <dd className="text-right">
                          <Money cents={inv.totals.paid} />
                        </dd>
                        {inv.totals.walletApplied ? (
                          <>
                            <dt className="text-ink-soft">Paid from Yalla Wallet</dt>
                            <dd className="text-right">
                              <Money cents={inv.totals.walletApplied} />
                            </dd>
                          </>
                        ) : null}
                        {inv.totals.playPassApplied ? (
                          <>
                            <dt className="text-ink-soft">Paid from Circle balance</dt>
                            <dd className="text-right">
                              <Money cents={inv.totals.playPassApplied} />
                            </dd>
                          </>
                        ) : null}
                        {inv.totals.creditApplied - inv.totals.walletApplied - inv.totals.playPassApplied ? (
                          <>
                            <dt className="text-ink-soft">Paid from account credit</dt>
                            <dd className="text-right">
                              <Money cents={inv.totals.creditApplied - inv.totals.walletApplied - inv.totals.playPassApplied} />
                            </dd>
                          </>
                        ) : null}
                        {inv.totals.refunded - inv.totals.returnedToWallet ? (
                          <>
                            <dt className="text-ink-soft">Refunded</dt>
                            <dd className="text-right">
                              <Money cents={inv.totals.refunded - inv.totals.returnedToWallet} />
                            </dd>
                          </>
                        ) : null}
                        {inv.totals.returnedToWallet ? (
                          <>
                            <dt className="text-ink-soft">Returned to Yalla Wallet</dt>
                            <dd className="text-right">
                              <Money cents={inv.totals.returnedToWallet} />
                            </dd>
                          </>
                        ) : null}
                        <dt className="font-medium">Balance</dt>
                        <dd className="text-right font-medium">
                          <Money cents={inv.totals.balance} />
                        </dd>
                      </dl>
                    </li>
                  ))}
                  {manage && b.status === "confirmed" && d.payment.invoices.some((inv) => inv.status === "open" && inv.totals.balance > 0) ? (
                    <li>
                      <ActionForm action={paymentLinkAction} submit={{ label: "Email a payment link", variant: "secondary", pending: "Sending…" }}>
                        <input type="hidden" name="bookingId" value={b.id} />
                        <TextArea name="note" label="Personal note (optional)" rows={2} hint="Shown at the top of the email. The link is for the balance due." />
                      </ActionForm>
                    </li>
                  ) : null}
                </ul>
              ) : (
                <p className="text-[0.85rem] text-ink-soft">No invoice is attached to this booking.</p>
              )
            ) : (
              <p className="text-[0.78rem] text-ink-soft">Amounts and invoices are visible to staff with billing access.</p>
            )}
          </Card>

          {forms ? (
            <Card
              title="Agreements & paperwork"
              actions={
                <>
                  {docs && [...d.paperwork.values()].flat().some((p) => p.submissionId) ? (
                    <Link href={`/admin/bookings/${d.booking.id}/agreements`} className="text-blue">
                      Print all
                    </Link>
                  ) : null}
                  <Link href={`/admin/families/${family.id}#paperwork`} className="text-blue">
                    Family forms →
                  </Link>
                </>
              }
            >
              {[...d.paperwork.values()].flat().length === 0 ? (
                <p className="text-[0.85rem] text-ink-soft">No forms are required for this booking.</p>
              ) : (
                <ul className="space-y-2">
                  {[...d.paperwork.entries()].flatMap(([key, list]) =>
                    list.map((p) => {
                      const who = key === "family" ? "Family" : (d.familyChildren.find((c) => c.id === key)?.preferredName ?? d.familyChildren.find((c) => c.id === key)?.firstName);
                      const valid = validity({ expiresOn: p.expiresOn, frequency: p.frequency, signed: !!p.submissionId && p.state !== "missing" });
                      return (
                        <li key={`${key}-${p.templateId}`} className="border-b border-ink/6 pb-2.5 text-[0.84rem] last:border-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              <span className="text-ink">{p.title}</span>
                              <span className="block text-[0.74rem] text-ink-soft">
                                {who} · {p.enforcement === "blocks_booking" ? "Required to book" : p.enforcement === "before_attendance" ? "Required before attending" : "Informational"}
                              </span>
                            </span>
                            <Status kind="paperwork" value={p.state} suffix={p.state === "complete" && p.signedAt ? fmtDate(localDateOf(p.signedAt), "MMM d, yy") : undefined} />
                          </div>
                          {p.submissionId ? (
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[0.76rem]">
                              <span className={VALIDITY_CLASS[valid.tone]}>{valid.text}</span>
                              {docs ? (
                                <span className="flex gap-3">
                                  <Link href={`/admin/forms/submissions/${p.submissionId}`} className="text-blue hover:underline">
                                    View
                                  </Link>
                                  <Link href={`/admin/forms/submissions/${p.submissionId}/print`} className="text-blue hover:underline">
                                    Print / PDF
                                  </Link>
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </li>
                      );
                    }),
                  )}
                </ul>
              )}
              <p className="sr-only">{Object.values(PAPERWORK_LABEL).join(", ")}</p>
            </Card>
          ) : null}

          {contacts ? (
            <Card title="Family & contacts" actions={<Link href={`/admin/families/${family.id}`} className="text-blue">Profile →</Link>}>
              <ul className="space-y-3 text-[0.85rem]">
                {d.guardians.map((g) => (
                  <li key={g.id}>
                    <p className="font-medium text-ink">
                      {g.firstName} {g.lastName} {g.isPrimary ? <Pill tone="info">Primary</Pill> : null}
                    </p>
                    <p className="text-ink-soft">{g.relationship ?? "Guardian"}</p>
                    <p>
                      <a className="text-blue hover:underline" href={`mailto:${g.email}`}>
                        {g.email}
                      </a>
                      {g.phone ? (
                        <>
                          {" · "}
                          <a className="text-blue hover:underline" href={`tel:${g.phone}`}>
                            {g.phone}
                          </a>
                        </>
                      ) : null}
                    </p>
                  </li>
                ))}
                {d.emergency.length ? (
                  <li className="border-t border-ink/8 pt-3">
                    <p className="text-[0.72rem] font-medium tracking-[0.04em] text-ink-soft uppercase">Emergency contacts</p>
                    {d.emergency.map((e) => (
                      <p key={e.id}>
                        {e.name} <span className="text-ink-soft">· {e.relationship}</span> ·{" "}
                        <a className="text-blue hover:underline" href={`tel:${e.phone}`}>
                          {e.phone}
                        </a>
                      </p>
                    ))}
                  </li>
                ) : null}
              </ul>
            </Card>
          ) : null}

          {canExtend && extendOpts.length ? (
            <Card title="Extend care">
              <p className="mb-3 text-[0.82rem] text-ink-soft">When a family asks in person to stay longer and there’s room. It’s added to this booking’s invoice, so their invoice and PDF show it with any discount.</p>
              <ActionForm action={extendCareAction} submit={{ label: "Add to booking" }} confirm={{ title: "Add this to the booking and its invoice?", confirmLabel: "Add it" }}>
                <input type="hidden" name="bookingId" value={b.id} />
                <fieldset className="space-y-2">
                  <legend className="mb-1 text-[0.82rem] font-medium text-ink">Add for each child staying</legend>
                  {extendOpts.map((o) => (
                    <Checkbox key={o.value} name="pick" value={o.value} label={`${o.child} · ${o.label} (${o.time}) · ${usd(o.priceCents)}`} hint={o.session} />
                  ))}
                </fieldset>
                <SelectField
                  name="coupon"
                  label="Discount"
                  defaultValue={ownCoupon ? "booking" : "none"}
                  options={[
                    ...(ownCoupon ? [{ value: "booking", label: `Same as this booking: ${codeLabel(ownCoupon)}` }] : []),
                    { value: "none", label: "No discount" },
                    ...codes.filter((c) => c.id !== ownCoupon?.id).map((c) => ({ value: c.code!, label: codeLabel(c) })),
                  ]}
                />
                {walletAvailable > 0 ? (
                  <p className="rounded-lg bg-[#e6f0ea] px-3 py-2 text-[0.8rem] text-[#2c6447]">
                    Paid from their Yalla Wallet first ({usd(walletAvailable)} available). Only anything left over is charged.
                  </p>
                ) : null}
                <SelectField
                  name="send"
                  label={walletAvailable > 0 ? "If the wallet doesn’t cover it all" : "Payment"}
                  defaultValue="link"
                  options={[
                    { value: "link", label: "Email the family a card payment link for what’s left" },
                    { value: "account", label: "Leave what’s left on their account (collect later)" },
                  ]}
                />
              </ActionForm>
            </Card>
          ) : null}

          {canExtend && !ownCoupon && codes.length ? (
            <Card title="Apply a discount code">
              <p className="mb-3 text-[0.82rem] text-ink-soft">For a code the family should have had. It comes off the whole booking on its invoice. If they’ve already paid, refund or credit the difference from the invoice.</p>
              <ActionForm action={applyBookingCouponAction} submit={{ label: "Apply code", variant: "secondary" }}>
                <input type="hidden" name="bookingId" value={b.id} />
                <SelectField name="code" label="Code" options={codes.map((c) => ({ value: c.code!, label: codeLabel(c) }))} />
              </ActionForm>
            </Card>
          ) : null}

          {manage && b.status === "confirmed" && addableKids.length && bookingSessions.length ? (
            <Card title="Add a child">
              <ActionForm action={addChildAction} submit={{ label: "Add child" }}>
                <input type="hidden" name="bookingId" value={b.id} />
                <SelectField name="childId" label="Child" options={addableKids.map((c) => ({ value: c.id, label: `${c.preferredName || c.firstName} ${c.lastName}` }))} />
                <SelectField
                  name="sessionId"
                  label="Session"
                  options={bookingSessions.map((i) => ({ value: i.session.id, label: `${i.program.name} · ${fmtDate(i.session.localDate, "EEE, MMM d")} ${fmtTime(i.session.startsAt)}` }))}
                />
                <p className="text-[0.75rem] text-ink-soft">Same capacity rules as any booking. If there’s no room, nothing is changed.</p>
                {can(staff, "capacity.override") ? (
                  <>
                    <Checkbox name="override" label="Authorize a capacity override if needed" hint="Never exceeds hard capacity. Recorded with your name." />
                    <TextField name="overrideReason" label="Override reason" />
                  </>
                ) : null}
              </ActionForm>
            </Card>
          ) : null}

          {manage && active.length ? (
            <Card title="Cancel booking">
              {cancelPreview ? <CancelAmounts p={cancelPreview} /> : <p className="mb-3 text-[0.85rem] text-ink-soft">{billing ? "Nothing has been confirmed or paid on this booking, so cancelling only releases the spots." : "Cancelling releases the spots. What returns to the family follows “Who’s cancelling?”."}</p>}
              <ActionForm
                action={cancelAction}
                submit={{ label: "Cancel booking", variant: "danger" }}
                confirm={{
                  title: `Cancel all ${active.length} item(s) on ${b.reference}?`,
                  body: cancelPreview && cancelPreview.collectedCents > 0 ? `${usd(cancelPreview.collectedCents)} has been paid. It’s handled as chosen, with the amounts shown on the page.` : "The spots will be released immediately.",
                  confirmLabel: "Yes, cancel booking",
                  danger: true,
                }}
              >
                <input type="hidden" name="bookingId" value={b.id} />
                <SelectField name="mode" label="Who’s cancelling?" defaultValue="family_policy" options={cancelModes} hint="Family cancellations follow the credit cutoff in Settings. When Yalla cancels, the family chooses credit plus the bonus or a full refund." />
                <TextField name="reason" label="Reason" required />
                <Checkbox name="notify" label="Email the family a cancellation notice" defaultChecked />
              </ActionForm>
              {hasHeld ? <p className="mt-2 text-[0.75rem] text-ink-soft">Held spots are also released when the hold expires.</p> : null}
            </Card>
          ) : null}

          {history.length ? (
            <Card title="Cancellations and credits" padded={false}>
              <ul className="divide-y divide-ink/6">
                {history.map((h) => (
                  <li key={h.id} className="px-5 py-3">
                    <p className="text-[0.8rem] font-medium text-ink">
                      {RECON_KIND[h.kind] ?? h.kind}
                      {h.status === "needs_review" ? <span className="ml-2 rounded-full bg-[#fdf0d5] px-2 py-0.5 text-[0.7rem] text-[#7a5200]">Needs review</span> : h.creditCents ? ` · ${usd(h.creditCents)} to the Yalla Wallet` : " · no credit"}
                    </p>
                    <p className="text-[0.78rem] text-ink-soft">{h.familySummary}</p>
                    <p className="text-[0.72rem] text-ink-soft">
                      Owed {usd(h.owedBeforeCents)} → {usd(h.owedAfterCents)} · paid {usd(h.collectedCents)} · {h.reason} · {h.actorName}, {fmtDateTime(h.createdAt)}
                    </p>
                    {h.reviewReasons?.length ? <p className="text-[0.72rem] text-[#7a5200]">{h.reviewReasons.join(" ")}</p> : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          {d.audit.length && can(staff, "audit.view") ? (
            <Card title="Audit entries" padded={false}>
              <ul className="divide-y divide-ink/6">
                {d.audit.slice(0, 10).map((a) => (
                  <li key={a.id} className="px-5 py-2.5">
                    <p className="text-[0.8rem] text-ink">{a.summary}</p>
                    <p className="text-[0.7rem] text-ink-soft">
                      {a.actorName} · {fmtDateTime(a.at)}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

const RECON_KIND: Record<string, string> = {
  cancel: "Cancelled",
  no_show: "No-show",
  exception: "Credit exception approved",
  attendance: "Attendance corrected",
  review_resolution: "Review resolved",
};

/** What each "Who’s cancelling?" choice would return, worked out by the cancellation engine. */
function CancelAmounts({ p }: { p: NonNullable<Awaited<ReturnType<typeof staffCancelPreview>>> }) {
  if (p.review)
    return <p className="mb-3 text-[0.85rem] text-[#7a5200]">The payment on this booking needs a look before anything is credited: {p.reviewReasons.join(" ")} Cancelling releases the spots and sends it to Billing → Cancellation reviews.</p>;
  const rows = [
    { label: `Family cancelled (${p.cutoff}+ hours ahead earns credit)`, value: `${usd(p.family_policy.creditCents)} to the Yalla Wallet${p.late ? ` (${p.late} inside the cutoff)` : ""}` },
    { label: "Courtesy credit", value: `${usd(p.family_courtesy.creditCents)} to the Yalla Wallet` },
    { label: "No credit", value: "$0.00" },
    { label: "Yalla is cancelling", value: p.yallaOfferCents ? `the family chooses credit plus the thank-you, or a refund of ${usd(p.yallaOfferCents)}` : "nothing was paid" },
  ];
  const sibling = p.family_policy.items.filter((i) => !i.changed && i.outcome === "attending" && i.discountChangeCents !== 0);
  return (
    <div className="mb-3 text-[0.82rem] text-ink-soft">
      <p>Paid so far: {usd(p.collectedCents)}. What would return:</p>
      <ul className="mt-1 space-y-0.5">
        {rows.map((r) => (
          <li key={r.label}>
            <span className="text-ink">{r.label}:</span> {r.value}
          </li>
        ))}
      </ul>
      {sibling.map((i) => (
        <p key={i.itemId} className="mt-1">
          {i.child} stays booked on {i.label.split(" · ")[1]}, so {i.discountChangeCents > 0 ? `the ${usd(i.discountChangeCents)} sibling discount comes off their booking` : `their booking gains a ${usd(-i.discountChangeCents)} sibling discount`}. The amounts above already include this.
        </p>
      ))}
    </div>
  );
}
