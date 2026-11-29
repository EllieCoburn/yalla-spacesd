import Form from "next/form";
import Link from "next/link";
import { balanceCategory, balanceEligible } from "@/lib/booking/balance-eligibility";
import { invoiceEvidence, reconciliation } from "@/lib/playpass/reconcile";
import { asc } from "drizzle-orm";
import { ActionForm, Checkbox, MoneyField, TextField } from "@/components/admin/forms";
import { Card, Empty, FilterBar, FilterField, inputCls, Money, Notice, PageHeader, Stat, Table, Tabs } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/staff";
import { getDb } from "@/lib/db";
import { playPassPlans, programs } from "@/lib/db/schema";
import { getPolicy } from "@/lib/ops/settings";
import { paymentsStatus } from "@/lib/payments/provider";
import { financialReport, memberList, outstandingBalances, overview } from "@/lib/playpass/admin";
import { fmtDate, todayLA, localDateOf } from "@/lib/time";
import { eligibilityAction, newPlanAction } from "./actions";

export const metadata = { title: "Play Passes" };

const STATUS: Record<string, string> = { active: "Active", past_due: "Payment failed", pending: "Setting up", canceled: "Ended" };

export default async function PlayPassesAdmin({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; month?: string }> }) {
  const staff = await requirePermission("playpass.view");
  const sp = await searchParams;
  const tab = sp.tab ?? "overview";
  const db = getDb();
  const manage = can(staff, "playpass.manage");
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : todayLA().slice(0, 7);
  const pay = paymentsStatus();

  return (
    <>
      <PageHeader
        title="Play Passes"
        subtitle="Monthly family memberships. Each paid renewal adds purchased Play Pass value (never expires), separate from every family’s Yalla Wallet. Both can pay for Camp Yalla and Yalla Happenings."
      />
      {pay.provider === "test" ? (
        <div className="mb-5">
          <Notice tone="info" title="Test mode">
            Signups use the built-in test checkout and no money moves. Live charging starts only when Stripe keys are added and approved (see docs/PLAY_PASS.md).
          </Notice>
        </div>
      ) : null}
      <Tabs
        current={tab}
        tabs={[
          { key: "overview", label: "Overview", href: `/admin/play-passes?tab=overview` },
          { key: "members", label: "Members", href: `/admin/play-passes?tab=members` },
          { key: "offerings", label: "Passes & pricing", href: `/admin/play-passes?tab=offerings` },
          { key: "eligibility", label: "Eligible programs", href: `/admin/play-passes?tab=eligibility` },
          { key: "balances", label: "Balances", href: `/admin/play-passes?tab=balances` },
          { key: "reconciliation", label: "Reconciliation", href: `/admin/play-passes?tab=reconciliation` },
        ]}
      />
      {tab === "overview" ? (
        <Overview month={month} />
      ) : tab === "members" ? (
        <Members q={sp.q} />
      ) : tab === "offerings" ? (
        <Offerings manage={manage} />
      ) : tab === "eligibility" ? (
        <Eligibility />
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
          <Stat label="Active members" value={o.active} sub={o.tiers.map(([n, c]) => `${n} ${c}`).join(" · ") || "None yet"} href="/admin/play-passes?tab=members" />
          <Stat label="Monthly recurring" value={<Money cents={o.mrrCents} />} sub={`${o.endingN} set to end · ${o.pendingChangesN} changing next month`} />
          <Stat label="Payment failures" value={o.failedN} tone={o.failedN || o.pastDue ? "warning" : undefined} sub={`${o.pastDue} pass${o.pastDue === 1 ? "" : "es"} past due now`} />
          <Stat label="Wallet balances owed" value={<Money cents={o.liabilityCents} />} sub="Prepaid value families can still spend" href="/admin/play-passes?tab=balances" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Payments this month" value={o.paymentsN} sub={<Money cents={o.paymentsCents} />} />
          <Stat label="Redeemed this month" value={<Money cents={o.redeemedCents} />} sub="Spent on experiences, net of returns" />
          <Stat label="Next renewals" value={<Money cents={o.upcomingRenewalCents} />} sub="Due on the 1st (passes still renewing)" />
          <Stat label="Ended this month" value={o.cancelledN} sub={`${o.changesThisMonthN} plan change${o.changesThisMonthN === 1 ? "" : "s"} requested`} />
        </div>

        <Card
          title={`Financial summary · ${fmtDate(`${month}-01`, "MMMM yyyy")}`}
          actions={
            <Form action="/admin/play-passes" className="flex items-center gap-2">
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
              ["1. Membership cash collected", r.membershipCashCents, `Play Pass payments received, less ${r.membershipRefundsCents ? "refunds" : "any refunds"}`],
              ["2. Wallet value allocated", r.allocatedCents, "Balances added to wallets (monthly allocations and adjustments)"],
              ["3. Wallet value redeemed", r.redeemedCents, "Spent on experiences, net of cancellations returned to wallets"],
              ["4. Unredeemed balances", r.unredeemedCents, `All wallet balances at the end of ${fmtDate(r.periodEnd, "MMMM d")}`],
              ["5. Direct booking revenue", r.directBookingCents, "Card payments for bookings with no Play Pass funds"],
              ["6. Members’ additional card payments", r.memberCardCents, "Card top-ups on bookings partly paid from a Play Pass"],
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
        <FilterBar action="/admin/play-passes">
          <input type="hidden" name="tab" value="members" />
          <FilterField label="Search">
            <input name="q" defaultValue={q ?? ""} placeholder="Family, guardian or email" className={inputCls} />
          </FilterField>
        </FilterBar>
        <Card padded={false}>
          {rows.length ? (
            <Table head={["Family", "Pass", "Status", "Balance", "Next renewal"]}>
              {rows.map((r) => (
                <tr key={r.f.id}>
                  <td>
                    <Link href={`/admin/play-passes/${r.f.id}`} className="font-medium text-ink hover:text-blue">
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
              <Empty title={q ? "No matching members" : "No Play Pass members yet"}>Families join from the Play Passes page on the website.</Empty>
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
                <Money cents={p.allocationCents} /> to spend · at least {p.minExperiences} experiences
              </p>
              {manage ? (
                <div className="mt-5 border-t border-ink/8 pt-4">
                  <ActionForm action={newPlanAction} submit={{ label: "Save for new members" }} confirm={{ title: `Change ${p.name} for new members?`, body: "Existing members aren’t affected.", confirmLabel: "Save" }}>
                    <input type="hidden" name="tier" value={p.tier} />
                    <TextField name="name" label="Name" defaultValue={p.name} />
                    <MoneyField name="price" label="Monthly price" defaultValue={p.priceCents} required />
                    <MoneyField name="allocation" label="Monthly spending balance" defaultValue={p.allocationCents} required />
                    <TextField name="minExperiences" label="Experiences covered (at least)" type="number" defaultValue={p.minExperiences} />
                  </ActionForm>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
        {retired.length ? (
          <Card title="Earlier versions (still serving their members)" padded={false}>
            <Table dense head={["Pass", "Price", "Balance", "Retired"]}>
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

  async function Eligibility() {
    const rows = await db.select().from(programs).orderBy(asc(programs.name));
    const CATEGORY: Record<string, string> = { camp_yalla: "Camp Yalla", yalla_happenings: "Yalla Happenings", yalla_flex: "Yalla Flex", club_yalla: "Club Yalla", other: "Other" };
    return (
      <Card title="Where Play Pass and Yalla Wallet can be used" padded={false}>
        <p className="px-5 pt-4 text-[0.85rem] text-ink-soft">
          One standard rule for both balances, decided by each program’s type (not its name): Camp Yalla and Yalla Happenings (including Immersive Play, Weekend Play and After Hours) are
          eligible; Yalla Flex and Club Yalla are not. It’s enforced on the server for every item, including mixed carts.
        </p>
        <Table head={["Program", "Category", "Play Pass", "Yalla Wallet"]}>
          {rows
            .filter((p) => p.status !== "archived")
            .map((p) => {
              const ok = balanceEligible(p.kind);
              return (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    <span className="block text-[0.75rem] text-ink-soft">{p.status === "published" ? "Published" : p.status}</span>
                  </td>
                  <td>{CATEGORY[balanceCategory(p.kind)]}</td>
                  <td>{ok ? "Eligible" : "Not eligible"}</td>
                  <td>{ok ? "Eligible" : "Not eligible"}</td>
                </tr>
              );
            })}
        </Table>
      </Card>
    );
  }

  async function Reconciliation() {
    const r = await reconciliation(db);
    const evidence = await invoiceEvidence(db, "INV-1020-NTK");
    const LABEL: Record<string, string> = { membership_payment: "Membership payments", paid_correction: "Paid-value corrections", booking_return: "Returned booking payments", play_pass_return: "Play Pass returned from cancellations", refund_credit: "Refunds taken as credit", compensation: "Compensation", promotional: "Promotional", legacy_unknown: "Earlier credit (source not established)" };
    const problems = r.integrity.overdrawn.length + r.integrity.overfull.length + r.integrity.entryAccountMismatches + r.integrity.expiryDateWithoutPolicy;
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Active Play Pass members" value={(r.subscriptions.active ?? 0) + (r.subscriptions.past_due ?? 0)} sub={`${r.subscriptions.pending ?? 0} pending · ${r.subscriptions.canceled ?? 0} canceled`} />
          <Stat label="Play Pass balances" value={<Money cents={r.totals.playPass} />} sub={`${r.familiesWithPass} famil${r.familiesWithPass === 1 ? "y" : "ies"} · never expires`} />
          <Stat label="Yalla Wallet balances" value={<Money cents={r.totals.wallet} />} sub={`${r.familiesWithWallet} famil${r.familiesWithWallet === 1 ? "y" : "ies"}`} />
          <Stat label="Ledger checks" value={problems ? `${problems} to review` : "All clear"} tone={problems ? "warning" : undefined} sub="Overdrawn or overfull grants, account mismatches, stray expiry dates" />
        </div>
        <Card title="Balances by account and source" padded={false}>
          <Table head={["Account", "Source", "Grants", "Issued", "Left", "Expires?"]}>
            {r.bySource.map((x) => (
              <tr key={`${x.account}${x.source}${x.promo}`}>
                <td>{x.account === "play_pass" ? "Play Pass" : "Yalla Wallet"}</td>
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
            <Money cents={r.expirations.reversedCents} />). No Play Pass expiry rule exists; only classified promotional Wallet credit can expire.
          </p>
          {r.promo.length ? (
            <ul className="mt-3 list-disc pl-5 text-[0.82rem]">
              {r.promo.map((p) => (
                <li key={p.id}>
                  <Link href={`/admin/play-passes/${p.familyId}`} className="text-blue">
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
                Balance payments: {evidence.pays.filter((p) => p.method === "wallet" || p.method === "play_pass").map((p) => `${p.method === "wallet" ? "Yalla Wallet" : "Play Pass"} $${(p.amountCents / 100).toFixed(2)}`).join(", ") || "none"}. Ledger debits:{" "}
                {evidence.debits.map((d) => `${d.account === "play_pass" ? "Play Pass" : "Yalla Wallet"} $${(-d.amountCents / 100).toFixed(2)}`).join(", ") || "none"}.
              </p>
              <p className="mt-1 text-ink-soft">{evidence.notes.length ? evidence.notes.map((n) => n.detail).join(" ") : "No correction was needed."}</p>
            </div>
          ) : (
            <p className="text-[0.85rem] text-ink-soft">Not in this database.</p>
          )}
        </Card>
        <Card title="Corrections made by the Play Pass / Wallet migration" padded={false}>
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
          Balance payments: {r.payments.map((p) => `${p.method === "wallet" ? "Yalla Wallet" : "Play Pass"} ${p.n} ($${(p.cents / 100).toFixed(2)})`).join(" · ") || "none"}. Older payments that drew on both accounts:{" "}
          {r.mixedLegacyPayments} (shown split on invoices by the ledger).
        </p>
      </div>
    );
  }

  async function Balances() {
    const rows = await outstandingBalances(db);
    return (
      <div className="space-y-5">
        <Notice tone="info" title="Purchased Play Pass value never expires">
          Unused Play Pass balance carries over without any deadline, including after a membership ends, and is spent oldest first. There is no rollover limit or forfeiture rule.
        </Notice>
        <Card padded={false}>
          {rows.length ? (
            <Table head={["Family", "Balance", "Oldest funds"]}>
              {rows.map((r) => (
                <tr key={r.familyId}>
                  <td>
                    <Link href={`/admin/play-passes/${r.familyId}`} className="font-medium hover:text-blue">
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
