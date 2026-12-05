# Architecture

How the Yalla system works today. Everything below describes code that exists, unless a section is marked **Proposed**. Business-rule ownership is in [BUSINESS_RULES.md](BUSINESS_RULES.md). Known problems and planned work are in [ENGINEERING_ROADMAP.md](ENGINEERING_ROADMAP.md).

## Overview

One Next.js 16 App Router application serves three audiences from one Postgres database:

```
Public site    app/(site)/*          ─┐                         ┌─ lib/payments   (Stripe or test provider)
Family portal  app/(site)/portal/*   ─┼─ server actions ──────▶  ├─ lib/ops        (bookings, billing, capacity, waitlist, forms, tours …)
Staff admin    app/admin/*           ─┤  and route handlers      ├─ lib/circle     (Yalla Circle membership and Wallet)
Kiosk          app/kiosk/*           ─┘                          ├─ lib/billing    (cancellation engine, invoice PDF)
Webhooks, cron app/api/*  ─────────────────────────────────────▶ ├─ lib/spaces     (coworking room bookings)
                                                                 ├─ lib/finance    (owner-only finances)
                                                                 ├─ lib/notify     (email through Postmark)
                                                                 └─ lib/db         (Drizzle ORM ─▶ Postgres)
```

Pages are server components that call `lib/` directly. Mutations are server actions. There is no separate API service.

## Repository structure

| Path | Contents |
|---|---|
| `app/(site)/` | Public pages (programs, Circle, booking, FAQ, policies) and the family portal under `portal/` |
| `app/admin/` | Staff admin. `(auth)` holds sign-in and two-step pages, `(app)` the signed-in areas (bookings, billing, families, schedule, circle, finance, settings …) |
| `app/kiosk/` | Check-in kiosk screen |
| `app/api/` | Route handlers: `cron/*`, `webhooks/*`, `availability`, `cart`, `family/children` |
| `lib/` | All business logic. See the feature map in the root `CLAUDE.md` |
| `components/` | React components by area: `site`, `booking`, `portal`, `circle`, `spaces`, `admin`, `ui`, `brand`, `forms`, `handbook`, `feed`, `faq` |
| `content/` | Copy and static content (FAQ, handbook, policies, Circle copy, tuition) |
| `lib/db/schema.ts`, `lib/db/migrations/` | Drizzle schema and SQL migrations. `migrations/meta/` holds generated snapshots |
| `scripts/` | `migrate.mts`, `seed.mts`, `create-admin.mts`, `reset-mfa.mts`, `jobs.mts` |
| `tests/` | Vitest suites against a real Postgres test database. Helpers in `tests/helpers.ts` |

## Public site

Program pages, Yalla Circle, booking (`app/(site)/book`), tours, enquiries, FAQ and policies. Copy comes from `content/`. Program attendance labels come from `lib/programs/attendance.ts` and render through `components/site/AttendanceTag.tsx`. Public booking logic is in `lib/ops/public-booking.ts` and the checkout UI in `components/booking/Checkout.tsx`. Live availability is served by `app/api/availability/route.ts` using `lib/ops/capacity.ts`.

## Family portal

`app/(site)/portal/`: home and bookings, invoices, wallet, Circle membership, forms, handbook, resources, Spaces, account. Every portal mutation lives in `app/(site)/portal/actions.ts` (and a few page-level action files) and starts with `guardianOrFail()`, which resolves the signed-in guardian and confines the action to that family.

## Admin

`app/admin/(app)/`: each area has its own `actions.ts`. Admin mutations are wrapped in `adminAction(permission, fn)` from `lib/admin/action.ts`, which requires a staff session that has passed two-step verification and holds the permission. Read-side queries for admin screens live in `lib/admin/queries/`. Shared admin UI: `components/admin/ui.tsx` and `components/admin/forms.tsx`.

## Authentication and authorization

- **Staff** (`lib/auth/`): scrypt password hashes (`crypto.ts`), required TOTP two-step verification, hashed session tokens in `staff_sessions` with idle and absolute expiry (`staff.ts`). Permissions are defined in `lib/auth/permissions.ts` and checked with `can()` (`lib/auth/staff.ts`), `requireStaff()` and `requirePermission()` (`lib/auth/session.ts`).
- **Families** (`lib/family-auth.ts`): magic links plus an optional password, hashed sessions in `family_sessions`.
- Security headers and CSP are set in `next.config.ts`. See [SECURITY.md](SECURITY.md).

