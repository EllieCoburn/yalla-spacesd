ALTER TABLE "tour_registrations" ADD COLUMN "source" text DEFAULT 'website' NOT NULL;--> statement-breakpoint
ALTER TABLE "tour_registrations" ADD COLUMN "added_by" text;