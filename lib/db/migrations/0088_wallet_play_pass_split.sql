CREATE TABLE "ledger_corrections" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"family_id" text,
	"amount_cents" integer,
	"detail" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_expiry_reminders" (
	"id" text PRIMARY KEY NOT NULL,
	"family_id" text NOT NULL,
	"expires_on" date NOT NULL,
	"threshold_days" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"message_id" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "program_id" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "account" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "paid_origin" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "expiry_policy" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "origin_payment_id" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "origin_allocation_id" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "origin_booking_id" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "origin_booking_item_id" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "origin_invoice_id" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "origin_refund_id" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "restricted_program_ids" text[];--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "promo_basis" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "promo_approved_by" text;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ADD COLUMN "promo_disclosed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wallet_entries" ADD COLUMN "account" text;--> statement-breakpoint
ALTER TABLE "wallet_entries" ADD COLUMN "booking_item_id" text;--> statement-breakpoint
ALTER TABLE "wallet_expiry_reminders" ADD CONSTRAINT "wallet_expiry_reminders_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_expiry_reminders_once_idx" ON "wallet_expiry_reminders" USING btree ("family_id","expires_on","threshold_days");--> statement-breakpoint
CREATE INDEX "wallet_allocations_account_idx" ON "wallet_allocations" USING btree ("family_id","account");--> statement-breakpoint
CREATE INDEX "wallet_entries_payment_idx" ON "wallet_entries" USING btree ("payment_id");--> statement-breakpoint
-- ── Data: separate Play Pass from Yalla Wallet, using ledger evidence only. ──
-- Play Pass: value added from a membership payment (initial/renewal grants, which are only ever created
-- from a verified paid provider invoice, or any grant tied to a subscription).
UPDATE "wallet_allocations" SET "account" = 'play_pass', "source" = 'membership_payment'
WHERE "kind" IN ('initial', 'renewal') OR ("subscription_id" IS NOT NULL AND "kind" <> 'credit');
--> statement-breakpoint
-- Everything else is Yalla Wallet. Sources are taken from the system-generated source reference, never from
-- free-text notes; anything that can't be established is "legacy_unknown" and is preserved without expiry.
UPDATE "wallet_allocations" SET "account" = 'wallet', "source" = CASE
  WHEN "source_ref" LIKE 'refund:%' THEN 'refund_credit'
  WHEN "source_ref" LIKE 'yalla-cancel-bonus:%' THEN 'compensation'
  ELSE 'legacy_unknown' END,
  "origin_refund_id" = CASE WHEN "source_ref" LIKE 'refund:%' THEN substring("source_ref" from 8) ELSE NULL END
WHERE "account" IS NULL;
--> statement-breakpoint
UPDATE "wallet_allocations" a SET "reason" = e."note", "created_by" = e."created_by"
FROM "wallet_entries" e WHERE e."allocation_id" = a."id" AND e."idempotency_key" = 'alloc:' || a."id" AND a."reason" IS NULL;
--> statement-breakpoint
-- Record grants moved out of the old shared pool (staff adjustments were counted as Play Pass funds).
INSERT INTO "ledger_corrections" ("id", "kind", "entity_type", "entity_id", "family_id", "amount_cents", "detail", "created_by")
SELECT gen_random_uuid()::text, 'reclassified', 'wallet_allocation', "id", "family_id", "amount_cents",
  'Grant of kind "' || "kind" || '" (source ref ' || coalesce("source_ref", 'none') || ') reclassified to the Yalla Wallet as ' || "source" || '; it was previously counted in the shared Play Pass pool.', 'migration 0088'
FROM "wallet_allocations" WHERE "account" = 'wallet' AND "kind" <> 'credit';
--> statement-breakpoint
-- No existing grant is a qualifying promotional credit, so none may expire: remove every stored expiry date.
INSERT INTO "ledger_corrections" ("id", "kind", "entity_type", "entity_id", "family_id", "amount_cents", "detail", "created_by")
SELECT gen_random_uuid()::text, 'expiry_removed', 'wallet_allocation', "id", "family_id", "amount_cents",
  'Removed expiry date ' || "expires_on"::text || ' (' || "account" || ', ' || "source" || '): paid or unresolved value does not expire.', 'migration 0088'
FROM "wallet_allocations" WHERE "expires_on" IS NOT NULL;
--> statement-breakpoint
UPDATE "wallet_allocations" SET "expires_on" = NULL, "expiry_policy" = 'none', "paid_origin" = true;
--> statement-breakpoint
ALTER TABLE "wallet_allocations" ALTER COLUMN "account" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "wallet_allocations" ALTER COLUMN "source" SET NOT NULL;--> statement-breakpoint
UPDATE "wallet_entries" e SET "account" = a."account" FROM "wallet_allocations" a WHERE a."id" = e."allocation_id";
--> statement-breakpoint
-- Any value that was already expired is restored with an additive, linked correcting entry (nothing is edited).
INSERT INTO "wallet_entries" ("id", "family_id", "allocation_id", "account", "kind", "amount_cents", "note", "created_by", "idempotency_key")
SELECT gen_random_uuid()::text, e."family_id", e."allocation_id", e."account", 'expiration_reversal', -e."amount_cents",
  'Restored: this value should not have expired (migration 0088)', 'migration 0088', 'expiration-reversal:' || e."id"