## Database

Postgres via Drizzle (`lib/db/index.ts`, `lib/db/schema.ts`, about 94 tables). Production uses Neon; dev and test use local Postgres. Migrations are SQL files in `lib/db/migrations/`, generated with `npm run db:generate` and applied by `scripts/migrate.mts`. `npm run build` runs migrations before `next build`, so every Vercel build migrates the database configured for that environment.

Core tables: `programs`, `sessions`, `bookings`, `booking_items`, `invoices`, `invoice_lines`, `payments`, `refunds`, `credits`, `discounts`, `booking_reconciliations`, `cancellation_offers`, `wallet_allocations`, `wallet_entries`, `wallet_reservations`, `play_pass_plans` and `play_pass_subscriptions` (Yalla Circle, still named Play Pass in the database), `waitlist_entries`, `waitlist_chains`, `audit_log`, `webhook_events`, `settings`.

## Booking lifecycle

1. **Hold:** `createHold` (`lib/ops/bookings.ts`) locks the sessions, checks capacity, prices every item with `priceFor`, applies discounts, creates the booking (`held`) and its invoice. Holds last `booking.holdMinutes`.
2. **Checkout:** `startCheckout` applies any Wallet or Circle balance the family chose, then creates a provider checkout for the rest (`pending_payment`). If nothing is owed it confirms immediately.
3. **Payment:** the provider calls `app/api/webhooks/stripe/route.ts` (or `webhooks/test` in test mode). `processEvent` (`lib/payments/webhooks.ts`) verifies the signature, claims the event id once in `webhook_events`, records the payment and calls `confirmBooking`.
4. **Confirmed:** confirmation emails go out through `lib/notify`. A payment that arrives after the hold expired re-checks capacity and sets `needs_attention` instead of overbooking.
5. **Expiry:** `expireHolds` (run by housekeeping) releases unpaid holds and closes their checkouts.
6. **Changes:** cancellations, moves and exceptions go through the reconciliation engine (below).

Booking statuses: `held`, `pending_payment`, `requested`, `confirmed`, `cancelled`, `expired`, `needs_attention`.

## Capacity

`lib/ops/capacity.ts`. `lockSessions` takes row locks on sessions in sorted id order inside the booking transaction, so two families can't both take the last place and transactions can't deadlock. `occupancyFor` and `availabilityFor` count confirmed items plus unexpired holds. Capacity pools and overrides are in `capacity_pools` and `capacity_overrides`.

## Pricing and discounts

- `priceFor` (`lib/ops/bookings.ts`) picks the price in order: Yalla Flex age group (`lib/booking/flex.ts`), session price, `program_prices`, program price.
- Add-ons (Early Bird, late stay): `lib/booking/addons.ts`.
- Sibling discount: percentage from the `billing.siblingDiscountPercent` setting, applied in `createHold`.
- Coupons: `lib/ops/coupons.ts`.
- Yalla Circle member saving: `lib/circle/savings.ts`.
- The checkout UI also computes displayed totals on the client (a known duplication, F-05 in the roadmap). The server's invoice is always what is charged.

## Payments

`lib/payments/provider.ts` defines a `PaymentProvider` interface with two implementations: `stripeProvider` (hosted Checkout, signed webhooks, refunds) and `testProvider` (a local fake checkout for dev and tests). `activeProvider()` chooses Stripe when `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` are set, otherwise the test provider. Card numbers never reach the application. A live key is refused unless `PAYMENTS_LIVE_ENABLED=true`. On Vercel, the test provider requires `ALLOW_TEST_PAYMENTS=true` (`lib/payments/test-mode.ts`). Invoices, payments and refunds are managed in `lib/ops/billing.ts`.

## Yalla Wallet and Circle

