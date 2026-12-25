CREATE SEQUENCE "public"."payment_code" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" text,
	"via" text NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text DEFAULT 'CM-' || nextval('payment_code') NOT NULL,
	"cycle_id" text NOT NULL,
	"account_id" text NOT NULL,
	"payer_id" text NOT NULL,
	"kind" text NOT NULL,
	"seat" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"billed_on" date NOT NULL,
	"seat_task_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bills_code_unique" UNIQUE("code"),
	CONSTRAINT "bills_amount" CHECK ("bills"."amount_cents" >= 0),
	CONSTRAINT "bills_code" CHECK ("bills"."code" like 'CM-%')
);
--> statement-breakpoint
CREATE TABLE "claude_accounts" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"claude_email" text NOT NULL,
	"status" text NOT NULL,
	"seat" text,
	"goal_seat" text,
	"renewal_seat" text,
	"last_seen_in_csv_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_accounts_claude_email_unique" UNIQUE("claude_email"),
	CONSTRAINT "claude_accounts_email_lowercase" CHECK ("claude_accounts"."claude_email" = lower("claude_accounts"."claude_email"))
);
--> statement-breakpoint
CREATE TABLE "cycles" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"starts_on" date NOT NULL,
	"renews_on" date NOT NULL,
	"invoice_cents" integer,
	CONSTRAINT "cycles_renews_on_unique" UNIQUE("renews_on"),
	CONSTRAINT "cycles_order" CHECK ("cycles"."starts_on" < "cycles"."renews_on")
);
--> statement-breakpoint
CREATE TABLE "funding_sources" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"hcb_org_id" text NOT NULL,
	"label" text NOT NULL,
	"rank" integer,
	"monthly_cap_cents" integer,
	"autopay" boolean DEFAULT true NOT NULL,
	CONSTRAINT "funding_sources_rank" CHECK ("funding_sources"."rank" in (1, 2)),
	CONSTRAINT "funding_sources_cap" CHECK ("funding_sources"."monthly_cap_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" text NOT NULL,
	"account_id" text NOT NULL,
	"payer_id" text NOT NULL,
	"funding_override_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel" text NOT NULL,
	"payload" jsonb NOT NULL,
	"dedupe_key" text NOT NULL,
	"dry_run" boolean NOT NULL,
	"sent_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outbox_dedupe_key_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "outbox_dry_run_never_sent" CHECK (not ("outbox"."dry_run" and "outbox"."sent_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" text NOT NULL,
	"hcb_transfer_id" text,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "payment_attempts_hcb_transfer_id_unique" UNIQUE("hcb_transfer_id")
);
--> statement-breakpoint
CREATE TABLE "payment_batch_bills" (
	"batch_id" text NOT NULL,
	"bill_id" text NOT NULL,
	"settled" boolean DEFAULT false NOT NULL,
	CONSTRAINT "payment_batch_bills_batch_id_bill_id_pk" PRIMARY KEY("batch_id","bill_id")
);
--> statement-breakpoint
CREATE TABLE "payment_batches" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text DEFAULT 'CM-' || nextval('payment_code') NOT NULL,
	"cycle_id" text NOT NULL,
	"source_id" text NOT NULL,
	"kind" text NOT NULL,
	"role" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_batches_code_unique" UNIQUE("code"),
	CONSTRAINT "payment_batches_amount" CHECK ("payment_batches"."amount_cents" > 0),
	CONSTRAINT "payment_batches_code" CHECK ("payment_batches"."code" like 'CM-%')
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hca_id" text,
	"slack_id" text,
	"name" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "people_hca_id_unique" UNIQUE("hca_id")
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bill_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"approved_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_amount" CHECK ("refunds"."amount_cents" > 0),
	CONSTRAINT "refunds_approved" CHECK ("refunds"."status" in ('waiting', 'canceled') or "refunds"."approved_by_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "seat_requests" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" text NOT NULL,
	"seat" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seat_tasks" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" text NOT NULL,
	"action" text NOT NULL,
	"from_seat" text,
	"to_seat" text,
	"due_on" date NOT NULL,
	"assignee_id" text,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_moves" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" text NOT NULL,
	"from_team_id" text NOT NULL,
	"to_team_id" text NOT NULL,
	"from_accepted_at" timestamp with time zone,
	"to_accepted_at" timestamp with time zone,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sponsor_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teams_sponsor_id_unique" UNIQUE("sponsor_id")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "person_id" text;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_people_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_account_id_claude_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."claude_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_payer_id_people_id_fk" FOREIGN KEY ("payer_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_seat_task_id_seat_tasks_id_fk" FOREIGN KEY ("seat_task_id") REFERENCES "public"."seat_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_accounts" ADD CONSTRAINT "claude_accounts_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funding_sources" ADD CONSTRAINT "funding_sources_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_account_id_claude_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."claude_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_payer_id_people_id_fk" FOREIGN KEY ("payer_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_funding_override_id_funding_sources_id_fk" FOREIGN KEY ("funding_override_id") REFERENCES "public"."funding_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_batch_id_payment_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."payment_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_batch_bills" ADD CONSTRAINT "payment_batch_bills_batch_id_payment_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."payment_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_batch_bills" ADD CONSTRAINT "payment_batch_bills_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_batches" ADD CONSTRAINT "payment_batches_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_batches" ADD CONSTRAINT "payment_batches_source_id_funding_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."funding_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approved_by_id_people_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seat_requests" ADD CONSTRAINT "seat_requests_account_id_claude_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."claude_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seat_tasks" ADD CONSTRAINT "seat_tasks_account_id_claude_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."claude_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seat_tasks" ADD CONSTRAINT "seat_tasks_assignee_id_people_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_updated_by_id_people_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_moves" ADD CONSTRAINT "team_moves_account_id_claude_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."claude_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_moves" ADD CONSTRAINT "team_moves_from_team_id_teams_id_fk" FOREIGN KEY ("from_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_moves" ADD CONSTRAINT "team_moves_to_team_id_teams_id_fk" FOREIGN KEY ("to_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_sponsor_id_people_id_fk" FOREIGN KEY ("sponsor_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_target_idx" ON "audit_log" USING btree ("target");--> statement-breakpoint
CREATE INDEX "bills_account_idx" ON "bills" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "bills_payer_idx" ON "bills" USING btree ("payer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bills_one_open_idx" ON "bills" USING btree ("cycle_id","account_id","kind") WHERE "bills"."status" = 'open';--> statement-breakpoint
CREATE INDEX "claude_accounts_person_idx" ON "claude_accounts" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "funding_sources_person_org_idx" ON "funding_sources" USING btree ("person_id","hcb_org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "funding_sources_person_rank_idx" ON "funding_sources" USING btree ("person_id","rank");--> statement-breakpoint
CREATE INDEX "memberships_team_idx" ON "memberships" USING btree ("team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_one_current_idx" ON "memberships" USING btree ("account_id") WHERE "memberships"."ends_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_batch_bills_one_unsettled_idx" ON "payment_batch_bills" USING btree ("bill_id") WHERE not "payment_batch_bills"."settled";--> statement-breakpoint
CREATE INDEX "refunds_bill_idx" ON "refunds" USING btree ("bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "seat_requests_one_waiting_idx" ON "seat_requests" USING btree ("account_id") WHERE "seat_requests"."status" = 'waiting';--> statement-breakpoint
CREATE INDEX "seat_tasks_status_idx" ON "seat_tasks" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "seat_tasks_one_open_idx" ON "seat_tasks" USING btree ("account_id") WHERE "seat_tasks"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "team_moves_one_waiting_idx" ON "team_moves" USING btree ("account_id") WHERE "team_moves"."status" = 'waiting';--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION audit_log_is_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The audit log cannot be changed';
END $$;--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_log"
FOR EACH STATEMENT EXECUTE FUNCTION audit_log_is_append_only();
