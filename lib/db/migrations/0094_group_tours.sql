CREATE TABLE "tour_closures" (
	"tour_date" text PRIMARY KEY NOT NULL,
	"reason" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_registrations" (
	"id" text PRIMARY KEY NOT NULL,
	"tour_date" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"child_birth" text,
	"interests" text,
	"message" text,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"attendance" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"reminder_sent_at" timestamp with time zone,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "tour_registrations_date_idx" ON "tour_registrations" USING btree ("tour_date","status");--> statement-breakpoint
CREATE INDEX "tour_registrations_email_idx" ON "tour_registrations" USING btree ("email");