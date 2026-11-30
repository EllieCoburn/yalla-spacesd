ALTER TABLE "fin_budget_lines" ADD COLUMN "loan_id" text;--> statement-breakpoint
ALTER TABLE "fin_loans" ADD COLUMN "total_cents" integer;--> statement-breakpoint
ALTER TABLE "fin_loans" ADD COLUMN "withhold_bps" integer;--> statement-breakpoint
ALTER TABLE "fin_loans" ADD COLUMN "min_payment_cents" integer;--> statement-breakpoint
ALTER TABLE "fin_loans" ADD COLUMN "min_period_days" integer;--> statement-breakpoint
ALTER TABLE "fin_loans" ADD COLUMN "repayment_start" date;--> statement-breakpoint
ALTER TABLE "fin_loans" ADD COLUMN "period_remaining_cents" integer;