@AGENTS.md

# Yalla

Booking, billing and operations for Yalla, a coworking space with onsite childcare and drop-off programs. A public site, a family portal and a staff admin share one Next.js app and one Postgres database.

**Stack:** Next.js 16 (App Router, server components, server actions), React, strict TypeScript, Tailwind v4 (`app/globals.css`), Drizzle ORM with Postgres (Neon in production, local Postgres in dev and test), Stripe through `lib/payments/provider.ts`, Postmark through `lib/notify`, Vitest, Vercel.

## Where things live
| Area | Start here |
|---|---|
| Public site, portal, admin | `app/(site)/`, `app/(site)/portal/`, `app/admin/` (route handlers in `app/api/`) |
| Pricing and holds | `lib/ops/bookings.ts` (`priceFor`, `createHold`, `startCheckout`) |
| Capacity | `lib/ops/capacity.ts` (`lockSessions`, `availabilityFor`) |
| Cancellations and refunds | `lib/ops/reconcile.ts` with the pure engine `lib/billing/reconcile-core.ts`, money back via `lib/ops/credits.ts` `returnPaid` |
| Invoices and payments | `lib/ops/billing.ts`, webhooks in `lib/payments/webhooks.ts` (`processEvent`) |
| Yalla Circle and Wallet | `lib/circle/` (`wallet.ts`, `savings.ts`, `changes.ts`, `membership.ts`) |
| Settings (policy values) | `lib/ops/settings.ts` (`POLICIES`, `getPolicy`) |
| Emails | `lib/notify/index.ts` (templates), `lib/notify/html.ts` (layout) |
| Auth | Staff `lib/auth/` (`requireStaff`, `requirePermission`, permissions in `permissions.ts`), families `lib/family-auth.ts` |
| Mutations | Admin: `adminAction` in `lib/admin/action.ts`. Portal: `guardianOrFail` in `app/(site)/portal/actions.ts` |
| Schema and migrations | `lib/db/schema.ts`, SQL in `lib/db/migrations/` |
| Copy and content | `content/` (FAQ, handbook, policies, Circle copy) |

More: `docs/ARCHITECTURE.md` (system), `docs/BUSINESS_RULES.md` (who owns each rule), `docs/ENGINEERING_ROADMAP.md` (open findings), `docs/ADMIN.md`, `docs/SECURITY.md`, `docs/YALLA_CIRCLE.md`.

## Commands
- Typecheck: `npx tsc --noEmit` (`npm run lint` runs the same thing).
- One test file: `npx vitest run tests/<name>.test.ts`. Full suite: `npx vitest run` (about 3 minutes, serial, so run it in the background).
- Tests need `TEST_DATABASE_URL` pointing at a database whose name contains `test`. `tests/setup.ts` refuses anything else. Migrate it first: `DATABASE_URL=$TEST_DATABASE_URL npx tsx scripts/migrate.mts`.
- `npm run build` **runs migrations first** (`scripts/migrate.mts`) against whatever `DATABASE_URL` is set. Never run it with a production URL.
- New migration: edit `lib/db/schema.ts`, then `npm run db:generate`. Never edit or delete an applied migration or anything in `lib/db/migrations/meta/`.
- CI (`.github/workflows/ci.yml`) runs typecheck and the full suite on every push.

## Engineering rules
- **Money:** prices come from `priceFor` on the server. Never accept an amount from a form or the client. Cancellation and refund amounts come only from the reconcile engine. Store cents as integers. Money writes happen inside one transaction with the relevant rows locked.
- **Policy values** come from `getPolicy` or the named constant that owns them. Don't add new literals for prices, percentages, hours or deadlines. If you change a rule, update `docs/BUSINESS_RULES.md` in the same commit.
- **Auth:** every admin mutation goes through `adminAction(permission, …)`. Every portal action checks the guardian with `guardianOrFail` and stays inside that family. Use `can()` and permissions, not role names.
- **Time:** use the Los Angeles helpers in `lib/time.ts`, never raw `new Date()` date maths for local days.
- **Safety:** never touch production data, live payments or real email from a dev task. Tests use the `test` payment provider and `NOTIFICATIONS_MODE=test`.
- **Scope:** make the smallest change that solves the task. No drive-by refactors, renames or dependency upgrades. Reuse existing helpers and components before writing new ones. Delete dead code only when it's verified unused.
- **Tests:** add or update a test for any behavior change, especially money, capacity, auth and cancellation paths. Run the affected test files and `tsc` before you commit, and the full suite for anything touching money or shared logic.
- **UI:** reuse the admin kit (`components/admin/ui.tsx`, `components/admin/forms.tsx`) and the theme colors in `app/globals.css`. Don't add new hex colors. Every new screen needs loading, empty and error states and keyboard access.
- **Done means verified:** report what you ran and what it showed. Don't claim something works without checking it.
- **Context:** search with Grep or Glob before reading big files (`lib/db/schema.ts`, `components/booking/Checkout.tsx`, `lib/ops/bookings.ts`) and read only the ranges you need. Migration snapshots, design references and bundled skills are excluded from search by `.ignore`.

