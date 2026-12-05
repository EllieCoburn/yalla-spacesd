# Engineering roadmap

The working list of known engineering issues, from the December 2026 engineering audit (findings F-01 to F-20) and later work. A fresh session should be able to pick up any item from here.

**How to use this file**
- Work one item at a time, in priority order unless an item says it is blocked. Write a failing test first for money and auth fixes.
- When you start an item, set it to **In progress**. When it is done, set **Resolved and verified** and say how it was verified (test names, commands, commit).
- Keep **Verified** (seen in the code or reproduced) separate from **Suspected** (likely, not yet proven). A suspected item must be proven before it is fixed.
- Don't fix several items in one change. Don't change business rules without the owner's decision where one is marked.

**Statuses:** Open · Needs verification · Awaiting owner decision · In progress · Resolved and verified · Deferred (with the reason).

**Priorities:** P0 immediate financial, privacy or integrity risk (none found) · P1 significant · P2 meaningful improvement · P3 minor.

## Summary

| ID | Pri | Evidence | Issue | Status | Next action |
|---|---|---|---|---|---|
| F-14 | P1 | Verified | No CI, coverage, lint or end-to-end tests | In progress | Owner turns on deploy gating (below), then coverage baseline |
| F-20 | P2 | Verified | Agent search noise and missing navigation docs | Resolved and verified | Optional: CI check that doc paths exist |
| F-01 | P1 | Verified | A booking or invoice can have two payable checkouts | Open | Recommended next task |
| F-02 | P1 | Suspected | Retrying a Yalla-cancel offer after partial failure can over-return | Needs verification | Write the failing test |
| F-03 | P2 | Verified | Refunds and Wallet returns run outside a transaction | Open | Concurrency test, then transaction |
| F-04 | P2 | Verified | `applyCredit` has no transaction or lock | Open | Concurrency test, then transaction |
| F-11 | P2 | Verified | `createFamilyAction` skips the two-step check | Open | Auth test across all admin actions |
| F-10 | P2 | Verified | Webhook confirms a booking even if underpaid | Open | Test with a smaller amount |
| F-09 | P2 | Verified | Cash redemption counts complimentary Circle credit | Awaiting owner decision | Owner confirms the rule |
| F-12 | P1 | Verified | No error boundaries, loading states only in admin | Open | Add error and loading pages |
| F-05 | P1 | Verified | Checkout UI recomputes money separately from the server | Open | After F-14 end-to-end smoke tests |
| F-06 | P1 | Verified | Flex half-day prices can't be changed from admin | Awaiting owner decision | Owner decides where Flex rates live |
| F-07 | P1 | Verified | Policy numbers hardcoded in copy, emails and UI | Open | One rule at a time, cancellation first |
| F-08 | P2 | Verified | Five settings appear editable but do nothing | Awaiting owner decision | Owner: remove or wire up each |
| F-13 | P2 | Suspected | The Flex waitlist timer isn't scheduled | Needs verification | Owner checks for an outside scheduler |
| F-15 | P2 | Verified | Two import cycles, `lib/ops` grab bag | Deferred | Waits for F-14 protection |
| F-16 | P2 | Verified | Checkout component is 1,663 lines | Deferred | Waits for F-05 and smoke tests |
| F-17 | P2 | Verified | Incomplete design tokens, three button systems | Deferred | Waits for screenshot tests |
| F-18 | P2 | Mixed | Performance risks | Needs verification | Measure first |
| F-19 | P3 | Verified | Small amount of dead code and residue | Open | After F-14 |
| N-01 | P3 | Verified | Agreement text in six SQL migrations floods search output | Open | Optional search guidance only |
| N-02 | P2 | Suspected | Vercel preview builds run migrations against the preview database | Needs verification | Owner checks preview `DATABASE_URL` |

## Deployment protection (F-14, owner action needed)

**What exists (verified):** `.github/workflows/ci.yml` runs on every push and pull request. Its GitHub check is named **Typecheck and tests** (shown as "CI / Typecheck and tests" on pull requests). On December 5, 2026 a deliberately failing test was pushed to a temporary branch: CI failed at the test step as expected, and Vercel started a preview deployment of that same commit before CI had finished. The failing test was then removed. The branch `claude/ci-failure-check-1796441717` still exists, now identical to working code, and can be deleted in GitHub (Code → Branches).

**What does not exist yet:** nothing stops a commit that fails CI from deploying. Vercel builds every push independently of GitHub Actions (observed above), and `npm run build` runs database migrations before the app build. As of December 5, 2026 the production branch has no branch protection and the repository has no rulesets.

