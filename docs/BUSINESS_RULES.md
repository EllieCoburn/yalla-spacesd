# Business rules: sources of truth

Where each business rule lives in code, who else uses or repeats it, and where to change it. Built from Section 5 of the December 2026 engineering audit and checked against the code at the time of writing.

**This document records the current state, including inconsistencies. It does not change any rule.** Inconsistencies are listed so they can be fixed deliberately, one at a time, through the [roadmap](ENGINEERING_ROADMAP.md).

**Keep it current:** when you change a rule, update its row in the same commit.

**Terms:**
- **Configurable** means staff can change it in Admin → Settings (stored in the `settings` table, defined in `POLICIES` in `lib/ops/settings.ts`, read with `getPolicy`). "Code" means a constant that needs a code change.
- **Duplicates** are other places that restate the value or recompute the rule. A duplicate does not update when the source changes.

## Program attendance labels
- **Source:** `lib/programs/attendance.ts` (`attendanceOf(slug)`, `ATTENDANCE_LABEL`), shown with `components/site/AttendanceTag.tsx`.
- **Consumers:** program pages, the Circle page and calculator (`components/circle/CircleCalculator.tsx`, `components/circle/WeekPlanner.tsx`), booking screens.
- **Duplicates:** none found. This is the model for the other rules.
- **Configurable:** code. **Tests:** `tests/attendance.test.ts`.
- **Change it:** add or edit the program in `lib/programs/attendance.ts`. The copy rules are in the root `CLAUDE.md`.

## Session pricing
- **Source:** `priceFor` in `lib/ops/bookings.ts`. Order: Yalla Flex age group (`FLEX_GROUPS` in `lib/booking/flex.ts`), then the session price, then `program_prices`, then the program price.
- **Consumers:** `createHold`, the reconcile engine (re-pricing), staff booking.
- **Duplicates:** Flex rates also in `content/tuition.ts` and `content/pricing-public.ts` (unused). Camp price and add-on amounts in `components/site/ProgramBookingPage.tsx`. Happenings prices in `content/happenings.ts`.
- **Inconsistency (F-06):** a Flex half day always uses the code constant `halfCents`. A full day uses the session price if one is set. An admin price edit changes full days only.
- **Configurable:** partly (session and program prices in admin, Flex half days in code). **Tests:** `tests/booking.test.ts`, `tests/flex.test.ts`, `tests/flex-age-groups.test.ts`, `tests/half-day-display.test.ts`.
- **Change it:** `priceFor` and `FLEX_GROUPS`, then check the duplicates above. Owner decision pending on where Flex rates should live.

## Add-ons (Early Bird, late stay)
- **Source:** `ADDONS` in `lib/booking/addons.ts`.
- **Duplicates:** the Early Bird price and age appear as literals in `components/site/ProgramDates.tsx`, `components/booking/BookingExplorer.tsx` and content files.
- **Configurable:** code. **Tests:** `tests/booking-extras.test.ts`, `tests/extend-care.test.ts`.
- **Change it:** `ADDONS`, then search the components for the old amount.

## Sibling discount
- **Source:** setting `billing.siblingDiscountPercent`, applied in `createHold` (`lib/ops/bookings.ts`).
- **Duplicates:** recomputed on the client in `components/booking/Checkout.tsx`, `components/booking/BookingExplorer.tsx` and `components/site/ProgramDates.tsx`. The last two ignore `sibling.withPass`, so they can show a saving the server won't give (F-05). The reconcile engine reads the percent back from the invoice line text (`lib/billing/reconcile-core.ts`).
- **Configurable:** yes. **Tests:** `tests/sibling-discount.test.ts`, `tests/sibling-coupon.test.ts`, `tests/reconcile-core.test.ts`.
- **Change it:** the setting. Code changes go in `createHold` and must keep the reconcile engine's parsing working.

## Coupons
- **Source:** `lib/ops/coupons.ts` (`findCoupon`, `couponLine`), stored in `discounts`.
- **Duplicates:** client recompute in `Checkout.tsx`. The thank-you email in `lib/notify/index.ts` says "10% off" whatever the coupon's real value.
- **Configurable:** yes (coupons are created in admin). **Tests:** `tests/coupons.test.ts`, `tests/sibling-coupon.test.ts`.
- **Change it:** `lib/ops/coupons.ts`. Check the email text.