## Program attendance: coworking + onsite childcare vs. drop-off
This applies to every page, email, FAQ, example, calculator, booking screen, banner and SEO description.

**Yalla Flex: Coworking + Onsite Childcare**
- A parent or designated caregiver stays onsite and uses the coworking space for the **entire** duration of their child's care, for **both half-day and full-day** reservations. Yalla Circle membership does not change this.
- Never market Flex as drop-off childcare or suggest parents can leave during Flex (errands, appointments, exercise elsewhere, working from another location, a day away). A half day is still Flex and still onsite: the program decides attendance, not the length.
- Good language: "Enjoy a productive workday with your little one nearby." "Settle into our coworking space while your child enjoys their day just down the hall." "Flexible coworking with onsite childcare." "Choose the workdays that suit your schedule each week."
- Club Yalla is also coworking with onsite childcare (it isn't part of Yalla Circle).

**Drop-Off Sessions**
- Immersive Play Sessions (parents may optionally stay and add coworking), Weekend Play Sessions, After Hours Evenings (Parents' Night Out) and Camp Yalla, per the Family Handbook ("Do I stay onsite?").
- Generally under four hours. **Camp Yalla is an exception to the four-hour rule**: it runs full days and is still a Drop-Off Session. Don't extend that exception to anything else (a Flex full day is never drop-off).
- Parents may leave and spend the time however they like: appointments and errands, exercise, date nights, friends, working offsite, personal time, rest.
- An authorized adult stays reachable by phone (existing handbook rule).
- Pop-up Yalla Happenings have no fixed type: each listing says whether parents stay. Don't label or market them either way.

**Yalla Circle**
- A flexible membership covering both kinds of program. It changes scheduling and how families spend monthly credit, never a program's attendance rule. Framing: "Work here. Head out. Or a little of both."
- Cancelling takes 14 days' notice (from December 4, 2026, `CANCEL_NOTICE_DAYS` in `lib/circle/changes.ts`). Members under earlier terms (`PRE_NOTICE_TERMS`) keep no-notice cancellation. Never say "no notice period" or "renewal stops right away" for current members.
- Complimentary Yalla credit lasts through the last day of the month it's added, then expires (`circle_bonus_month_end` in `lib/circle/wallet.ts`). Credit from membership payments never expires. Earlier terms (`PRE_BONUS_EXPIRY_TERMS`) keep non-expiring complimentary credit. Say "monthly Yalla credit" and never call the fee a "contribution".

**Labels and code**
- Use exactly two labels wherever families compare or book: **Coworking + Onsite Childcare** and **Drop-Off Session**.
- The single source is `lib/programs/attendance.ts` (`attendanceOf(slug)`, `ATTENDANCE_LABEL`), shown with `components/site/AttendanceTag.tsx`. Add new programs there.
- In example weeks (`content/circle.ts`) only drop-off sessions may be described as time away. Flex days are always workdays.

**Tone:** communicate the distinction positively and naturally: onsite coworking and drop-off independence are two complementary benefits. Avoid piling on disclaimers or restrictive language. Don't infer exceptions or create new eligibility or attendance policies. Preserve existing program rules and backend behavior.

## Copy standards
- American English (center, program, color, inquiry, enroll).
- Clear, warm, complete sentences. No fragments written for effect, no semicolons in marketing copy, no vague filler. Clarity over cleverness.
- Answer purchasing questions (pricing, siblings, cancellations, booking, commitments, unused credit) on the page itself rather than sending prospects elsewhere.

## Design references
Before any visual, layout or UI work, study the most relevant files in `docs/design-references/` (start with the shortlist in its README). Use them to raise the quality bar on hierarchy, spacing, type scale and color discipline. The library is excluded from search, so open files by path. Never copy another brand's look, palette or layout. Yalla keeps its own fonts (Lora, DM Sans) and colors (`app/globals.css`), and the program and copy rules above always win.
