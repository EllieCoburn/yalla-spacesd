import Form from "next/form";
import Link from "next/link";
import { balanceCategory, balanceEligible } from "@/lib/booking/balance-eligibility";
import { invoiceEvidence, reconciliation } from "@/lib/circle/reconcile";
import { asc, desc } from "drizzle-orm";
import { ActionForm, Checkbox, MoneyField, SelectField, TextField, WeekdayPicker } from "@/components/admin/forms";
import { Card, Empty, FilterBar, FilterField, inputCls, Money, Notice, PageHeader, Stat, Table, Tabs } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { circleReleases, cohorts, playPassPlans, programs } from "@/lib/db/schema";
import { getPolicy } from "@/lib/ops/settings";
import { paymentsStatus } from "@/lib/payments/provider";
import { circleSpotSessions, financialReport, memberList, outstandingBalances, overview } from "@/lib/circle/admin";
import { circleInsights } from "@/lib/circle/reports";
import { releaseConfig } from "@/lib/circle/priority";
import { upcomingReleases } from "@/lib/circle/release";
import { FLEX_GROUPS } from "@/lib/booking/flex";
import { listPolicies } from "@/lib/ops/settings";
import { addDaysISO, fmtDate, fmtDateTime, todayLA, localDateOf } from "@/lib/time";
import { circleSpotsAction, eligibilityAction, newPlanAction, weeklyReleaseAction } from "./actions";

export const metadata = { title: "Yalla Circle" };

const STATUS: Record<string, string> = { active: "Active", past_due: "Payment failed", pending: "Setting up", canceled: "Ended" };

