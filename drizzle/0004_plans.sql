CREATE TABLE "donations" (
	"hcb_donation_id" text PRIMARY KEY NOT NULL,
	"monthly_id" text NOT NULL,
	"bill_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"received_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "donations_amount" CHECK ("donations"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "monthly_donations" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text DEFAULT 'CM-' || nextval('payment_code') NOT NULL,
	"account_id" text NOT NULL,
	"payer_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"hcb_donor_id" text,
	"last_paid_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monthly_donations_code_unique" UNIQUE("code"),
	CONSTRAINT "monthly_donations_hcb_donor_id_unique" UNIQUE("hcb_donor_id"),
	CONSTRAINT "monthly_donations_amount" CHECK ("monthly_donations"."amount_cents" > 0),
	CONSTRAINT "monthly_donations_code" CHECK ("monthly_donations"."code" like 'CM-%')
);
--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "months" integer;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "covers_from" date;--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_monthly_id_monthly_donations_id_fk" FOREIGN KEY ("monthly_id") REFERENCES "public"."monthly_donations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_donations" ADD CONSTRAINT "monthly_donations_account_id_claude_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."claude_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_donations" ADD CONSTRAINT "monthly_donations_payer_id_people_id_fk" FOREIGN KEY ("payer_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_donations_one_idx" ON "monthly_donations" USING btree ("account_id") WHERE "monthly_donations"."status" <> 'ended';--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_plan" CHECK (("bills"."kind" = 'plan') = ("bills"."months" is not null));--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_plan_months" CHECK ("bills"."months" in (6, 12));