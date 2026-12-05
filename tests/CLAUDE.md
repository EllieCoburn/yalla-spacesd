# Tests

- Every suite runs against the Postgres database in `TEST_DATABASE_URL` (its name must contain `test`). `tests/setup.ts` enforces this, forces `NOTIFICATIONS_MODE=test` and removes any Stripe key, so tests only ever use the `test` payment provider and never send email.
- Run one file: `npx vitest run tests/<name>.test.ts`. Run the full suite in the background: `npx vitest run` (serial, about 3 minutes).
- After pulling a new migration, migrate the test database: `DATABASE_URL=$TEST_DATABASE_URL npx tsx scripts/migrate.mts`.
- Helpers in `tests/helpers.ts`: `reset()` truncates every table (call it in `beforeEach`), `program()`, `session()`, `family()` build data, `owner` is an actor with every permission, `db()` returns the database.
- A paid booking: `createHold(db(), owner, { familyId, items: [{ sessionId, childId }], source: "admin" })`, then `startCheckout`, then `processEvent(db(), "test", { type: "payment.succeeded", … })` with the payment's `checkoutRef` and amount. `tests/booking.test.ts` shows the pattern. Public-source holds also need paperwork acknowledged.
- Money, capacity, auth and cancellation changes need a test that would have failed before the change. Prefer asserting exact cents.
- Never weaken, skip or delete a test to make a change pass.
