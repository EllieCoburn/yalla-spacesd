import Link from "next/link";
import { ActionForm, Checkbox, Disclosure, TextArea, TextField } from "@/components/admin/forms";
import { Card, Empty, PageHeader, Pill, Stat, Table } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { groupTourDates, TOUR_TIME_LABEL, toursFor, tourRegistrationsFor, tourStartsAt, upcomingTours, type TourDate } from "@/lib/ops/tours";
import { addDaysISO, ageLabel, fmtDate, fmtDateTime, localDateOf, todayLA } from "@/lib/time";
import { recentTourInvites, tourTimeLabel, type TourInvite } from "@/lib/ops/private-tours";
import { addTourGuestAction, cancelTourInviteAction, cancelTourSignupAction, closeTourDateAction, createTourInviteAction, inviteAttendanceAction, reopenTourDateAction, resendTourInviteAction, tourAttendanceAction } from "./actions";

export const metadata = { title: "Tours" };

type Reg = Awaited<ReturnType<typeof tourRegistrationsFor>>[number];

function statusPill(t: TourDate) {
  if (t.closed) return <Pill tone="critical">Called off</Pill>;
  if (t.spotsLeft === 0) return <Pill tone="warning">Full{t.waitlisted ? ` · ${t.waitlisted} waiting` : ""}</Pill>;
  if (!t.open) return <Pill tone="neutral">Sign-ups closed</Pill>;
  return <Pill tone="positive">Open · {t.spotsLeft} left</Pill>;
}

