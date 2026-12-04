CREATE TABLE "circle_releases" (
	"id" text PRIMARY KEY NOT NULL,
	"week_start" date NOT NULL,
	"member_opens_at" timestamp with time zone NOT NULL,
	"public_opens_at" timestamp with time zone NOT NULL,
	"emailed_at" timestamp with time zone,
	"recipients" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "circle_releases_week_start_unique" UNIQUE("week_start")
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "circle_member" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "weekly_release" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "circle_spots" integer DEFAULT 0 NOT NULL;