`lib/circle/wallet.ts` keeps a ledger of grants (`wallet_allocations`) and movements (`wallet_entries`), with reservations held during checkout (`wallet_reservations`). It separates paid credit (never expires) from complimentary credit (expires at month end for current terms). Membership plans, renewals and changes live in `lib/circle/membership.ts` and `lib/circle/changes.ts`. Policy details: [YALLA_CIRCLE.md](YALLA_CIRCLE.md).

## Cancellation and refund reconciliation

Every cancellation, no-show exception, move and Yalla-initiated cancellation goes through one engine:

- `lib/billing/reconcile-core.ts`: pure functions that re-price the booking before and after the change, including sibling, coupon and Circle discounts, and work out what the family is owed.
- `lib/ops/reconcile.ts`: `previewReconciliation` (shown in the portal and admin dialogs) and `applyReconciliation`, which runs in one transaction under a lock on the booking, is idempotent and writes a `booking_reconciliations` record.
- Money goes back through `returnPaid` (`lib/ops/credits.ts`), which returns Wallet payments to the Wallet and card payments as refunds or credit according to policy.
- Cases the engine can't settle automatically go to the admin review queue (`reconciliationReviews`).
- Yalla-initiated cancellations with a choice of refund or bonus credit: `lib/ops/yalla-cancellations.ts`.

## Memberships

Two kinds: Yalla Circle subscriptions (`play_pass_subscriptions`, `lib/circle/`) and program memberships such as Yalla Flex (`memberships`, `lib/ops/memberships.ts`, `lib/ops/flex.ts`). Club Yalla is billed outside this system (`content/tuition.ts`).

## Notifications

`lib/notify/index.ts` holds the email templates and the send function. `lib/notify/html.ts` renders the shared layout. Every message is written to the `messages` table, which is the communication history shown in Admin → Communications. With `NOTIFICATIONS_MODE=test` (the default, and forced in every test run) nothing is delivered. Live sending needs `NOTIFICATIONS_MODE=live`, `POSTMARK_SERVER_TOKEN` and `NOTIFICATIONS_FROM`. Delivery events arrive at `app/api/webhooks/postmark/route.ts`.

## Scheduled jobs

`vercel.json` schedules two crons, both protected by `CRON_SECRET`:

- `/api/cron/housekeeping` daily at 14:00 UTC: `runHousekeeping` (`lib/jobs.ts`) sends Flex and Camp first-day welcomes, asks Stripe about checkouts still pending, expires holds and offers, advances Flex waitlist chains, closes past waitlists, retries Wallet credit emails and applies membership changes.
- `/api/cron/reminders` daily at 02:00 UTC: `sendEveningReminders` (`lib/jobs.ts`) for tomorrow's sessions and tours, plus Flex first-day thank-yous.

`/api/cron/waitlist` and `/api/cron/flex-welcome` exist but are not scheduled in `vercel.json` (see F-13). `npm run jobs:run` runs housekeeping locally.

## Testing

Vitest (`vitest.config.ts`) runs `tests/**/*.test.ts` serially against a real Postgres database named in `TEST_DATABASE_URL`. `tests/setup.ts` refuses a database whose URL doesn't contain `test`, forces `NOTIFICATIONS_MODE=test` and removes any Stripe key so only the test provider runs. Helpers in `tests/helpers.ts` (`reset`, `program`, `session`, `family`, `owner`). There are no end-to-end, coverage or accessibility tests yet.

## Continuous integration and deployment

- **CI:** `.github/workflows/ci.yml` runs on every push and pull request: `npm ci`, `tsc --noEmit`, migrations against a temporary Postgres 16 service, then the full Vitest suite. It uses no repository secrets.
- **Deployment:** Vercel builds every pushed branch (preview) and the production branch (production) with `npm run build`, which migrates the environment's database first. Vercel posts a `Vercel` commit status to GitHub. Whether a failed CI run blocks a production deploy depends on GitHub and Vercel settings that live outside the repository. See the deployment section of [ENGINEERING_ROADMAP.md](ENGINEERING_ROADMAP.md).

## Proposed (not built)

These come from the engineering audit and are tracked in the roadmap. None exist yet: a server price quote shared by checkout and invoices, policy copy driven by settings, error and loading boundaries for the portal and public pages, end-to-end smoke tests, and breaking the two import cycles in `lib/`.
