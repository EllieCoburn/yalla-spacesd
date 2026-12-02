import Link from "next/link";
import { ActionForm, Checkbox, Disclosure, TextField } from "@/components/admin/forms";
import { Card, Empty, PageHeader, Pill, Stat, Table } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { groupTourDates, TOUR_TIME_LABEL, toursFor, tourRegistrationsFor, tourStartsAt, upcomingTours, type TourDate } from "@/lib/ops/tours";
import { addDaysISO, ageLabel, fmtDate, fmtDateTime, todayLA } from "@/lib/time";
import { cancelTourSignupAction, closeTourDateAction, reopenTourDateAction, tourAttendanceAction } from "./actions";

export const metadata = { title: "Tours" };

type Reg = Awaited<ReturnType<typeof tourRegistrationsFor>>[number];

function statusPill(t: TourDate) {
  if (t.closed) return <Pill tone="critical">Called off</Pill>;
  if (t.spotsLeft === 0) return <Pill tone="warning">Full</Pill>;
  if (!t.open) return <Pill tone="neutral">Sign-ups closed</Pill>;
  return <Pill tone="positive">Open · {t.spotsLeft} left</Pill>;
}

function People({ rows, date, manage, past }: { rows: Reg[]; date: string; manage: boolean; past: boolean }) {
  if (!rows.length) return <p className="px-5 py-4 text-[0.85rem] text-ink-soft">Nobody has signed up yet.</p>;
  return (
    <Table head={["Name", "Contact", "Child", "Interested in", "Signed up", ""]} dense>
      {rows.map((r) => {
        const off = r.status === "cancelled";
        return (
          <tr key={r.id} className={off ? "text-ink-soft line-through decoration-ink/30" : ""}>
            <td>
              <p className="font-medium">{r.name}</p>
              {r.message ? <p className="max-w-[16rem] text-[0.75rem] text-ink-soft no-underline">“{r.message}”</p> : null}
            </td>
            <td className="text-[0.8rem]">
              <a href={`mailto:${r.email}`} className="text-blue hover:underline">
                {r.email}
              </a>
              {r.phone ? <p className="text-ink-soft">{r.phone}</p> : null}
            </td>
            <td className="text-[0.8rem] whitespace-nowrap">{r.childBirth ? (r.childBirth > date ? `Due ${fmtDate(r.childBirth, "MMM d")}` : ageLabel(r.childBirth, date)) : "—"}</td>
            <td className="max-w-[12rem] text-[0.8rem]">{r.interests ?? "—"}</td>
            <td className="text-[0.75rem] whitespace-nowrap text-ink-soft">
              {fmtDateTime(r.createdAt)}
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
  const byDate = (d: string) => regs.filter((r) => r.tourDate === d).sort((a, b) => (a.status === b.status ? 0 : a.status === "confirmed" ? -1 : 1));
  const next = upcoming.find((t) => !t.closed && tourStartsAt(t.date) > new Date());
  const signedUp = upcoming.reduce((s, t) => s + t.taken, 0);

  return (
    <>
      <PageHeader
        title="Tours"
        subtitle={`Group tours are at ${TOUR_TIME_LABEL} on the first and third Tuesday of each month. Families sign up on the website; private tour requests come to the Inbox.`}
        actions={
          <div className="flex gap-3 text-[0.85rem]">
            <Link href="/book-a-tour" target="_blank" className="text-blue hover:underline">
              Open the tour page
            </Link>
            <Link href="/admin/inbox" className="text-blue hover:underline">
              Private tour requests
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
            <People rows={byDate(t.date)} date={t.date} manage={manage} past={false} />
            {manage ? (
              <div className="border-t border-ink/8 px-5 py-3">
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

        {past.some((t) => byDate(t.date).length) ? (
          <>
            <h2 className="pt-6 text-[0.95rem] font-semibold text-ink">Recent tours</h2>
            {past
              .filter((t) => byDate(t.date).length)
              .map((t) => (
                <Card key={t.date} title={`${fmtDate(t.date, "EEEE, MMMM d")} · ${TOUR_TIME_LABEL}`} actions={<span className="text-ink-soft">{byDate(t.date).filter((r) => r.attendance === "attended").length} came</span>} padded={false}>
                  <People rows={byDate(t.date)} date={t.date} manage={manage} past />
                </Card>
              ))}
          </>
        ) : null}
      </div>
    </>
  );
}
