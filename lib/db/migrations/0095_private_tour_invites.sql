CREATE TABLE "tour_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"note" text,
	"options" jsonb NOT NULL,
	"minutes" integer DEFAULT 45 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"chosen_at" timestamp with time zone,
	"child_birth" text,
	"message" text,
	"booked_at" timestamp with time zone,
	"reminder_sent_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"attendance" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "tour_invites_status_idx" ON "tour_invites" USING btree ("status","chosen_at");