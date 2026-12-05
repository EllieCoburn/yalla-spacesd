CREATE TABLE "booking_reconciliations" (
	"id" text PRIMARY KEY NOT NULL,
	"family_id" text NOT NULL,
	"booking_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_name" text NOT NULL,
	"changes" jsonb NOT NULL,
	"snapshot" jsonb NOT NULL,
	"collected_cents" integer NOT NULL,
	"owed_before_cents" integer NOT NULL,
	"owed_after_cents" integer NOT NULL,
	"credit_cents" integer DEFAULT 0 NOT NULL,
	"review_reasons" text[] DEFAULT '{}'::text[] NOT NULL,
	"family_summary" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_reconciliations_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "financial_outcome" text;--> statement-breakpoint
ALTER TABLE "booking_items" ADD COLUMN "moved_from_item_id" text;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "discount_type" text;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "reconciliation_id" text;--> statement-breakpoint
ALTER TABLE "booking_reconciliations" ADD CONSTRAINT "booking_reconciliations_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_reconciliations" ADD CONSTRAINT "booking_reconciliations_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_reconciliations_booking_idx" ON "booking_reconciliations" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "booking_reconciliations_status_idx" ON "booking_reconciliations" USING btree ("status");--> statement-breakpoint
-- Label existing discount lines by type (from the descriptions the app has always written), so cancellations of
-- older bookings can tell a sibling discount from a coupon. Lines that match nothing stay unlabeled.
UPDATE "invoice_lines" SET "discount_type" = 'sibling' WHERE "kind" = 'discount' AND "discount_type" IS NULL AND "description" LIKE 'Sibling discount (%';--> statement-breakpoint
UPDATE "invoice_lines" SET "discount_type" = 'family_rate' WHERE "kind" = 'discount' AND "discount_type" IS NULL AND "description" LIKE 'Family rate · %';--> statement-breakpoint
UPDATE "invoice_lines" SET "discount_type" = 'coupon' WHERE "kind" = 'discount' AND "discount_type" IS NULL AND "description" LIKE 'Coupon %';--> statement-breakpoint
UPDATE "invoice_lines" SET "discount_type" = 'circle_saving' WHERE "kind" = 'discount' AND "discount_type" IS NULL AND "description" LIKE 'Circle member savings%';
