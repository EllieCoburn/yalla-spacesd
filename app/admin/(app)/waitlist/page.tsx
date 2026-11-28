import Link from "next/link";
import { and, asc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { ActionForm, Disclosure, TextField } from "@/components/admin/forms";
import { JoinWaitlistForm } from "@/components/admin/programs/JoinWaitlistForm";
import { Card, Empty, FilterBar, FilterField, inputCls, Notice, PageHeader, Pill, Stat, Status, Tabs } from "@/components/admin/ui";
import { familiesForPicker, waitlistRows } from "@/lib/admin/queries/programs";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { programs, sessions, waitlistEntries } from "@/lib/db/schema";
import { addDaysISO, fmtDate, fmtDateTime, fmtTime, localDateOf, todayLA } from "@/lib/time";
import { expireAction, offerAction, removeAction } from "./actions";

export const metadata = { title: "Waitlist" };

const HISTORY = ["accepted", "lapsed", "expired", "declined", "removed"];
const HISTORY_LABEL: Record<string, string> = { accepted: "Accepted", lapsed: "Date passed", expired: "Offer expired", declined: "Declined", removed: "Removed" };

type Row = Awaited<ReturnType<typeof waitlistRows>>[number];
type View = "upcoming" | "past" | "history";

export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ view?: string; program?: string; session?: string; status?: string; offered?: string; until?: string }> }) {
  const staff = await requirePermission("bookings.view");
  const sp = await searchParams;
  const db = getDb();
  const canManage = can(staff, "waitlist.manage");
  const today = todayLA();
  const view: View = sp.view === "past" ? "past" : sp.view === "history" ? "history" : "upcoming";
  const historyStatus = HISTORY.includes(sp.status ?? "") ? sp.status! : "accepted";
  const programId = sp.program || undefined;

  const [rows, progs, counts] = await Promise.all([
    waitlistRows(db, { programId, sessionId: sp.session || undefined, ...(view === "history" ? { status: historyStatus } : { when: view }) }),
    db.select().from(programs).orderBy(asc(programs.name)),
    tabCounts(programId),
  ]);
  const upcoming = canManage
    ? await db
        .select({ s: sessions, p: programs })
        .from(sessions)
        .innerJoin(programs, eq(programs.id, sessions.programId))
        .where(and(gte(sessions.localDate, today), lte(sessions.localDate, addDaysISO(today, 90)), eq(sessions.status, "scheduled"), eq(programs.waitlistEnabled, true), eq(programs.status, "published")))
        .orderBy(asc(sessions.startsAt))
        .limit(300)
    : [];
  const fams = canManage ? await familiesForPicker(db) : [];
  const offeredLapsed = rows.filter((r) => r.e.status === "offered" && r.e.offerExpiresAt && r.e.offerExpiresAt < new Date()).length;

  // At a glance (upcoming only).
  const waiting = rows.filter((r) => r.e.status === "waiting");
  const offers = rows.filter((r) => r.e.status === "offered");
  const dates = [...new Set(rows.map((r) => r.s?.localDate).filter(Boolean) as string[])].sort();
  const openNow = waiting.filter((r) => r.canOffer).length;

  const params = (v: View) => {
    const q = new URLSearchParams();
    if (v !== "upcoming") q.set("view", v);
    if (programId) q.set("program", programId);
    const s = q.toString();
    return `/admin/waitlist${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Waitlist"
        subtitle="Who is waiting, for which day, and who can be offered a spot. Offers hold the spot for an acceptance window; nothing is charged or confirmed until the family completes checkout."
        actions={
          canManage && view === "upcoming" ? (
            <ActionForm action={expireAction} className="" submit={{ label: offeredLapsed ? `Expire ${offeredLapsed} lapsed offer${offeredLapsed === 1 ? "" : "s"}` : "Expire lapsed offers", variant: "secondary" }}>
              <span />
            </ActionForm>
          ) : null
        }
      />
      {sp.offered ? (
        <div className="mb-5">
          <Notice tone="positive" title={`Offer sent · ${sp.offered}`}>
            The spot is held{sp.until ? ` until ${sp.until}` : ""}. The family’s message is in Messages. Nothing is charged unless they accept and pay.
          </Notice>
        </div>
      ) : null}

      <Tabs
        current={view}
        tabs={[
          { key: "upcoming", label: "Upcoming", href: params("upcoming"), count: counts.upcoming },
          { key: "past", label: "Past dates", href: params("past"), count: counts.past },
          { key: "history", label: "History", href: params("history") },
        ]}
      />

      <FilterBar action="/admin/waitlist">
        {view !== "upcoming" ? <input type="hidden" name="view" value={view} /> : null}
        <FilterField label="Program">
          <select name="program" defaultValue={sp.program ?? ""} className={inputCls}>
            <option value="">All programs</option>
            {progs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </FilterField>
        {view === "history" ? (
          <FilterField label="Outcome">
            <select name="status" defaultValue={historyStatus} className={inputCls}>
              {HISTORY.map((s) => (
                <option key={s} value={s}>
                  {HISTORY_LABEL[s]}
                </option>
              ))}
            </select>
          </FilterField>
        ) : null}
        {sp.session ? <input type="hidden" name="session" value={sp.session} /> : null}
      </FilterBar>

      {view === "upcoming" ? (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Waiting" value={new Set(waiting.map((r) => r.f.id)).size} sub={`${waiting.length} request${waiting.length === 1 ? "" : "s"}`} />
          <Stat label="Offers out" value={offers.length} sub={offers.length ? "Spots held while families decide" : "No spots held right now"} />
          <Stat label="Can be offered now" value={openNow} sub={openNow ? "A spot is open for them" : "Every waitlisted session is full"} tone={openNow ? "warning" : undefined} />
          <Stat label="Next date" value={dates[0] ? dayName(dates[0], today) : "—"} sub={dates[0] ? `${fmtDate(dates[0], "EEE d MMM")} · ${dates.length} date${dates.length === 1 ? "" : "s"} with a waitlist` : "No upcoming waitlists"} />
        </div>
      ) : view === "past" ? (
        <div className="mb-6">
          <Notice tone="info" title="Dates that have passed">
            These families were still waiting when the session ended and didn’t get a spot. They’re no longer on the active waitlist. Nothing was sent or charged.
          </Notice>
        </div>
      ) : null}

      <div className={view === "upcoming" ? "grid gap-6 xl:grid-cols-[1fr_21rem]" : ""}>
        <div className="min-w-0 space-y-8">
          {rows.length === 0 ? (
            <Card>
              <Empty title={view === "upcoming" ? "No one is waiting" : view === "past" ? "No past waitlists" : "Nothing here yet"}>
                {view === "upcoming" ? "When a session is full and the program allows a waitlist, families can join here, or you can add them." : "Entries show up here once a waitlist has an outcome."}
              </Empty>
            </Card>
          ) : (
            groupByDate(rows, view).map(([date, bySession]) => (
              <section key={date} aria-labelledby={`d-${date}`}>
                <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 id={`d-${date}`} className="font-serif text-[1.35rem] leading-tight text-ink">
                    {date === "any" ? "Any date" : dayName(date, today)}
                    {date !== "any" ? <span className="ml-2.5 text-[0.82rem] font-sans tracking-[0.06em] text-ink-soft uppercase">{fmtDate(date, "EEE d MMMM")}</span> : null}
                  </h2>
                  <p className="text-[0.8rem] text-ink-soft">
                    {plural(bySession.reduce((n, [, rs]) => n + rs.length, 0), "family", "families")} · {plural(bySession.length, "session", "sessions")}
                  </p>
                </header>
                <div className="space-y-3">
                  {bySession.map(([key, rs]) => (
                    <SessionGroup key={key} rows={rs} view={view} canManage={canManage} />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>

        {view === "upcoming" ? (
          <aside className="space-y-6">
            {canManage ? (
              <Card title="Add a family to a waitlist">
                <JoinWaitlistForm
                  families={fams}
                  sessions={upcoming.map(({ s, p }) => ({ id: s.id, label: `${fmtDate(s.localDate, "EEE d MMM")} ${fmtTime(s.startsAt)} · ${s.title ?? p.name}` }))}
                />
              </Card>
            ) : null}
            <Notice tone="info" title="How offers work">
              An offer creates a held booking for the acceptance window, so the spot can’t be sold to anyone else. If the family doesn’t complete checkout in time, the hold lapses and the spot is released. Families are never charged automatically. When a session ends, anyone still waiting moves to Past dates.
            </Notice>
          </aside>
        ) : null}
      </div>
    </>
  );
}

/** One session's line: who is waiting, in order, with what it would take to offer them a spot. */
function SessionGroup({ rows, view, canManage }: { rows: Row[]; view: View; canManage: boolean }) {
  const r0 = rows[0];
  const waitingN = rows.filter((r) => r.e.status === "waiting").length;
  const offersN = rows.filter((r) => r.e.status === "offered").length;
  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 px-5 py-3.5">
        <div className="min-w-0">
          {r0.s ? (
            <Link href={`/admin/sessions/${r0.s.id}`} className="group">
              <span className="font-medium text-ink group-hover:text-blue">{r0.s.title ?? r0.p.name}</span>
              <span className="ml-2 text-[0.84rem] text-ink-soft">
                {fmtTime(r0.s.startsAt)} – {fmtTime(r0.s.endsAt)}
              </span>
            </Link>
          ) : (
            <span className="font-medium text-ink">
              {r0.p.name} <span className="ml-1 text-[0.84rem] font-normal text-ink-soft">No session chosen yet</span>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {view === "upcoming" && r0.remaining != null ? (
            r0.remaining <= 0 ? (
              <Pill tone="muted" icon="minus">
                Full
              </Pill>
            ) : (
              <Pill tone="positive" icon="check">
                {r0.remaining} open now
              </Pill>
            )
          ) : null}
          {view === "upcoming" && r0.s ? <Pill tone="neutral">{r0.s.capacity} spots</Pill> : null}
          {view === "past" ? (
            <Pill tone="muted" icon="minus">
              {rows.length} didn’t get a spot
            </Pill>
          ) : null}
          {view === "upcoming" && waitingN ? <Pill tone="neutral" icon="dot">{waitingN} waiting</Pill> : null}
          {view === "upcoming" && offersN ? (
            <Pill tone="info" icon="clock">
              {offersN} offer{offersN === 1 ? "" : "s"} out
            </Pill>
          ) : null}
        </div>
      </div>
      <ol className="divide-y divide-ink/8">
        {rows.map((r) => (
          <EntryRow key={r.e.id} r={r} view={view} canManage={canManage} />
        ))}
      </ol>
    </Card>
  );
}

function EntryRow({ r, view, canManage }: { r: Row; view: View; canManage: boolean }) {
  const active = view === "upcoming" && (r.e.status === "waiting" || r.e.status === "offered");
  return (
    <li className="grid gap-x-5 gap-y-3 px-5 py-4 md:grid-cols-[2.25rem_minmax(0,1.5fr)_minmax(0,1.25fr)_minmax(0,1fr)] xl:grid-cols-[2.25rem_minmax(0,1.5fr)_minmax(0,1.25fr)_minmax(0,1fr)_12.5rem]">
      <div className="hidden md:block">
        {r.position ? (
          <span className="grid size-8 place-items-center rounded-full bg-mist font-serif text-[0.95rem] text-ink tabular-nums" title={`#${r.position} in line`}>
            {r.position}
          </span>
        ) : (
          <span className="grid size-8 place-items-center rounded-full border border-ink/10 text-[0.8rem] text-ink-soft">–</span>
        )}
      </div>

      <div className="min-w-0">
        <Link href={`/admin/families/${r.f.id}`} className="font-medium text-ink hover:text-blue">
          {r.f.name}
        </Link>
        <span className="block text-[0.82rem] text-ink-soft">
          {r.kids.map((k) => k.preferredName || k.firstName).join(", ") || "No children listed"}
          {" · "}
          {r.e.partySize} {r.e.partySize === 1 ? "spot" : "spots"}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.75rem] text-ink-soft">
          {r.e.dayLength ? <Pill tone={r.e.dayLength === "half" ? "info" : "neutral"}>{r.e.dayLength === "half" ? "Half day" : "Full day"}</Pill> : null}
          <span>
            Joined {fmtDate(localDateOf(r.e.createdAt), "d MMM")}
            {r.position ? <span className="md:hidden"> · #{r.position} in line</span> : null}
          </span>
        </span>
        {r.e.notes ? <span className="mt-1 block text-[0.75rem] whitespace-pre-line text-ink-soft italic">{r.e.notes}</span> : null}
      </div>

      <div className="min-w-0">
        {view !== "upcoming" ? null : r.ineligible.length ? (
          <Pill tone="critical" icon="alert">
            Age: {r.ineligible.join(", ")}
          </Pill>
        ) : r.blocking.length ? (
          <Pill tone="warning" icon="alert">
            Paperwork needed
          </Pill>
        ) : (
          <Pill tone="positive" icon="check">
            Eligible
          </Pill>
        )}
        {view === "upcoming" && r.blocking.length ? (
          <Link href={`/admin/families/${r.f.id}#paperwork`} className="mt-1.5 block text-[0.78rem] leading-snug text-blue hover:underline">
            {r.blocking.join(", ")}
          </Link>
        ) : null}
      </div>

      <div>
        <Status kind="waitlist" value={view === "past" && r.e.status !== "lapsed" ? "lapsed" : r.e.status} />
        {r.e.status === "offered" && r.e.offerExpiresAt && view === "upcoming" ? (
          <span className={`mt-1 block text-[0.75rem] ${r.e.offerExpiresAt < new Date() ? "text-[#8a2333]" : "text-ink-soft"}`}>
            {r.e.offerExpiresAt < new Date() ? "Lapsed " : "Held until "}
            {fmtDateTime(r.e.offerExpiresAt)}
          </span>
        ) : null}
        {r.e.offerBookingId ? (
          <Link href={`/admin/bookings/${r.e.offerBookingId}`} className="mt-0.5 block text-[0.75rem] text-blue hover:underline">
            Offer booking →
          </Link>
        ) : null}
      </div>

      {canManage && active ? (
        <div className="space-y-2 md:col-span-3 md:col-start-2 xl:col-span-1 xl:col-start-auto">
          {r.e.status === "waiting" ? (
            r.canOffer ? (
              <Disclosure label="Offer spot">
                <ActionForm
                  action={offerAction}
                  submit={{ label: "Send offer" }}
                  confirm={{ title: `Offer ${r.e.partySize} spot${r.e.partySize === 1 ? "" : "s"} to ${r.f.name}?`, body: `The spot is held for the window you set and released automatically if they don’t accept. They won’t be charged unless they complete checkout.${r.blocking.length ? ` They’ll need to complete ${r.blocking.join(", ")} before they can pay.` : ""}`, confirmLabel: "Send offer" }}
                >
                  <input type="hidden" name="entryId" value={r.e.id} />
                  <TextField name="windowHours" label="Acceptance window (hours)" type="number" defaultValue={r.p.offerWindowHours} />
                </ActionForm>
              </Disclosure>
            ) : (
              <p className="text-[0.75rem] leading-snug text-ink-soft">
                {r.ineligible.length ? "Not eligible by age." : !r.s ? "Choose a session to offer." : r.blocking.length ? "Paperwork first, then an offer can hold a spot." : "Waiting for a spot to open."}
              </p>
            )
          ) : null}
          <Disclosure label="Remove">
            <ActionForm action={removeAction} submit={{ label: "Update", variant: "secondary" }}>
              <input type="hidden" name="entryId" value={r.e.id} />
              <fieldset className="space-y-1.5 text-[0.84rem]">
                <legend className="sr-only">Reason</legend>
                <label className="flex items-center gap-2">
                  <input type="radio" name="status" value="removed" defaultChecked /> Remove
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="status" value="declined" /> Family declined
                </label>
              </fieldset>
              <TextField name="note" label="Note (optional)" />
            </ActionForm>
          </Disclosure>
        </div>
      ) : null}
    </li>
  );
}