## Yalla Circle member saving
- **Source:** `applyCircleSavings` and `percentOf` in `lib/circle/savings.ts`, settings `circle.memberDiscountPercent` and `circle.memberDiscountStacks`.
- **Duplicates:** client recompute in `Checkout.tsx` (ignores stacking and per-unit rounding). A copy of `percentOf` in `lib/circle/calculator.ts`. "5%" written into `app/(site)/circle/join/page.tsx`, `content/circle.ts` and `lib/notify/index.ts`.
- **Configurable:** yes (copy doesn't follow). **Tests:** `tests/circle.test.ts`, `tests/circle-calculator.test.ts`.
- **Change it:** the settings, then the copy listed above.

## Yalla Circle plans and tiers
- **Source:** the `play_pass_plans` table. `PLAN_DEFAULTS` in `content/circle.ts` is used only when no database is configured.
- **Duplicates:** prices restated in `content/circle-faq.ts` and `app/(site)/circle/page.tsx`.
- **Configurable:** yes (admin). **Tests:** `tests/circle.test.ts`, `tests/playpass.test.ts`, `tests/playpass-changes.test.ts`.
- **Change it:** the plan in admin, then the copy.

## Yalla Circle cancellation notice and credit terms
- **Source:** `CANCEL_NOTICE_DAYS` and `PRE_NOTICE_TERMS` in `lib/circle/changes.ts`. Complimentary credit expiry `circle_bonus_month_end` in `lib/circle/wallet.ts`, with the grandfathered terms `PRE_BONUS_EXPIRY_TERMS` in `lib/circle/membership.ts`.
- **Duplicates:** "14 days" written into `app/(site)/circle/join/page.tsx`, `app/(site)/portal/join/page.tsx` and `lib/notify/index.ts`. The terms registries live in two files. `NOTICE_BILLING_ENABLED = false` in `changes.ts` is a switched-off branch.
- **Configurable:** code. **Tests:** `tests/circle.test.ts`, `tests/playpass-changes.test.ts`, `tests/membership-emails.test.ts`.
- **Change it:** the constants, then the copy. Rules for wording are in the root `CLAUDE.md`.

## Yalla Wallet and Circle balance
- **Source:** `lib/circle/wallet.ts` (grants, reservations, expiry, `cashRedeemable`, `CASH_REDEMPTION_LIMIT_CENTS`), eligibility in `lib/booking/balance-eligibility.ts`.
- **Inconsistencies:** cash redemption counts complimentary credit and ignores amounts held by open checkouts (F-09). The eligibility message in `balance-eligibility.ts` says Circle balance covers only Camp and Happenings, while the code lets it cover every booking. The admin Circle family page compares against a literal `1500` instead of the constant.
- **Configurable:** code (`circle.lowBalanceCents` is a setting). **Tests:** `tests/wallet-credits.test.ts`, `tests/wallet-first.test.ts`, `tests/play-pass-wallet-split.test.ts`, `tests/wallet-credit-email.test.ts`.
- **Change it:** `wallet.ts`. Owner decision pending on cash redemption.

## Cancellation eligibility (the cutoff)
- **Source:** `cancellationWindow` in `lib/ops/public-booking.ts` with setting `booking.creditCutoffHours`.
- **Duplicates:** re-checked in `lib/ops/yalla-cancellations.ts` (consistent). Spaces has its own 24-hour cutoff in `lib/spaces/config.ts`. "24 hours" is written into `content/policies.ts`, `content/faq.ts`, `content/circle-faq.ts` and `content/handbook.ts`.
- **Configurable:** yes (copy doesn't follow). **Tests:** `tests/public-booking.test.ts`, `tests/reconcile-db.test.ts`.
- **Change it:** the setting, then the four content files and Spaces.

## Refund and credit amounts on cancellation
- **Source:** the reconcile engine: `lib/billing/reconcile-core.ts` (pure re-pricing) and `lib/ops/reconcile.ts` (`previewReconciliation`, `applyReconciliation`). Money goes back through `returnPaid` in `lib/ops/credits.ts`.
- **Duplicates:** none that compute amounts. `itemValue` in `credits.ts` and `itemNetCents` in `wallet.ts` are unused leftovers. Suspected retry over-return in `returnPaid` (F-02).
- **Configurable:** the inputs are (cutoff, bonus). **Tests:** `tests/reconcile-core.test.ts` (including a randomized property test), `tests/reconcile-db.test.ts`, `tests/request-approval-and-moves.test.ts`.
- **Change it:** only inside the engine. Never compute a refund anywhere else.

## Yalla-initiated cancellation bonus
- **Source:** setting `booking.yallaCancelBonusPercent`, used by `lib/ops/yalla-cancellations.ts`.
- **Duplicates:** "5%" in the staff dropdown in `yalla-cancellations.ts` and in `content/policies.ts`, `content/faq.ts` and `content/handbook.ts`.
- **Configurable:** yes (copy and dropdown don't follow). **Tests:** `tests/reconcile-db.test.ts`.
- **Change it:** the setting, then the dropdown and copy.

## Capacity
- **Source:** `lib/ops/capacity.ts` (`lockSessions`, `occupancyFor`, `availabilityFor`, auto-full rules `AUTO_FULL`).
- **Duplicates:** `lib/circle/admin.ts` recounts Circle places without the hold-expiry check, so expired holds look used in that admin view.
- **Configurable:** session capacity and pools in admin. **Tests:** `tests/booking.test.ts`, `tests/auto-full.test.ts`, `tests/day-presence.test.ts`.
- **Change it:** `capacity.ts`.

## Ages and cohorts
- **Source:** `lib/booking/ages.ts` (`ageFits`, `sessionAges`).
- **Duplicates:** inline age checks in `lib/ops/public-booking.ts` (one uses a single date for all sessions). Age groups are declared separately for Flex (`FLEX_GROUPS`) and Camp (`CAMP_GROUPS` in `content/camp-what-to-bring.ts`).
- **Configurable:** cohorts in admin, groups in code. **Tests:** `tests/age-on-day.test.ts`, `tests/flex-age-groups.test.ts`.
- **Change it:** `ages.ts`, then the inline checks.

## Late pickup fees
- **Source:** settings `attendance.lateGraceMinutes`, `attendance.latePeriodMinutes`, `attendance.lateFeeCents`, applied by `lateFeeFor` in `lib/ops/late-fees.ts`. Fees are charged only after staff approval.
- **Duplicates:** amounts written into `content/handbook.ts` and the FAQ and policies. The kiosk admin page says late pickups "are charged as usual".
- **Configurable:** yes (copy doesn't follow). **Tests:** `tests/late-fees.test.ts`.
- **Change it:** the settings, then the copy.

## Operating hours and closures
- **Source:** setting `operations.hours` (`getOperatingHours`, default `DEFAULT_HOURS` 8:00 to 4:30 weekdays in `lib/ops/settings.ts`). It isn't enforced anywhere.
- **Duplicates:** Spaces hours in `lib/spaces/config.ts`, `FLEX_HOURS` in `lib/booking/flex.ts`, the FAQ. Four definitions disagree. Closures are queried in three different ways.
- **Configurable:** partly. **Tests:** `tests/spaces.test.ts`, `tests/flex.test.ts`.
- **Change it:** owner decision pending on which hours are correct.

## Holds and deadlines
- **Source:** settings `booking.holdMinutes` and `booking.failedPaymentHoldHours`. Flex waitlist offer length `FLEX_OFFER_MINUTES` in `lib/ops/waitlist-chain.ts`.
- **Duplicates:** "15 minutes" and "12 hours" written into emails in `lib/notify/index.ts`.
- **Configurable:** the holds yes, the waitlist offer in code. **Tests:** `tests/flex-hold.test.ts`, `tests/flex-waitlist.test.ts`, `tests/waitlist-emails.test.ts`.
- **Change it:** the setting or constant, then the email text.

## Tax
- **Source:** setting `billing.taxPercent`, applied in `createInvoice` (`lib/ops/billing.ts`) to the sum of all non-tax lines, which includes discount lines.
- **Open question:** whether tax should be computed after discounts, as the code does now, or on the gross price. Owner decision pending. **Tests:** none found specific to tax.

## Club Yalla
- **Source:** `content/tuition.ts`. Billed outside this system (`CLUB_YALLA_BILLED_HERE = false`, read in `lib/ops/billing.ts` and `lib/ops/memberships.ts`).
- **Duplicates:** Club hours written into a SQL filter in `lib/ops/bookings.ts`.
- **Change it:** keep as is. Move the hours to one constant when touching it.

## Permissions
- **Source:** `lib/auth/permissions.ts`, checked with `can()` (`lib/auth/staff.ts`) and `adminAction`.
- **Inconsistencies:** some owner-only checks compare role names (`app/admin/(app)/billing/actions.ts`, `app/admin/(app)/families/actions.ts`). `lib/ops/day-feed.ts` uses `permissions.includes`. `createFamilyAction` skips the two-step check (F-11).
- **Tests:** `tests/security.test.ts`, `tests/finance-access.test.ts`, `tests/what-to-bring-access.test.ts`, `tests/flex-club-access.test.ts`.

## Invoices
- **Source:** `createInvoice` and `invoiceTotals` in `lib/ops/billing.ts`.
- **Other writers:** `lib/circle/savings.ts`, `lib/ops/extend-care.ts` and `lib/ops/reconcile.ts` insert invoice lines directly. Each tags its lines, which is acceptable.
- **Tests:** `tests/family-pay-invoice.test.ts`, `tests/payment-request.test.ts`, `tests/staff-payment-link.test.ts`.

## Settings that have no effect (F-08)
`booking.refundOnCancel`, `membership.makeupDays`, `billing.depositsEnabled`, `waitlist.autoOfferDefault` and `security.requireMfaForOwners` appear in Admin → Settings but nothing outside `lib/ops/settings.ts` reads them. `membership.proration` only changes a description. Two-step verification is required for every staff member regardless of `security.requireMfaForOwners`. Owner decision pending: remove them from the page or wire them up.

## Rules that need edits in many files today
Changing any of these means editing unrelated files by hand: the cancellation cutoff, the Yalla-cancel bonus, the Circle saving, the Circle notice, the sibling percent, Flex prices, Early Bird and late fees. Invoice lines and reconciliation records store the amounts used at the time, so centralizing these later won't rewrite history.