**Owner steps (GitHub and Vercel dashboards):**
1. **Confirm the production branch.** Vercel → Project → Settings → Environments → Production → Branch Tracking. The GitHub default branch is `claude/youthful-davinci-2vog19`, which is probably it.
2. **Require CI before merging to production.** GitHub → repository Settings → Branches → Add branch ruleset (or classic branch protection rule) for the production branch. Turn on "Require status checks to pass", add **Typecheck and tests**, and turn on "Require a pull request before merging". This makes failing code unable to reach the production branch through a merge.
3. **Make Vercel wait for CI.** Vercel → Project → Settings → Deployment Checks (where your plan offers it) → add the GitHub check **Typecheck and tests** for Production. Vercel then builds but won't promote a production deployment until the check passes. Without this step, a direct push to the production branch still deploys.
4. **Check preview databases (N-02).** Vercel → Project → Settings → Environment Variables. Make sure the Preview `DATABASE_URL` is not the production database, because every preview build runs migrations.

**How to verify after setup:** push a branch with a failing test, open a pull request into the production branch, and confirm the merge button is blocked and no production deployment is promoted. Then delete the branch.

## Findings in detail

### F-14 · P1 · Verified · No CI, coverage, lint or end-to-end tests
- **Status:** In progress. CI added in Phase 2A (typecheck, migrations on a temporary Postgres, full Vitest suite). Coverage, lint and end-to-end tests are not started.
- **Evidence:** there was no `.github/` directory before Phase 2A.
- **Next action:** owner completes the deployment protection steps above. Then add `@vitest/coverage-v8` in report-only mode (needs a dev dependency, so confirm first).
- **Dependencies:** none. **Tests:** the CI run itself.
- **Done when:** a failing check provably blocks production (owner steps 2 and 3 verified), and a coverage number is recorded here.

### F-20 · P2 · Verified · Agent search noise and missing navigation docs
- **Status:** Resolved and verified in Phase 2A.
- **What changed:** root `.ignore` excludes Drizzle snapshot JSON, the design reference library, handoff screenshots, bundled Claude skills and logs from ripgrep-based search (Git still tracks them). Rewritten `CLAUDE.md` with a feature map, commands and engineering rules. New `docs/ARCHITECTURE.md`, `docs/BUSINESS_RULES.md` and this file.
- **Verified:** searching `booking_items` went from 1,998 matches in 121 files (184 KB of output) to 30 matches in 20 files (4.8 KB). `drizzle-kit check` still passes. `lib/db/migrations/meta/_journal.json`, the SQL migrations and `docs/design-references/README.md` stay searchable.
- **Optional follow-up:** a small CI script that fails if a path named in `CLAUDE.md` or `docs/BUSINESS_RULES.md` no longer exists.

### F-01 · P1 · Verified · A booking or invoice can have two payable checkouts
- **Where:** `startCheckout` (`lib/ops/bookings.ts`) and `invoiceCheckout` (`lib/ops/billing.ts`). Only a pending payment with the same idempotency key is reused. If the key changes (hold extended, Wallet choice changed, UTC date rolled over), a new provider session is created and the old one stays live. `closePendingCheckouts` exists but is only called on cancel, void, hold expiry and waitlist removal.
- **Risk:** a family pays twice (for example, their own checkout page and a staff payment link).
- **Next action:** write a failing test: start a checkout, extend the hold, start a second, assert the first is closed and a late webhook for it is flagged. Then close other live card checkouts for the invoice inside the same lock before inserting a new one, and flag a second successful payment on an already-paid invoice in `processEvent`.
- **Dependencies:** none (CI recommended, now in place). **Tests:** new test plus `tests/booking.test.ts`, `tests/family-pay-invoice.test.ts`, `tests/staff-payment-link.test.ts`.
- **Done when:** the new test passes, the full suite passes, and only one checkout per invoice can be live.

### F-02 · P1 · Suspected · Retrying a Yalla-cancel offer after a partial failure can over-return
- **Where:** `resolveOffer` in `lib/ops/yalla-cancellations.ts` resets the offer to pending on error. `returnPaid` in `lib/ops/credits.ts` starts from the full amount again on retry. A reused failed refund row keeps its old amount (`lib/ops/billing.ts`).
- **Evidence needed:** a test that makes the provider fail on the second payment, retries, and measures the total returned.
- **Next action:** write that test. If it fails, make `returnPaid` subtract what was already returned under the same key prefix.
- **Done when:** a partial failure plus retry returns exactly the offer amount.

