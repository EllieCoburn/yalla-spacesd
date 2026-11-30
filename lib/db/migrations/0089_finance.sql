CREATE TABLE "fin_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"entity_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'checking' NOT NULL,
	"institution" text,
	"reserve_cents" integer DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fin_balance_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"balance_cents" integer NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"local_date" date NOT NULL,
	"note" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fin_budget_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"entity_id" text NOT NULL,
	"account_id" text,
	"category_id" text,
	"name" text NOT NULL,
	"direction" text NOT NULL,
	"month" date NOT NULL,
	"budget_cents" integer DEFAULT 0 NOT NULL,
	"forecast_cents" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"estimate" boolean DEFAULT false NOT NULL,
	"import_batch_id" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "fin_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"group" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "fin_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"summary" text NOT NULL,
	"rows" jsonb NOT NULL,
	"undone_at" timestamp with time zone,
	"undone_by" text
);
--> statement-breakpoint
CREATE TABLE "fin_entities" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#6065f2' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fin_entities_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "fin_forecast_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"taken_on" date NOT NULL,
	"scope" text NOT NULL,
	"month_ends" jsonb NOT NULL,
	"lowest_cents" integer,
	"lowest_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fin_import_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"raw" text NOT NULL,
	"parsed" jsonb NOT NULL,
	"status" text DEFAULT 'preview' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"committed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "fin_items" (
	"id" text PRIMARY KEY NOT NULL,
	"entity_id" text NOT NULL,
	"account_id" text NOT NULL,
	"to_account_id" text,
	"direction" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"date" date,
	"status" text DEFAULT 'planned' NOT NULL,
	"actual_cents" integer,
	"actual_date" date,
	"actual_recorded_at" timestamp with time zone,
	"description" text NOT NULL,
	"category_id" text,
	"budget_line_id" text,
	"series_id" text,
	"occurrence_date" date,
	"budget_cents" integer,
	"certainty" text DEFAULT 'expected' NOT NULL,
	"transfer_kind" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "fin_loans" (
	"id" text PRIMARY KEY NOT NULL,
	"entity_id" text NOT NULL,
	"name" text NOT NULL,
	"lender" text,
	"balance_cents" integer,
	"balance_as_of" date,
	"rate_bps" integer,
	"payment_cents" integer,
	"series_id" text,
	"payoff_date" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "fin_scenarios" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"notes" text,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "fin_series" (
	"id" text PRIMARY KEY NOT NULL,
	"entity_id" text NOT NULL,
	"account_id" text NOT NULL,
	"to_account_id" text,
	"category_id" text,
	"name" text NOT NULL,
	"direction" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"frequency" text NOT NULL,
	"interval_n" integer DEFAULT 1 NOT NULL,
	"days_of_month" integer[],
	"start_date" date NOT NULL,
	"end_date" date,
	"certainty" text DEFAULT 'expected' NOT NULL,
	"transfer_kind" text,
	"loan_id" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "staff_users" ADD COLUMN "finance_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fin_accounts" ADD CONSTRAINT "fin_accounts_entity_id_fin_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."fin_entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_balance_snapshots" ADD CONSTRAINT "fin_balance_snapshots_account_id_fin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."fin_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_budget_lines" ADD CONSTRAINT "fin_budget_lines_entity_id_fin_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."fin_entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_budget_lines" ADD CONSTRAINT "fin_budget_lines_account_id_fin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."fin_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_budget_lines" ADD CONSTRAINT "fin_budget_lines_category_id_fin_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."fin_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_items" ADD CONSTRAINT "fin_items_entity_id_fin_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."fin_entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_items" ADD CONSTRAINT "fin_items_account_id_fin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."fin_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_items" ADD CONSTRAINT "fin_items_to_account_id_fin_accounts_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."fin_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_items" ADD CONSTRAINT "fin_items_category_id_fin_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."fin_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_items" ADD CONSTRAINT "fin_items_budget_line_id_fin_budget_lines_id_fk" FOREIGN KEY ("budget_line_id") REFERENCES "public"."fin_budget_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_items" ADD CONSTRAINT "fin_items_series_id_fin_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."fin_series"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_loans" ADD CONSTRAINT "fin_loans_entity_id_fin_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."fin_entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_series" ADD CONSTRAINT "fin_series_entity_id_fin_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."fin_entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_series" ADD CONSTRAINT "fin_series_account_id_fin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."fin_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_series" ADD CONSTRAINT "fin_series_to_account_id_fin_accounts_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."fin_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fin_series" ADD CONSTRAINT "fin_series_category_id_fin_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."fin_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fin_snapshots_account_idx" ON "fin_balance_snapshots" USING btree ("account_id","as_of");--> statement-breakpoint
CREATE INDEX "fin_lines_month_idx" ON "fin_budget_lines" USING btree ("entity_id","month");--> statement-breakpoint
CREATE INDEX "fin_changes_at_idx" ON "fin_changes" USING btree ("at");--> statement-breakpoint
CREATE UNIQUE INDEX "fin_forecast_snap_idx" ON "fin_forecast_snapshots" USING btree ("taken_on","scope");--> statement-breakpoint
CREATE INDEX "fin_items_date_idx" ON "fin_items" USING btree ("account_id","date");--> statement-breakpoint
CREATE INDEX "fin_items_line_idx" ON "fin_items" USING btree ("budget_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fin_items_occurrence_idx" ON "fin_items" USING btree ("series_id","occurrence_date") WHERE series_id is not null and occurrence_date is not null and deleted_at is null;
-- Starting entities and categories (no amounts, no accounts' balances: those come from the owner).
INSERT INTO "fin_entities" ("id", "key", "name", "color", "sort_order") VALUES
  ('fin-ent-personal', 'personal', 'Personal', '#8a5a44', 1),
  ('fin-ent-ph', 'phoenix_house', 'Phoenix House', '#2f7a63', 2),
  ('fin-ent-yalla', 'yalla', 'Yalla', '#6065f2', 3)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "fin_accounts" ("id", "entity_id", "name", "kind", "sort_order") VALUES
  ('fin-acct-personal', 'fin-ent-personal', 'Personal checking', 'checking', 1),
  ('fin-acct-ph', 'fin-ent-ph', 'Phoenix House checking', 'checking', 1),
  ('fin-acct-yalla', 'fin-ent-yalla', 'Yalla checking', 'checking', 1)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "fin_categories" ("id", "name", "group", "sort_order") VALUES
  ('fin-cat-income', 'Income', 'income', 1),
  ('fin-cat-tuition', 'Tuition & program revenue', 'income', 2),
  ('fin-cat-payroll', 'Payroll & employment', 'payroll', 10),
  ('fin-cat-loan', 'Loans & financing', 'loan', 20),
  ('fin-cat-card', 'Credit card payments', 'credit_card', 30),
  ('fin-cat-rent', 'Rent & utilities', 'rent_utilities', 40),
  ('fin-cat-operating', 'Operating expenses', 'operating', 50),
  ('fin-cat-variable', 'Variable expenses', 'variable', 60),
  ('fin-cat-onetime', 'One-time expenses', 'one_time', 70),
  ('fin-cat-household', 'Household', 'household', 80),
  ('fin-cat-owner', 'Owner contributions', 'owner_contribution', 90),
  ('fin-cat-transfer', 'Transfers', 'transfer', 95),
  ('fin-cat-other', 'Other', 'other', 99)
ON CONFLICT ("id") DO NOTHING;