export default async function PlayPassesAdmin({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; month?: string }> }) {
  const staff = await requirePermission("playpass.view");
  const sp = await searchParams;
  const tab = sp.tab ?? "overview";
  const db = getDb();
  const manage = can(staff, "playpass.manage");
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : todayLA().slice(0, 7);
  const pay = paymentsStatus();
  const cohortOptions = await db.select({ id: cohorts.id, name: cohorts.name }).from(cohorts).orderBy(asc(cohorts.name));

  return (
    <>
      <PageHeader
        title="Yalla Circle"
        subtitle="The flexible household membership. Each paid month adds the family’s contribution plus Yalla’s complimentary Circle credit to one family wallet, used for the programs switched on under Eligible services. Separate from every family’s Yalla Wallet."
      />
      {pay.provider === "test" ? (
        <div className="mb-5">
          <Notice tone="info" title="Test mode">
            Signups use the built-in test checkout and no money moves. Live charging starts only when Stripe keys are added and approved (see docs/YALLA_CIRCLE.md).
          </Notice>
        </div>
      ) : null}
      <Tabs
        current={tab}
        tabs={[
          { key: "overview", label: "Overview", href: `/admin/circle?tab=overview` },
          { key: "members", label: "Members", href: `/admin/circle?tab=members` },
          { key: "offerings", label: "Memberships & pricing", href: `/admin/circle?tab=offerings` },
          { key: "eligibility", label: "Eligible services", href: `/admin/circle?tab=eligibility` },
          { key: "priority", label: "Priority booking", href: `/admin/circle?tab=priority` },
          { key: "reports", label: "Reports", href: `/admin/circle?tab=reports` },
          { key: "balances", label: "Balances", href: `/admin/circle?tab=balances` },
          { key: "reconciliation", label: "Reconciliation", href: `/admin/circle?tab=reconciliation` },
        ]}
      />
      {tab === "overview" ? (
        <Overview month={month} />
      ) : tab === "members" ? (
        <Members q={sp.q} />
      ) : tab === "offerings" ? (
        <Offerings manage={manage} />
      ) : tab === "eligibility" ? (
        <Eligibility manage={manage} />
      ) : tab === "priority" ? (
        <Priority manage={manage} />
      ) : tab === "reports" ? (
        <Reports month={month} />
      ) : tab === "reconciliation" ? (
        <Reconciliation />
      ) : (
        <Balances />
      )}
    </>
  );

  async function Overview({ month }: { month: string }) {
    const o = await overview(db, month);
    const r = await financialReport(db, month);
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(`${todayLA().slice(0, 7)}-15T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - i);
      return d.toISOString().slice(0, 7);
    });
    return (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Active members" value={o.active} sub={o.tiers.map(([n, c]) => `${n} ${c}`).join(" · ") || "None yet"} href="/admin/circle?tab=members" />
          <Stat label="Monthly recurring" value={<Money cents={o.mrrCents} />} sub={`${o.endingN} set to end · ${o.pendingChangesN} changing next month`} />
          <Stat label="Payment failures" value={o.failedN} tone={o.failedN || o.pastDue ? "warning" : undefined} sub={`${o.pastDue} membership${o.pastDue === 1 ? "" : "s"} past due now`} />
          <Stat label="Wallet balances owed" value={<Money cents={o.liabilityCents} />} sub="Prepaid value families can still spend" href="/admin/circle?tab=balances" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Payments this month" value={o.paymentsN} sub={<Money cents={o.paymentsCents} />} />
          <Stat label="Redeemed this month" value={<Money cents={o.redeemedCents} />} sub="Spent on experiences, net of returns" />
          <Stat label="Next renewals" value={<Money cents={o.upcomingRenewalCents} />} sub="Due on the 1st (memberships still renewing)" />
          <Stat label="Ended this month" value={o.cancelledN} sub={`${o.changesThisMonthN} plan change${o.changesThisMonthN === 1 ? "" : "s"} requested`} />
        </div>

        <Card
          title={`Financial summary · ${fmtDate(`${month}-01`, "MMMM yyyy")}`}
          actions={
            <Form action="/admin/circle" className="flex items-center gap-2">
              <input type="hidden" name="tab" value="overview" />
              <select name="month" defaultValue={month} className={`${inputCls} h-8 py-0`}>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {fmtDate(`${m}-01`, "MMMM yyyy")}
                  </option>
                ))}
              </select>
              <button className="text-blue">Show</button>
            </Form>
          }
        >
          <p className="mb-4 text-[0.82rem] text-ink-soft">
            Cash and prepaid value are kept apart: membership payments are cash received; wallet allocations and redemptions move prepaid value and are never added to
            receipts. Ask your accountant how to recognize prepaid membership revenue.
          </p>
          <Table
            dense
            head={["", "Amount", "What it is"]}
          >
            {[
              ["1. Membership cash collected", r.membershipCashCents, `Circle payments received, less ${r.membershipRefundsCents ? "refunds" : "any refunds"}`],
              ["2. Wallet value allocated", r.allocatedCents, "Balances added to wallets (monthly allocations and adjustments)"],
              ["3. Wallet value redeemed", r.redeemedCents, "Spent on experiences, net of cancellations returned to wallets"],
              ["4. Unredeemed balances", r.unredeemedCents, `All wallet balances at the end of ${fmtDate(r.periodEnd, "MMMM d")}`],
              ["5. Direct booking revenue", r.directBookingCents, "Card payments for bookings with no Circle balance"],
              ["6. Members’ additional card payments", r.memberCardCents, "Card top-ups on bookings partly paid from a Circle membership"],
            ].map(([k, v, note]) => (
              <tr key={k as string}>
                <td className="font-medium">{k}</td>
                <td className="tabular-nums">
                  <Money cents={v as number} />
                </td>
                <td className="text-ink-soft">{note}</td>
              </tr>
            ))}
          </Table>
          {r.reversedCents ? <p className="mt-3 text-[0.8rem] text-ink-soft">Also this month: <Money cents={r.reversedCents} /> of wallet value reversed after refunded or disputed membership payments.</p> : null}
        </Card>
      </div>
    );
  }

  async function Members({ q }: { q?: string }) {
    const rows = await memberList(db, q?.slice(0, 60));
    return (
      <>
        <FilterBar action="/admin/circle">
          <input type="hidden" name="tab" value="members" />
          <FilterField label="Search">
            <input name="q" defaultValue={q ?? ""} placeholder="Family, guardian or email" className={inputCls} />
          </FilterField>
        </FilterBar>
        <Card padded={false}>
          {rows.length ? (
            <Table head={["Family", "Membership", "Status", "Balance", "Next renewal"]}>
              {rows.map((r) => (
                <tr key={r.f.id}>
                  <td>
                    <Link href={`/admin/circle/${r.f.id}`} className="font-medium text-ink hover:text-blue">
                      {r.f.name}
                    </Link>
                  </td>
                  <td>{r.plan.name}</td>
                  <td>
                    {STATUS[r.s.status] ?? r.s.status}
                    {r.s.cancelAtPeriodEnd && r.s.status === "active" ? <span className="block text-[0.75rem] text-ink-soft">Ending</span> : null}
                  </td>
                  <td className="tabular-nums">
                    <Money cents={r.balanceCents} />
                  </td>
                  <td>{r.s.nextRenewalOn && !r.s.cancelAtPeriodEnd && (r.s.status === "active" || r.s.status === "past_due") ? fmtDate(r.s.nextRenewalOn) : "—"}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="p-5">
              <Empty title={q ? "No matching members" : "No Circle members yet"}>Families join from the Circle membershipes page on the website.</Empty>
            </div>
          )}
        </Card>
      </>
    );
  }

  async function Offerings({ manage }: { manage: boolean }) {
    const all = await db.select().from(playPassPlans).orderBy(asc(playPassPlans.sortOrder), asc(playPassPlans.createdAt));
    const current = all.filter((p) => p.active);
    const retired = all.filter((p) => !p.active);
    return (
      <div className="space-y-6">
        <Notice tone="info">
          A new price or monthly amount applies to <strong>new members only</strong>. Existing members keep the pass they joined on; changing their price needs notice
          to them first, and is done in Stripe.
        </Notice>
        <div className="grid gap-4 lg:grid-cols-3">
          {current.map((p) => (
            <Card key={p.id} title={p.name}>
              <p className="font-serif text-[1.6rem]">
                <Money cents={p.priceCents} />
                <span className="text-[0.85rem] text-ink-soft"> /month</span>
              </p>
              <p className="text-[0.88rem]">
                <Money cents={p.allocationCents} /> to spend · <Money cents={p.allocationCents - p.priceCents} /> complimentary
                {p.badge ? <span className="ml-2 rounded-full bg-blue/10 px-2 py-0.5 text-[0.72rem] text-blue">{p.badge}</span> : null}
              </p>
              {manage ? (
                <div className="mt-5 border-t border-ink/8 pt-4">
                  <ActionForm action={newPlanAction} submit={{ label: "Save for new members" }} confirm={{ title: `Change ${p.name} for new members?`, body: "Existing members aren’t affected.", confirmLabel: "Save" }}>
                    <input type="hidden" name="tier" value={p.tier} />
                    <TextField name="name" label="Name" defaultValue={p.name} />
                    <MoneyField name="price" label="Monthly contribution" defaultValue={p.priceCents} required />
                    <MoneyField name="allocation" label="Monthly credit to spend (contribution + complimentary)" defaultValue={p.allocationCents} required />
                    <TextField name="badge" label="Highlight on the card (optional, e.g. Best value)" defaultValue={p.badge ?? ""} />
                  </ActionForm>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
        {retired.length ? (
          <Card title="Earlier versions (still serving their members)" padded={false}>
            <Table dense head={["Membership", "Price", "Balance", "Retired"]}>
              {retired.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>
                    <Money cents={p.priceCents} />
                  </td>
                  <td>
                    <Money cents={p.allocationCents} />
                  </td>
                  <td>{p.retiredAt ? fmtDate(localDateOf(p.retiredAt)) : "—"}</td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : null}
      </div>
    );
  }

  async function Eligibility({ manage }: { manage: boolean }) {
    const rows = (await db.select().from(programs).orderBy(asc(programs.name))).filter((p) => p.status !== "archived");
    const CATEGORY: Record<string, string> = { camp_yalla: "Camp Yalla", yalla_happenings: "Yalla Happenings", yalla_flex: "Yalla Flex", club_yalla: "Club Yalla", other: "Other" };
    return (
      <div className="space-y-5">
        <Notice tone="info" title="One setting for every page">
          What you switch on here is what the Circle page lists, what checkout lets members pay with their balance (and gives the {await getPolicy(db, "circle.memberDiscountPercent")}% member saving on), and what emails
          name. Single sessions (for example one Yalla Happening) can be switched on from the session’s page. Club Yalla tuition, private events, coworking and in-home services stay off
          unless you switch them on.
        </Notice>
        <Card title="Eligible services" padded={false}>
          <Table head={["Program", "Category", "Yalla Circle balance", "Yalla Wallet credit"]}>
            {rows.map((p) => {
              const on = p.playPassEligible && p.walletRedemptionAllowed;
              return (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    <span className="block text-[0.75rem] text-ink-soft">{p.status === "published" ? "Published" : p.status}</span>
                  </td>
                  <td>{CATEGORY[balanceCategory(p.kind)]}</td>
                  <td>
                    {manage && p.kind !== "membership" ? (
                      <ActionForm action={eligibilityAction} className="flex items-center gap-3" submit={{ label: on ? "Switch off" : "Switch on", variant: on ? "secondary" : "primary" }}>
                        <input type="hidden" name="programId" value={p.id} />
                        {on ? null : <input type="hidden" name="eligible" value="on" />}
                        <span className={on ? "text-[#1d6b45]" : "text-ink-soft"}>{on ? "Eligible" : "Not eligible"}</span>
                      </ActionForm>
                    ) : (
                      <span className={on ? "text-[#1d6b45]" : "text-ink-soft"}>{p.kind === "membership" ? "Never (billed as tuition)" : on ? "Eligible" : "Not eligible"}</span>
                    )}
                  </td>
                  <td className="text-ink-soft">{balanceEligible(p.kind) ? "Eligible" : "Not eligible"}</td>
                </tr>
              );
            })}
          </Table>
          <p className="px-5 py-4 text-[0.8rem] text-ink-soft">
            Yalla Wallet credit follows each program’s type (Camp Yalla and Yalla Happenings). Circle value returned to the Wallet from a cancelled booking can be used wherever Circle balance
            can.
          </p>
        </Card>
      </div>
    );
  }

  async function Priority({ manage }: { manage: boolean }) {
    const cfg = await releaseConfig(db);
    const all = (await db.select().from(programs).orderBy(asc(programs.name))).filter((p) => p.status === "published" && p.kind !== "membership" && p.kind !== "private_event");
    const releases = await upcomingReleases(db, 4);
    const log = await db.select().from(circleReleases).orderBy(desc(circleReleases.weekStart)).limit(6);
    const spots = await circleSpotSessions(db, 28);
    const pendingDecision = (await listPolicies(db)).filter((p) => p.key.startsWith("circle.") && p.needsDecision);
    const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return (
      <div className="space-y-5">
        {pendingDecision.length ? (
          <Notice tone="warning" title="Needs your decision before launch">
            {pendingDecision.map((p) => p.label).join(" · ")}. These use sensible defaults until saved in{" "}
            <Link href="/admin/settings?tab=policies" className="underline">
              Settings → Policies → Yalla Circle
            </Link>
            .
          </Notice>
        ) : null}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Weekly release" value={`${DAYS[cfg.weekday]} ${cfg.time}`} sub="Pacific time · Circle families first" />
          <Stat label="Circle-only window" value={`${cfg.windowHours} hours`} sub="Then open to everyone" />
          <Stat label="Unused Circle spots open" value={cfg.unusedReleaseHours ? `${cfg.unusedReleaseHours}h before` : "At the start"} sub="To every family" />
          <Stat label="Programs releasing weekly" value={all.filter((p) => p.weeklyRelease).length} sub={all.filter((p) => p.weeklyRelease).map((p) => p.name).join(", ") || "None yet"} />
        </div>

        <Card title="Weekly release by program" padded={false}>
          <p className="px-5 pt-4 text-[0.85rem] text-ink-soft">
            When on, each week (Monday to Sunday) opens online at the weekly release: to Circle families first, then everyone. Before that, families can’t book that week online; staff
            always can. Off: sessions open as they do today.
          </p>
          <Table head={["Program", "Weekly release", ""]}>
            {all.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.weeklyRelease ? <span className="text-[#1d6b45]">On</span> : <span className="text-ink-soft">Off</span>}</td>
                <td className="text-right">
                  {manage ? (
                    <ActionForm
                      action={weeklyReleaseAction}
                      className="inline-flex"
                      submit={{ label: p.weeklyRelease ? "Turn off" : "Turn on", variant: p.weeklyRelease ? "secondary" : "primary" }}
                      confirm={p.weeklyRelease ? undefined : { title: `Release ${p.name} weekly?`, body: "Families (including non-members) will only be able to book a week online once it has been released. Already-booked reservations aren’t affected.", confirmLabel: "Turn on" }}
                    >
                      <input type="hidden" name="programId" value={p.id} />
                      {p.weeklyRelease ? null : <input type="hidden" name="on" value="on" />}
                    </ActionForm>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Coming releases">
            <ul className="space-y-2 text-[0.88rem]">
              {releases.map((r) => (
                <li key={r.weekStart} className="flex justify-between gap-4">
                  <span>
                    Week of {fmtDate(r.weekStart, "EEE d MMM")}
                    <span className="block text-[0.75rem] text-ink-soft">
                      Circle {fmtDateTime(r.memberOpensAt)} · everyone {fmtDateTime(r.publicOpensAt)}
                    </span>
                  </span>
                  <span className="text-[0.8rem] text-ink-soft">{r.public ? "Open" : r.open ? "Circle window" : "Scheduled"}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[0.78rem] text-ink-soft">The “Your week at Yalla is ready to plan” email goes to active members once per week, with the evening run after the release.</p>
          </Card>
          <Card title="Release emails sent">
            {log.length ? (
              <ul className="space-y-2 text-[0.88rem]">
                {log.map((r) => (
                  <li key={r.id} className="flex justify-between gap-4">
                    <span>Week of {fmtDate(r.weekStart, "d MMM")}</span>
                    <span className="text-ink-soft">{r.emailedAt ? `${r.recipients} famil${r.recipients === 1 ? "y" : "ies"} · ${fmtDateTime(r.emailedAt)}` : "Sending…"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="None yet">The first email goes out after the first weekly release.</Empty>
            )}
          </Card>
        </div>

        {manage ? (
          <Card title="Set aside Circle spots">
            <p className="mb-4 text-[0.85rem] text-ink-soft">
              Spots come out of each session’s own capacity (never extra children), and are capped at it. Circle families fill them first; non-members can book only the rest until the
              unused-spot release. Set 0 to remove.
            </p>
            <ActionForm action={circleSpotsAction} submit={{ label: "Save Circle spots" }} className="grid gap-4 md:grid-cols-2">
              <SelectField name="programId" label="Program" options={all.map((p) => ({ value: p.id, label: p.name }))} />
              <SelectField
                name="group"
                label="Cohort or age group"
                options={[{ value: "", label: "All of this program’s sessions" }, ...cohortOptions.map((c) => ({ value: `cohort:${c.id}`, label: `Cohort: ${c.name}` })), ...FLEX_GROUPS.map((g) => ({ value: `age:${g.minAge}`, label: `Yalla Flex age group: ${g.cohort} (${g.label})` }))]}
              />
              <TextField name="from" label="From" type="date" defaultValue={todayLA()} />
              <TextField name="to" label="To" type="date" defaultValue={addDaysISO(todayLA(), 27)} />
              <WeekdayPicker name="weekdays" defaultValue={[1, 2, 3, 4, 5]} />
              <TextField name="spots" label="Circle spots per session" type="number" defaultValue={2} />
            </ActionForm>
          </Card>
        ) : null}

        <Card title="Circle spots in the next four weeks" padded={false}>
          {spots.length ? (
            <Table dense head={["Session", "Capacity", "Circle spots", "Taken by Circle families", "Still kept"]}>
              {spots.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/admin/sessions/${r.id}`} className="hover:text-blue">
                      {r.program}
                    </Link>
                    <span className="block text-[0.75rem] text-ink-soft">
                      {fmtDate(r.localDate, "EEE d MMM")}
                      {r.minAgeMonths != null ? ` · ${FLEX_GROUPS.find((g) => g.minAge === r.minAgeMonths)?.cohort ?? `${r.minAgeMonths}+ months`}` : ""}
                    </span>
                  </td>
                  <td className="tabular-nums">{r.capacity}</td>
                  <td className="tabular-nums">{r.circleSpots}</td>
                  <td className="tabular-nums">{r.circleUsed}</td>
                  <td className="tabular-nums">{Math.max(0, r.circleSpots - r.circleUsed)}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="p-5">
              <Empty title="No Circle spots set aside">Use the form above to set aside spots by program, cohort, weekday and dates.</Empty>
            </div>
          )}
        </Card>
      </div>
    );
  }

  async function Reports({ month }: { month: string }) {
    const r = await circleInsights(db, month);
    const f = await financialReport(db, month);
    return (
      <div className="space-y-5">
        <Notice tone="info" title="Funding and spending are reported separately">
          Membership payments are cash collected. Balance spent on bookings is that same prepaid money being used, so it isn’t new revenue and isn’t added to it.
        </Notice>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Monthly recurring billings" value={<Money cents={r.tiers.reduce((s, t) => s + t.mrr, 0)} />} sub={`${r.tiers.reduce((s, t) => s + t.n, 0)} active memberships`} />
          <Stat label="Membership cash this month" value={<Money cents={f.membershipCashCents} />} sub={`Refunds ${(f.membershipRefundsCents / 100).toFixed(2)}`} />
          <Stat label="Purchased balance outstanding" value={<Money cents={r.owedPurchasedCents} />} sub="Owed to families · never expires" />
          <Stat label="Complimentary credit outstanding" value={<Money cents={r.owedComplimentaryCents} />} sub="Yalla’s credit not yet used" />
          <Stat label="Balance added this month" value={<Money cents={r.fundedPurchasedCents + r.fundedComplimentaryCents} />} sub={`${(r.fundedPurchasedCents / 100).toFixed(0)} contributed · ${(r.fundedComplimentaryCents / 100).toFixed(0)} complimentary`} />
          <Stat label="Balance redeemed this month" value={<Money cents={f.redeemedCents} />} sub="Spent on bookings, net of returns" />
          <Stat label="Additional booking revenue" value={<Money cents={f.memberCardCents} />} sub="Members’ card payments beyond their balance" />
          <Stat label="Member savings given" value={<Money cents={r.memberSavingsCents} />} sub={`${r.memberSavingsN} booking item${r.memberSavingsN === 1 ? "" : "s"}`} />
        </div>
        <div className="grid gap-5 lg:grid-cols-3">
          <Card title="Active memberships by tier" padded={false}>
            <Table dense head={["Membership", "Members", "Monthly"]}>
              {r.tiers.map((t) => (
                <tr key={t.name}>
                  <td>{t.name}</td>
                  <td className="tabular-nums">{t.n}</td>
                  <td><Money cents={t.mrr} /></td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Membership changes this month">
            <dl className="space-y-2 text-[0.9rem]">
              {[
                ["New members", r.joined],
                ["Upgrades", r.upgrades],
                ["Other plan changes (downgrades)", r.planChanges],
                ["Memberships ended", r.ended],
              ].map(([k, v]) => (
                <div key={k as string} className="flex justify-between">
                  <dt className="text-ink-soft">{k}</dt>
                  <dd className="tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card title="Redemption by program" padded={false}>
            <Table dense head={["Program", "Items", "Balance used"]}>
              {r.redemptionByProgram.map((x) => (
                <tr key={x.name}>
                  <td>{x.name}</td>
                  <td className="tabular-nums">{x.items}</td>
                  <td><Money cents={x.cents} /></td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Circle families’ bookings by program" padded={false}>
            <Table dense head={["Program", "Children booked"]}>
              {r.usage.map((x) => (
                <tr key={x.name}>
                  <td>{x.name}</td>
                  <td className="tabular-nums">{x.children}</td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Circle spot utilization" padded={false}>
            <Table dense head={["Program", "Sessions", "Spots set aside", "Used by Circle"]}>
              {r.spots.map((x) => (
                <tr key={x.name}>
                  <td>{x.name}</td>
                  <td className="tabular-nums">{x.sessions}</td>
                  <td className="tabular-nums">{x.set}</td>
                  <td className="tabular-nums">
                    {x.used} {x.set ? `(${Math.round((x.used / x.set) * 100)}%)` : ""}
                  </td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      </div>
    );
  }

  async function Reconciliation() {
    const r = await reconciliation(db);
    const evidence = await invoiceEvidence(db, "INV-1020-NTK");
    const LABEL: Record<string, string> = { membership_payment: "Membership payments", paid_correction: "Paid-value corrections", booking_return: "Returned booking payments", play_pass_return: "Circle returned from cancellations", refund_credit: "Refunds taken as credit", compensation: "Compensation", promotional: "Promotional", legacy_unknown: "Earlier credit (source not established)" };
    const problems = r.integrity.overdrawn.length + r.integrity.overfull.length + r.integrity.entryAccountMismatches + r.integrity.expiryDateWithoutPolicy;
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Active Circle members" value={(r.subscriptions.active ?? 0) + (r.subscriptions.past_due ?? 0)} sub={`${r.subscriptions.pending ?? 0} pending · ${r.subscriptions.canceled ?? 0} canceled`} />
          <Stat label="Circle balances" value={<Money cents={r.totals.playPass} />} sub={`${r.familiesWithPass} famil${r.familiesWithPass === 1 ? "y" : "ies"} · never expires`} />
          <Stat label="Yalla Wallet balances" value={<Money cents={r.totals.wallet} />} sub={`${r.familiesWithWallet} famil${r.familiesWithWallet === 1 ? "y" : "ies"}`} />
          <Stat label="Ledger checks" value={problems ? `${problems} to review` : "All clear"} tone={problems ? "warning" : undefined} sub="Overdrawn or overfull grants, account mismatches, stray expiry dates" />
        </div>
        <Card title="Balances by account and source" padded={false}>
          <Table head={["Account", "Source", "Grants", "Issued", "Left", "Expires?"]}>
            {r.bySource.map((x) => (
              <tr key={`${x.account}${x.source}${x.promo}`}>
                <td>{x.account === "play_pass" ? "Circle" : "Yalla Wallet"}</td>
                <td>{LABEL[x.source] ?? x.source}</td>
                <td className="tabular-nums">{x.grants}</td>
                <td><Money cents={x.issued} /></td>
                <td><Money cents={x.left} /></td>
                <td>{x.promo ? "Promotional: 24 months without Wallet use" : "Never"}</td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Expirations">
          <p className="text-[0.85rem]">
            {r.expirations.entries} expiration entr{r.expirations.entries === 1 ? "y" : "ies"} (<Money cents={r.expirations.cents} />); {r.expirations.reversedEntries} restored by correcting entries (
            <Money cents={r.expirations.reversedCents} />). No Circle expiry rule exists; only classified promotional Wallet credit can expire.
          </p>
          {r.promo.length ? (
            <ul className="mt-3 list-disc pl-5 text-[0.82rem]">
              {r.promo.map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/circle/${p.familyId}`} className="text-blue">
                    <Money cents={p.left} /> promotional
                  </Link>{" "}
                  · deadline {p.expiresOn ? fmtDate(p.expiresOn) : "none"} · basis: {p.basis ?? "—"} ({p.approvedBy ?? "—"})
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[0.82rem] text-ink-soft">No promotional credit with a deadline.</p>
          )}
        </Card>
        <Card title="INV-1020-NTK (reported $45 Immersive Play invoice)">
          {evidence ? (
            <div className="text-[0.85rem]">
              <p>
                Balance payments: {evidence.pays.filter((p) => p.method === "wallet" || p.method === "play_pass").map((p) => `${p.method === "wallet" ? "Yalla Wallet" : "Circle"} $${(p.amountCents / 100).toFixed(2)}`).join(", ") || "none"}. Ledger debits:{" "}
                {evidence.debits.map((d) => `${d.account === "play_pass" ? "Circle" : "Yalla Wallet"} $${(-d.amountCents / 100).toFixed(2)}`).join(", ") || "none"}.
              </p>
              <p className="mt-1 text-ink-soft">{evidence.notes.length ? evidence.notes.map((n) => n.detail).join(" ") : "No correction was needed."}</p>
            </div>
          ) : (
            <p className="text-[0.85rem] text-ink-soft">Not in this database.</p>
          )}
        </Card>
        <Card title="Corrections made by the Circle membership / Wallet migration" padded={false}>
          {r.corrections.length ? (
            <Table head={["What", "Record", "Amount", "Detail"]}>
              {r.corrections.map((c) => (
                <tr key={c.id}>
                  <td>{c.kind.replace(/_/g, " ")}</td>
                  <td className="text-[0.78rem] text-ink-soft">{c.entityType}</td>
                  <td>{c.amountCents != null ? <Money cents={c.amountCents} /> : "—"}</td>
                  <td className="text-[0.8rem]">{c.detail}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="p-5 text-[0.85rem] text-ink-soft">No corrections were needed.</p>
          )}
        </Card>
        <p className="text-[0.78rem] text-ink-soft">
          Balance payments: {r.payments.map((p) => `${p.method === "wallet" ? "Yalla Wallet" : "Circle"} ${p.n} ($${(p.cents / 100).toFixed(2)})`).join(" · ") || "none"}. Older payments that drew on both accounts:{" "}
          {r.mixedLegacyPayments} (shown split on invoices by the ledger).
        </p>
      </div>
    );
  }

  async function Balances() {
    const rows = await outstandingBalances(db);
    return (
      <div className="space-y-5">
        <Notice tone="info" title="Purchased Circle balance never expires">
          Unused Circle balance carries over without any deadline, including after a membership ends, and is spent oldest first. There is no rollover limit or forfeiture rule.
        </Notice>
        <Card padded={false}>
          {rows.length ? (
            <Table head={["Family", "Balance", "Oldest funds"]}>
              {rows.map((r) => (
                <tr key={r.familyId}>
                  <td>
                    <Link href={`/admin/circle/${r.familyId}`} className="font-medium hover:text-blue">
                      {r.name}
                    </Link>
                  </td>
                  <td className={`tabular-nums ${r.n < 0 ? "text-[#8a2333]" : ""}`}>
                    <Money cents={r.n} />
                  </td>
                  <td>{fmtDate(String(r.oldest).slice(0, 10))}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <div className="p-5">
              <Empty title="No balances yet" />
            </div>
          )}
        </Card>
      </div>
    );
  }
}
