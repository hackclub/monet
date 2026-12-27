CREATE TABLE "hcb_connections" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"hcb_user_id" text NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"on_clearinghouse" boolean NOT NULL,
	"broken_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hcb_connections_person_id_unique" UNIQUE("person_id")
);
--> statement-breakpoint
CREATE TABLE "pretend_hcb_donations" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"donor_id" text,
	"donor_name" text NOT NULL,
	"message" text NOT NULL,
	"cents" integer NOT NULL,
	"donated_on" date NOT NULL,
	"refunded" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pretend_hcb_members" (
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "pretend_hcb_members_organization_id_user_id_pk" PRIMARY KEY("organization_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "pretend_hcb_organizations" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"balance_cents" integer NOT NULL,
	CONSTRAINT "pretend_hcb_balance" CHECK ("pretend_hcb_organizations"."balance_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pretend_hcb_transfers" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"from_id" text NOT NULL,
	"to_id" text NOT NULL,
	"cents" integer NOT NULL,
	"name" text NOT NULL,
	"status" text NOT NULL,
	"requested_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "donations" ALTER COLUMN "monthly_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "donations" ALTER COLUMN "bill_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_accounts" ADD COLUMN "setup_token_hash" text;--> statement-breakpoint
ALTER TABLE "claude_accounts" ADD COLUMN "setup_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "donations" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "donations" ADD COLUMN "closed_by_id" text;--> statement-breakpoint
ALTER TABLE "outbox" ADD COLUMN "handled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD COLUMN "hcb_transaction_id" text;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "hcb_transfer_id" text;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "hcb_transaction_id" text;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "refused_on" date;--> statement-breakpoint
ALTER TABLE "hcb_connections" ADD CONSTRAINT "hcb_connections_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pretend_hcb_members" ADD CONSTRAINT "pretend_hcb_members_organization_id_pretend_hcb_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."pretend_hcb_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pretend_hcb_transfers" ADD CONSTRAINT "pretend_hcb_transfers_from_id_pretend_hcb_organizations_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."pretend_hcb_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pretend_hcb_transfers" ADD CONSTRAINT "pretend_hcb_transfers_to_id_pretend_hcb_organizations_id_fk" FOREIGN KEY ("to_id") REFERENCES "public"."pretend_hcb_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "donations" ADD CONSTRAINT "donations_closed_by_id_people_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_accounts" ADD CONSTRAINT "claude_accounts_setup_token_hash_unique" UNIQUE("setup_token_hash");--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_hcb_transfer_id_unique" UNIQUE("hcb_transfer_id");