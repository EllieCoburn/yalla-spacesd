# Yalla Circle

A flexible, household-based monthly membership. Each paid month adds the family's contribution **plus Yalla's complimentary Circle credit** to one family wallet (in US dollars), shared by every child on the account and spent on anything the family books on the website (every program's sessions and space reservations). Members get 5% off everything beyond their balance (on top of other discounts by default) and priority booking. Yalla Circle replaces Play Passes. **Status: built and tested in test mode. Live charging is not switched on.**

| Membership | Monthly contribution | Credit to spend | Complimentary | Spending power | Over a year |
| --- | --- | --- | --- | --- | --- |
| Circle 250 | $250 | $270 | $20 | 8% | $240 |
| Circle 500 | $500 | $550 | $50 | 10% | $600 |
| Circle 900 (Best value) | $900 | $1,000 | $100 | 11.1% | $1,200 |

Prices and credit live in the database (Admin → Yalla Circle → Memberships & pricing, versioned: a change applies to new members only). The landing page, calculator, join page, checkout, portal and emails all read them from there.

## Where things are

| Area | Path |
| --- | --- |
| Landing page (hero, how it works, member priority, week planner, memberships, family wallet, calculator, what it's for, five key questions) | `/circle` · `app/(site)/circle/page.tsx`, `components/circle/*` |
| Help centre | `/circle/questions` (search and topics) |
| Offering comparison | `/experience#find-your-fit` · `components/site/OfferingCompare.tsx` |
| Join and welcome | `/circle/join?plan=circle-500`, `/circle/welcome` |
| Family Portal | `/portal/circle` (My Circle) |
| Admin | `/admin/circle` (Overview, Members, Memberships & pricing, Priority booking, Reports, Balances, Reconciliation) |
| Policies (decisions) | Admin → Settings → Policies → Yalla Circle |
| Copy and example months | `content/circle.ts`; FAQ `content/circle-faq.ts` |
| Logic | `lib/circle/*` (membership billing, wallet ledger, savings, priority, release, catalog, calculator, reports) |
| Old URLs | `/play-passes…`, `/portal/play-pass…`, `/admin/play-passes…` redirect permanently (`next.config.ts`) |

Internal names kept on purpose: database tables (`play_pass_*`), the ledger account key `play_pass`, permission keys (`playpass.view`/`playpass.manage`), email template keys (`playpass_*`) and the HMAC link scope `playpass`. They're never shown to families or staff; renaming them would rewrite financial records and break saved permissions, template edits and links already emailed.

## How the money works

- **Funding** (`lib/circle/membership.ts`): only from a verified paid provider invoice, once per invoice. A Circle payment funds two grants: the contribution (`membership_payment`, paid value) and the complimentary credit (`membership_bonus`, `paidOrigin = false`). First month prorated by the days left (charge and credit alike). Legacy Play Pass plans keep their single grant.
- **Spending order**: Yalla Wallet credit first (as before), then Circle balance: complimentary credit first, then contribution, oldest first.
- **What it pays for** (`lib/booking/balance-eligibility.ts` `circleEligible`): every booking made on the website — any program's sessions and space reservations (paid in part at checkout; the balance part is spent when the card payment confirms). Club Yalla tuition is a separate membership, billed outside bookings. Yalla Wallet credit keeps its category rule (Camp + Happenings), except Circle value returned to the Wallet, which follows Circle's rule.
- **Member saving** (`lib/circle/savings.ts`): at checkout, after balances are held, each item gets a "Circle member savings (5%)" discount line on the part balances don't cover. Never on what balances pay. On top of sibling, family-rate and code discounts by default (Settings can switch that off). Recomputed on a retried checkout while nothing is paid. Example: $320 of Flex, $270 balance, $2.50 saving, $47.50 by card.
- **Refunds/disputes** of a membership payment reverse the same share of both grants, once.

## Priority booking

- **Weekly release** (per program, Admin → Priority booking): each Monday–Sunday week opens online at the release (default Friday 6pm Pacific) to active members, then to everyone after the Circle-only window (default 24h). Before it, no online booking for that week. Staff and waitlist offers are never limited.
- **Circle spots** (`sessions.circle_spots`): carved out of real capacity, capped at it. Members' bookings (`bookings.circle_member`) fill them first; non-members see only the rest until the unused-spot release (default 48h before). No overbooking or double counting: total capacity is unchanged.
- **Release email**: "Your week at Yalla is ready to plan", once per week to active members, sent by the evening run (6pm Pacific) after the release; logged in `circle_releases`.

## Communications (test mode captures, never sends)

Welcome & enrollment confirmation (with the automatic renewal terms), monthly wallet top-up, Friday release, low balance (once a month, Settings threshold), payment failed, membership change (upgrade, downgrade, pause, cancellation, each with its own summary), plus the existing booking confirmation, waitlist offer and team notices. Edit in Admin → Communications → Templates.

## Decisions needed before public launch

1. Decided: Friday 6pm Pacific release, 24 hours of Circle-only booking, unused Circle spots open 48 hours before a session (Settings → Yalla Circle, still editable). The landing page and FAQ say this, so turn the weekly release on for the programs it should apply to (Admin → Yalla Circle → Priority booking) and set aside Circle spots before launch.
2. Which programs release weekly, and how many Circle spots per cohort/day (Admin → Priority booking). Nothing releases weekly until you turn it on.
3. Complimentary credit: today it never expires and stays after cancellation (nothing was introduced). If you want expiry or forfeiture, get California advice first (gift-certificate / prepaid-value rules) and disclose it before purchase.
4. Billing terms wording (`content/circle.ts` `billingTerms`; `TERMS_VERSION` bumped to `2026-12-04-yalla-circle`). Have it reviewed for California's Automatic Renewal Law (clear terms before purchase, affirmative consent, acknowledgment email, online cancellation — all present).
5. Sibling discount for members (Settings → `playpass.siblingDiscountWithWallet`, off). The member saving stacks with other discounts (on; Settings).
6. Mid-month proration, cancellation notice, pause rules and upgrade/downgrade timing keep the existing approved Play Pass rules (prorated first month; cancel online, renewal stops at once; downgrade at next renewal; pause up to 60 days with 30 days' notice).
7. 8 FAQ answers are drafts awaiting the above (Admin → FAQs).
8. Existing Play Pass members (if any in production) stay on their plans and terms — nobody is moved or rebilled. They can switch to a Circle membership themselves under My Circle.
9. Promotions without changing standard pricing: use Billing → Discounts (codes) or Wallet promotional credit; the member saving doesn't stack with codes by default.

## Deployment

1. Deploy: migrations 0097 (Circle plans, eligibility), 0098 (priority booking), 0099 (archive old Play Pass FAQ edits) run on build.
2. Stay in test mode; walk through join → My Circle → a Flex booking paid with the balance → a booking beyond the balance (member saving) → cancellation.
3. Stripe test mode: same webhook events as before (`invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated|deleted`, `charge.refunded`). Products/prices for Circle tiers are created on first signup.
4. Make the decisions above, then go live with explicit approval (live keys, `PAYMENTS_LIVE_ENABLED=true`, `NOTIFICATIONS_MODE=live`).

## Tests

`tests/circle.test.ts` (funding split, tiers, refunds, the $320 checkout example, full coverage, ineligible programs, session overrides, non-members, siblings, no stacking, retries), `tests/circle-priority.test.ts` (release timing and settings, gate before/during/after, per-viewer calendar, Circle spots, unused-spot release, capacity cap, release email once), `tests/circle-calculator.test.ts` (advertised figures, examples with real prices, no savings from unused balance, recommendations), plus the earlier Play Pass suites (`tests/playpass*.test.ts`, `tests/play-pass-wallet-split.test.ts`), which still cover billing, changes, ledger and reconciliation.