/** Date → session → entries in line order. Upcoming runs soonest first; past and history most recent first. */
function groupByDate(rows: Row[], view: View): [string, [string, Row[]][]][] {
  const byDate = new Map<string, Map<string, Row[]>>();
  for (const r of rows) {
    const d = r.s?.localDate ?? "any";
    const k = r.s?.id ?? `program:${r.p.id}`;
    if (!byDate.has(d)) byDate.set(d, new Map());
    const m = byDate.get(d)!;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(r);
  }
  const desc = view !== "upcoming";
  const dates = [...byDate.keys()].sort((a, b) => (a === "any" ? 1 : b === "any" ? -1 : desc ? b.localeCompare(a) : a.localeCompare(b)));
  return dates.map((d) => {
    const sessionsFor = [...byDate.get(d)!.entries()];
    sessionsFor.sort(([, a], [, b]) => (a[0].s?.startsAt?.getTime() ?? 0) - (b[0].s?.startsAt?.getTime() ?? 0));
    // Waiting entries in line order first, then offers out.
    for (const [, rs] of sessionsFor) rs.sort((a, b) => (a.position ?? 999) - (b.position ?? 999) || a.e.createdAt.getTime() - b.e.createdAt.getTime());
    return [d, sessionsFor];
  });
}

function dayName(date: string, today: string) {
  if (date === today) return "Today";
  if (date === addDaysISO(today, 1)) return "Tomorrow";
  if (date === addDaysISO(today, -1)) return "Yesterday";
  return fmtDate(date, "EEEE");
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

async function tabCounts(programId?: string) {
  const db = getDb();
  const now = new Date();
  const open = inArray(waitlistEntries.status, ["waiting", "offered"]);
  const prog = programId ? eq(waitlistEntries.programId, programId) : undefined;
  const count = (where: ReturnType<typeof and>) =>
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(waitlistEntries)
      .leftJoin(sessions, eq(sessions.id, waitlistEntries.sessionId))
      .where(and(where, prog))
      .then((r) => r[0].n);
  const [upcoming, past] = await Promise.all([
    count(and(open, or(isNull(waitlistEntries.sessionId), gte(sessions.endsAt, now)))),
    count(or(eq(waitlistEntries.status, "lapsed"), and(open, lt(sessions.endsAt, now)))),
  ]);
  return { upcoming, past };
}