### F-03 · P2 · Verified · Refunds and Wallet returns outside a transaction
- **Where:** `refundPayment` in `lib/ops/billing.ts` is called with the plain database handle, so `lockFamily` releases immediately and the over-refund check is check-then-insert.
- **Next action:** a concurrency test with two `refundPayment` calls in `Promise.all`, then a locked database phase in a transaction followed by the external Stripe call after commit.
- **Done when:** concurrent refunds can't exceed what was paid.

### F-04 · P2 · Verified · `applyCredit` has no transaction or lock
- **Where:** `applyCredit` in `lib/ops/billing.ts`: balance check, payment insert and credit insert are separate statements.
- **Next action:** concurrency test, then wrap in a transaction that locks the family and re-checks.
- **Done when:** concurrent applications can't overdraw account credit.

### F-11 · P2 · Verified · `createFamilyAction` skips the two-step check
- **Where:** `app/admin/(app)/families/actions.ts` uses `getStaff()` and `can()` but not the two-step readiness check every other admin action uses.
- **Next action:** a test that enumerates admin action files and fails if any action accepts a session without two-step verification. Then route the action through `adminAction`.
- **Done when:** that test passes for every admin action.

### F-10 · P2 · Verified · Webhook confirms a booking even if underpaid
- **Where:** `processEvent` in `lib/payments/webhooks.ts` records a mismatch in the audit log, then confirms.
- **Next action:** test with a smaller amount, then confirm as `needs_attention` instead.

### F-09 · P2 · Verified · Cash redemption counts complimentary Circle credit
- **Where:** `cashRedeemable` and `redeemForCash` in `lib/circle/wallet.ts`.
- **Owner decision needed:** may complimentary Circle credit be paid out as cash? (Also confirm the California covered-balance interpretation.)
- **Next action after the decision:** exclude grants without a paid origin and subtract amounts held by open checkouts, with a test using mixed grants.

### F-12 · P1 · Verified · No error boundaries, loading states only in admin
- **Where:** no `error.tsx` or `global-error.tsx` anywhere. One `loading.tsx` in `app/admin/(app)`.
- **Next action:** add `app/global-error.tsx`, `app/error.tsx`, `app/(site)/portal/error.tsx` and `app/admin/(app)/error.tsx` in Yalla's style, plus loading pages for the portal and `/book`.
- **Done when:** a thrown error renders a Yalla page with a way home, checked in the browser.

### F-05 · P1 · Verified · Checkout UI recomputes money separately from the server
- **Where:** `components/booking/Checkout.tsx` (sibling, coupon and Circle saving), `components/booking/BookingExplorer.tsx` and `components/site/ProgramDates.tsx` (sibling, ignoring `withPass`).
- **Next action:** step 1, a shared pure helper used by client and server. Step 2, a server quote shown at checkout.
- **Dependencies:** end-to-end smoke tests (F-14). **Done when:** a test shows the displayed total equals the invoice total across sibling, coupon, Circle and stacking combinations.