function People({ rows, date, manage, past }: { rows: Reg[]; date: string; manage: boolean; past: boolean }) {
  if (!rows.length) return <p className="px-5 py-4 text-[0.85rem] text-ink-soft">Nobody has signed up yet.</p>;
  return (
    <Table head={["Name", "Contact", "Child", "Interested in", "Signed up", ""]} dense>
      {rows.map((r) => {
        const off = r.status === "cancelled";
        const waitNo = r.status === "waitlist" ? rows.filter((x) => x.status === "waitlist").indexOf(r) + 1 : 0;
        return (
          <tr key={r.id} className={off ? "text-ink-soft line-through decoration-ink/30" : waitNo ? "bg-[#f8eedd]/40" : ""}>
            <td>
              <p className="font-medium">{r.name}</p>
              {waitNo ? <Pill tone="warning">Waitlist #{waitNo}</Pill> : null}
              {r.message ? <p className="max-w-[16rem] text-[0.75rem] text-ink-soft no-underline">“{r.message}”</p> : null}
            </td>
            <td className="text-[0.8rem]">
              {r.email ? (
                <a href={`mailto:${r.email}`} className="text-blue hover:underline">
                  {r.email}
                </a>
              ) : (
                <span className="text-ink-soft">No email</span>
              )}
              {r.phone ? <p className="text-ink-soft">{r.phone}</p> : null}
            </td>
            <td className="text-[0.8rem] whitespace-nowrap">{r.childBirth ? (r.childBirth > date ? `Due ${fmtDate(r.childBirth, "MMM d")}` : ageLabel(r.childBirth, date)) : "—"}</td>
            <td className="max-w-[12rem] text-[0.8rem]">{r.interests ?? "—"}</td>
            <td className="text-[0.75rem] whitespace-nowrap text-ink-soft">
              {fmtDateTime(r.createdAt)}
              {r.source === "staff" ? <p className="no-underline">Added by {r.addedBy ?? "staff"}</p> : null}
              {off ? <p className="no-underline">Cancelled{r.cancelledBy ? ` by ${r.cancelledBy === "family" ? "the family" : r.cancelledBy}` : ""}</p> : null}
            </td>
            <td className="whitespace-nowrap">
              {manage && !off && !past ? (
                <ActionForm action={cancelTourSignupAction} submit={{ label: "Cancel", variant: "ghost" }} confirm={{ title: `Cancel ${r.name}’s spot?`, body: "Their place opens for another family. They aren’t emailed.", confirmLabel: "Cancel spot", danger: true }}>
                  <input type="hidden" name="id" value={r.id} />
                </ActionForm>
              ) : null}
              {manage && !off && past ? (
                <div className="flex gap-1">
                  {(["attended", "no_show"] as const).map((a) => (
                    <ActionForm key={a} action={tourAttendanceAction} submit={{ label: a === "attended" ? (r.attendance === a ? "✓ Came" : "Came") : r.attendance === a ? "✓ Didn’t come" : "Didn’t come", variant: r.attendance === a ? "secondary" : "ghost" }}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="attendance" value={r.attendance === a ? "" : a} />
                    </ActionForm>
                  ))}
                </div>
              ) : null}
            </td>
          </tr>
        );
      })}
    </Table>
  );
}

function AddGuest({ date }: { date: string }) {
  return (
    <Disclosure label="Add a family">
      <ActionForm action={addTourGuestAction} submit={{ label: "Add to this tour" }} resetOnSuccess>
        <input type="hidden" name="date" value={date} />
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField name="name" label="Name" required />
          <TextField name="email" type="email" label="Email (optional)" />
          <TextField name="phone" type="tel" label="Phone (optional)" />
        </div>
        <TextField name="message" label="Note (optional)" />
        <p className="text-[0.78rem] text-ink-soft">For someone you spoke with, or who just turned up. No email is sent, and it works even if the tour is full or has passed.</p>
      </ActionForm>
    </Disclosure>
  );
}

function inviteStatus(inv: TourInvite) {
  if (inv.status === "cancelled") return <Pill tone="muted">Withdrawn</Pill>;
  if (inv.status === "booked" && inv.chosenAt) return <Pill tone={inv.chosenAt > new Date() ? "positive" : "neutral"}>{inv.chosenAt > new Date() ? "Booked" : "Toured"}</Pill>;
  if (inv.options.every((o) => new Date(o) <= new Date())) return <Pill tone="warning">Times passed</Pill>;
  return <Pill tone="info">Waiting for them to choose</Pill>;
}

function PrivateTours({ invites, manage }: { invites: TourInvite[]; manage: boolean }) {
  return (
    <Card id="private" title="Private tours" actions={<span className="text-ink-soft">Offer a family a few times; they pick one from their own link</span>} padded={false}>
      {manage ? (
        <div className="border-b border-ink/8 px-5 py-4">
          <Disclosure label="Invite a family to a private tour">
            <ActionForm action={createTourInviteAction} submit={{ label: "Send invitation", pending: "Sending…" }} resetOnSuccess>
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField name="name" label="Family name" required />
                <TextField name="email" type="email" label="Email" required />
                <TextField name="phone" type="tel" label="Phone (optional)" />
              </div>
              <p className="mt-2 text-[0.8rem] font-medium text-ink">Times to offer (Pacific time). Fill in as many as you like.</p>
              <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="grid grid-cols-[1fr_8rem] gap-2">
                    <TextField name={`date${n}`} type="date" label={`Option ${n} date`} required={n === 1} />
                    <TextField name={`time${n}`} type="time" label="Time" required={n === 1} />
                  </div>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <TextArea name="note" label="Personal note (optional)" rows={2} hint="Optional. Shown in their email, after the times (for example who will show them around)." />
                <TextField name="minutes" type="number" label="Tour length (minutes)" defaultValue={45} />
              </div>
            </ActionForm>
          </Disclosure>
        </div>
      ) : null}
      {invites.length === 0 ? (
        <p className="px-5 py-4 text-[0.85rem] text-ink-soft">No private tour invitations yet.</p>
      ) : (
        <Table head={["Family", "Times offered", "Status", "Sent", ""]} dense>
          {invites.map((inv) => {
            const past = !!inv.chosenAt && inv.chosenAt <= new Date();
            return (
              <tr key={inv.id} className={inv.status === "cancelled" ? "text-ink-soft" : ""}>
                <td>
                  <p className="font-medium">{inv.name}</p>
                  <a href={`mailto:${inv.email}`} className="text-[0.8rem] text-blue hover:underline">
                    {inv.email}
                  </a>
                  {inv.phone ? <p className="text-[0.8rem] text-ink-soft">{inv.phone}</p> : null}
                  {inv.childBirth ? <p className="text-[0.75rem] text-ink-soft">Child: {inv.childBirth > localDateOf(new Date()) ? `due ${fmtDate(inv.childBirth, "MMM d")}` : ageLabel(inv.childBirth, localDateOf(new Date()))}</p> : null}
                  {inv.message ? <p className="max-w-[16rem] text-[0.75rem] text-ink-soft">“{inv.message}”</p> : null}
                </td>
                <td className="text-[0.8rem]">
                  <ul className="space-y-0.5">
                    {inv.options.map((o) => {
                      const chosen = inv.status === "booked" && inv.chosenAt?.getTime() === new Date(o).getTime();
                      return (
                        <li key={o} className={chosen ? "font-semibold text-ink" : new Date(o) <= new Date() ? "text-ink-soft line-through decoration-ink/30" : ""}>
                          {chosen ? "✓ " : ""}
                          {tourTimeLabel(o)}
                        </li>
                      );
                    })}
                  </ul>
                </td>
                <td>{inviteStatus(inv)}</td>
                <td className="text-[0.75rem] whitespace-nowrap text-ink-soft">
                  {fmtDateTime(inv.createdAt)}
                  {inv.createdBy ? <p>by {inv.createdBy}</p> : null}
                </td>
                <td className="whitespace-nowrap">
                  {manage && inv.status !== "cancelled" && !past ? (
                    <div className="flex gap-1">
                      <ActionForm action={resendTourInviteAction} submit={{ label: "Resend", variant: "ghost" }}>
                        <input type="hidden" name="id" value={inv.id} />
                      </ActionForm>
                      <ActionForm action={cancelTourInviteAction} submit={{ label: "Withdraw", variant: "ghost" }} confirm={{ title: `Withdraw ${inv.name}’s invitation?`, body: "Their link stops working and any time they chose is released. They aren’t emailed.", confirmLabel: "Withdraw", danger: true }}>
                        <input type="hidden" name="id" value={inv.id} />
                      </ActionForm>
                    </div>
                  ) : null}
                  {manage && inv.status === "booked" && past ? (
                    <div className="flex gap-1">
                      {(["attended", "no_show"] as const).map((a) => (
                        <ActionForm key={a} action={inviteAttendanceAction} submit={{ label: a === "attended" ? (inv.attendance === a ? "✓ Came" : "Came") : inv.attendance === a ? "✓ Didn’t come" : "Didn’t come", variant: inv.attendance === a ? "secondary" : "ghost" }}>
                          <input type="hidden" name="id" value={inv.id} />
                          <input type="hidden" name="attendance" value={inv.attendance === a ? "" : a} />
                        </ActionForm>
                      ))}
                    </div>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
    </Card>
  );
}

export default async function ToursPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const staff = await requirePermission("families.view");
  const manage = can(staff, "families.manage");
  const sp = await searchParams;
  const db = getDb();
  const today = todayLA();
  const upcoming = await upcomingTours(db);
  const pastDates = groupTourDates(addDaysISO(today, -62), addDaysISO(today, -1)).reverse();
  const past = await toursFor(db, pastDates);
  const regs = await tourRegistrationsFor(db, pastDates.at(-1) ?? today, upcoming.at(-1)?.date ?? today);
  // Coming first, then the waitlist in order, then cancelled.
  const rank = { confirmed: 0, waitlist: 1, cancelled: 2 } as Record<string, number>;
  const byDate = (d: string) => regs.filter((r) => r.tourDate === d).sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || +a.createdAt - +b.createdAt);
  const next = upcoming.find((t) => !t.closed && tourStartsAt(t.date) > new Date());
  const invites = await recentTourInvites(db);
  const signedUp = upcoming.reduce((s, t) => s + t.taken, 0);

  return (
    <>
      <PageHeader
        title="Tours"
        subtitle={`Group tours are at ${TOUR_TIME_LABEL} on the first and third Tuesday of each month; families sign up on the website. Private tours are by special request: requests arrive in the Inbox, and you send the family their times below.`}
        actions={
          <div className="flex gap-3 text-[0.85rem]">
            <Link href="/book-a-tour" target="_blank" className="text-blue hover:underline">
              Open the tour page
            </Link>
            <Link href="/admin/inbox" className="text-blue hover:underline">
              Tour requests (Inbox)
            </Link>
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Next tour" value={next ? fmtDate(next.date, "EEE, MMM d") : "—"} sub={next ? `${next.taken} of ${next.capacity} families signed up` : "No upcoming tours"} />
        <Stat label="Signed up" value={signedUp} sub={`Across the next ${upcoming.length} tours`} />
        <Stat label="Tour size" value={upcoming[0]?.capacity ?? 8} sub="Families per tour (Settings → Booking)" href="/admin/settings" />
      </div>

      <div className="space-y-5">
        <PrivateTours invites={invites} manage={manage} />
        <h2 className="pt-4 text-[0.95rem] font-semibold text-ink">Group tours</h2>
        {upcoming.length === 0 ? <Empty title="No upcoming tours" /> : null}
        {upcoming.map((t) => (
          <Card
            key={t.date}
            id={`tour-${t.date}`}
            title={
              <span className={sp.date === t.date ? "text-blue" : ""}>
                {fmtDate(t.date, "EEEE, MMMM d")} · {TOUR_TIME_LABEL}
              </span>
            }
            actions={
              <span className="flex items-center gap-2">
                <span className="text-ink-soft">
                  {t.taken} of {t.capacity}
                </span>
                {statusPill(t)}
              </span>
            }
            padded={false}
          >
            {t.closed ? <p className="border-b border-ink/8 px-5 py-3 text-[0.85rem] text-[#8a2333]">Called off{t.closedReason ? `: ${t.closedReason}` : ""}. It isn’t offered on the website.</p> : null}
            <People rows={byDate(t.date)} date={t.date} manage={manage} past={tourStartsAt(t.date) <= new Date()} />
            {manage ? (
              <div className="space-y-2 border-t border-ink/8 px-5 py-3">
                {!t.closed ? <AddGuest date={t.date} /> : null}
                {t.closed ? (
                  <ActionForm action={reopenTourDateAction} submit={{ label: "Reopen this tour", variant: "secondary" }}>
                    <input type="hidden" name="date" value={t.date} />
                  </ActionForm>
                ) : (
                  <Disclosure label="Call off this tour">
                    <ActionForm
                      action={closeTourDateAction}
                      submit={{ label: "Call off this tour", variant: "danger" }}
                      confirm={{ title: `Call off the ${fmtDate(t.date, "MMMM d")} tour?`, body: t.taken ? `${t.taken} ${t.taken === 1 ? "family is" : "families are"} signed up. Their spots will be cancelled.` : "Nobody has signed up yet.", confirmLabel: "Call off", danger: true }}
                    >
                      <input type="hidden" name="date" value={t.date} />
                      <TextField name="reason" label="Reason (optional)" hint="Shown on the website and in the email, e.g. “We’re closed for the holidays.”" />
                      <Checkbox name="notify" label="Email the families who signed up, with a link to choose another date" defaultChecked />
                    </ActionForm>
                  </Disclosure>
                )}
              </div>
            ) : null}
          </Card>
        ))}

        {past.length ? (
          <>
            <h2 className="pt-6 text-[0.95rem] font-semibold text-ink">Recent tours</h2>
            {past
              .filter((t) => !t.closed || byDate(t.date).length)
              .map((t) => (
                <Card key={t.date} title={`${fmtDate(t.date, "EEEE, MMMM d")} · ${TOUR_TIME_LABEL}`} actions={<span className="text-ink-soft">{byDate(t.date).filter((r) => r.attendance === "attended").length} came</span>} padded={false}>
                  <People rows={byDate(t.date)} date={t.date} manage={manage} past />
                  {manage ? (
                    <div className="border-t border-ink/8 px-5 py-3">
                      <AddGuest date={t.date} />
                    </div>
                  ) : null}
                </Card>
              ))}
          </>
        ) : null}
      </div>
    </>
  );
}