FROM "wallet_entries" e WHERE e."kind" = 'expiration'
ON CONFLICT ("idempotency_key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "ledger_corrections" ("id", "kind", "entity_type", "entity_id", "family_id", "amount_cents", "detail", "created_by")
SELECT gen_random_uuid()::text, 'expiration_reversed', 'wallet_entry', e."id", e."family_id", -e."amount_cents",
  'Expired value restored to grant ' || e."allocation_id" || ' with a correcting entry.', 'migration 0088'
FROM "wallet_entries" e WHERE e."kind" = 'expiration';
--> statement-breakpoint
-- Balance payments are labelled by what the ledger shows they drew from. A legacy "wallet" payment whose
-- debits all came from Play Pass grants is relabelled "play_pass"; mixed ones keep "wallet" and are shown
-- split by the ledger. Amounts never change.
INSERT INTO "ledger_corrections" ("id", "kind", "entity_type", "entity_id", "family_id", "amount_cents", "detail", "created_by")
SELECT gen_random_uuid()::text, 'payment_relabeled', 'payment', p."id", p."family_id", p."amount_cents", 'Payment drawn entirely from Play Pass grants relabelled from "wallet" to "play_pass".', 'migration 0088'
FROM "payments" p WHERE p."method" = 'wallet'
  AND EXISTS (SELECT 1 FROM "wallet_entries" e WHERE e."payment_id" = p."id" AND e."kind" = 'booking_debit')
  AND NOT EXISTS (SELECT 1 FROM "wallet_entries" e WHERE e."payment_id" = p."id" AND e."kind" = 'booking_debit' AND e."account" <> 'play_pass');
--> statement-breakpoint
UPDATE "payments" p SET "method" = 'play_pass', "provider" = 'play_pass'
WHERE p."method" = 'wallet'
  AND EXISTS (SELECT 1 FROM "wallet_entries" e WHERE e."payment_id" = p."id" AND e."kind" = 'booking_debit')
  AND NOT EXISTS (SELECT 1 FROM "wallet_entries" e WHERE e."payment_id" = p."id" AND e."kind" = 'booking_debit' AND e."account" <> 'play_pass');
--> statement-breakpoint
-- Invoices whose balance payment came from the Yalla Wallet were printed "Paid from Play Pass". The amounts and
-- postings were right; only the label was wrong, and labels now come from the ledger. Record the correction
-- (e.g. INV-1020-NTK) without moving any money.
INSERT INTO "ledger_corrections" ("id", "kind", "entity_type", "entity_id", "family_id", "amount_cents", "detail", "created_by")
SELECT gen_random_uuid()::text, 'invoice_label_corrected', 'invoice', i."id", i."family_id", p."amount_cents",
  i."number" || ': payment label corrected from "Paid from Play Pass" to "Paid from Yalla Wallet". The ledger shows the debit came from Yalla Wallet grants; no balance or amount changed.', 'migration 0088'
FROM "invoices" i JOIN "payments" p ON p."invoice_id" = i."id" AND p."method" = 'wallet' AND p."status" = 'succeeded'
WHERE NOT EXISTS (SELECT 1 FROM "wallet_entries" e WHERE e."payment_id" = p."id" AND e."kind" = 'booking_debit' AND e."account" = 'play_pass');
--> statement-breakpoint
INSERT INTO "audit_log" ("id", "actor_type", "actor_name", "action", "entity_type", "entity_id", "summary")
SELECT gen_random_uuid()::text, 'system', 'migration 0088', 'invoice.label_corrected', 'invoice', c."entity_id", c."detail"
FROM "ledger_corrections" c WHERE c."kind" = 'invoice_label_corrected';
--> statement-breakpoint
-- Removed settings: a review-only Play Pass "roll over one month" option (never applied: nothing ever
-- expired), and returning Play Pass funds to Play Pass on cancellation (they now return to the Yalla Wallet).
INSERT INTO "ledger_corrections" ("id", "kind", "entity_type", "entity_id", "detail", "created_by")
SELECT gen_random_uuid()::text, 'setting_removed', 'setting', "key", 'Removed setting ' || "key" || ' (saved value: ' || "value"::text || ').', 'migration 0088'
FROM "settings" WHERE "key" IN ('playpass.rollover', 'playpass.restoreOnFamilyCancel');
--> statement-breakpoint
DELETE FROM "settings" WHERE "key" IN ('playpass.rollover', 'playpass.restoreOnFamilyCancel');
--> statement-breakpoint
-- FAQ answers about Play Pass and the Yalla Wallet were rewritten in code. A version staff saved in Admin → FAQs
-- would still show, so any saved override of those answers is flagged here for review (not overwritten).
INSERT INTO "ledger_corrections" ("id", "kind", "entity_type", "entity_id", "detail", "created_by")
SELECT gen_random_uuid()::text, 'faq_review_needed', 'faq_entry', "id", 'A saved FAQ answer (' || "id" || ') may still describe the old Play Pass / Wallet rules. Review it in Admin → FAQs or reset it to the new default.', 'migration 0088'
FROM "faq_entries" WHERE "id" IN ('what-is-play-pass', 'play-pass-rollover', 'play-pass-change', 'play-pass-cancel', 'yalla-wallet', 'wallet-credit-length', 'cash-refunds', 'prorated-billing');