### F-06 · P1 · Verified · Flex half-day prices can't be changed from admin
- **Where:** `priceFor` in `lib/ops/bookings.ts` always uses `FLEX_GROUPS[…].halfCents` for half days. See [BUSINESS_RULES.md](BUSINESS_RULES.md#session-pricing).
- **Owner decision needed:** where Flex rates live, and whether half days follow admin edits.

### F-07 · P1 · Verified · Policy numbers hardcoded in copy, emails and UI
- **Where:** listed rule by rule in [BUSINESS_RULES.md](BUSINESS_RULES.md).
- **Next action:** expose current policy values as formatted strings and make content and emails use them, one rule per change, starting with the cancellation cutoff and the Yalla-cancel bonus.
- **Done when:** changing a setting in a test changes the rendered policy page, FAQ, handbook and email text for that rule.

### F-08 · P2 · Verified · Five settings appear editable but do nothing
- **Where:** see [BUSINESS_RULES.md](BUSINESS_RULES.md#settings-that-have-no-effect-f-08).
- **Owner decision needed:** remove each from the Settings page (keeping stored values) or implement it.

### F-13 · P2 · Suspected · The Flex waitlist timer isn't scheduled
- **Where:** `app/api/cron/waitlist/route.ts` says to call it every minute. `vercel.json` schedules only housekeeping and reminders, once a day each. Housekeeping advances waitlist chains as a safety net.
- **Evidence needed:** whether an outside scheduler calls the route (Vercel cron logs or the owner).

### F-15 · P2 · Verified · Import cycles and the `lib/ops` grab bag
- **Status:** Deferred until CI and smoke tests protect the change.
- **Where:** cycle (a) `wallet`, `notify`, `attendance`, `billing`, `camp-welcome`, `checkin`, `late-fees`, `memberships`. Cycle (b) `circle/changes`, `circle/membership`, `payments/webhooks`. About 139 dynamic imports work around them.

### F-16 · P2 · Verified · Checkout component is 1,663 lines
- **Status:** Deferred until F-05 removes the money maths and smoke tests exist.

### F-17 · P2 · Verified · Incomplete design tokens, three button systems
- **Status:** Deferred until screenshot comparison is available. The fix is meant to change nothing visually.

### F-18 · P2 · Mixed · Performance risks
- **Verified signs:** the admin bookings list loads up to 2,000 rows and pages in memory (`lib/admin/queries/bookings.ts`). The family directory caps at 60. The reminder cron makes one query per item. `getPolicy` runs one uncached query per key.
- **Evidence needed:** route bundle sizes from `next build`, Speed Insights, query timings. Don't optimize before measuring.

### F-19 · P3 · Verified · Dead code and residue
- **Where:** `components/portal/PortalDashboard.tsx` (no importer), then `lib/booking/preview.ts` and `lib/booking/types.ts`. About 14 unused exports, the unused `@neon/env` dependency and about 12 unused brand assets. The tracked `dev.log` was removed from Git in Phase 2A.
- **Next action:** remove in one change after confirming with search, then run `tsc` and the full suite.

### N-01 · P3 · Verified · Agreement text in SQL migrations floods search output
- **Where:** `lib/db/migrations/0030` to `0035` (Flex admission agreement migrations) each contain a single line of about 90 KB. A search for a common word like `sessions` returns about 740 KB, mostly from these lines.
- **Next action:** none required. Search with a column limit (`rg -M 300`) or a narrower path. The migrations must not be edited.

### N-02 · P2 · Suspected · Preview builds migrate the preview database
- **Where:** `npm run build` runs `scripts/migrate.mts` before `next build`, and Vercel builds every pushed branch.
- **Evidence needed:** the owner confirms which database the Preview environment's `DATABASE_URL` points at. If it is production, an unmerged branch with a new migration would change the production schema.

### Smaller verified items (P3, Open)
- Circle capacity recount in `lib/circle/admin.ts` ignores hold expiry.
- Inline age checks in `lib/ops/public-booking.ts` instead of `ageFits`.
- Owner-only checks by role name in `app/admin/(app)/billing/actions.ts` and `app/admin/(app)/families/actions.ts`; `permissions.includes` in `lib/ops/day-feed.ts`.
- The portal Circle page shows the UTC date of a cancellation request.
- Spaces has its own 24-hour cancellation cutoff (`lib/spaces/config.ts`).
- Stale comment in `lib/ops/billing.ts` mentions a file that doesn't exist.
- Wrong eligibility message in `lib/booking/balance-eligibility.ts`.
- Kiosk admin page says late pickups "are charged as usual".
- Four conflicting definitions of operating hours.
- `FINANCE_OWNER_EMAIL`, `EMAIL_ASSET_BASE_URL`, `DATABASE_POOL_SIZE`, `TEST_PAYMENTS_WEBHOOK_SECRET` and `NEXT_PUBLIC_HIDE_DRAFT_MARKERS` are missing from `.env.example`.
- "Pricing coming soon" and "Photo coming soon" placeholders on Spaces.
- Clickable table rows without keyboard support in the finance screens.
- `refund.updated` and `dispute.updated` webhook writes aren't in a transaction.
- The rate limiter allows requests without a key and its count-then-insert can race (`lib/rate-limit.ts`).

## Owner decisions needed
1. Where Flex prices live, and whether half days follow admin edits (F-06).
2. Whether complimentary Circle credit is cash-redeemable (F-09).
3. Remove or implement each dead setting (F-08).
4. Whether the waitlist timer must run every minute (F-13).
5. Whether tax applies before or after discounts.
6. Whether the switched-off 30-day downgrade notice (`NOTICE_BILLING_ENABLED`) is retired.
7. Spaces cancellation and refund policy.
8. The correct hours of operation.
9. The kiosk late-pickup wording.
10. Whether to keep `docs/design-references` and `.claude/skills` in the repository.
11. Deployment protection settings (above).
