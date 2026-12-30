CREATE TABLE "link_requests" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" text NOT NULL,
	"claude_email" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"reviewer_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "link_requests_email_lowercase" CHECK ("link_requests"."claude_email" = lower("link_requests"."claude_email")),
	CONSTRAINT "link_requests_reviewed" CHECK ("link_requests"."status" in ('waiting', 'canceled') or "link_requests"."reviewer_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "link_requests" ADD CONSTRAINT "link_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_requests" ADD CONSTRAINT "link_requests_reviewer_id_people_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_requests_email_idx" ON "link_requests" USING btree ("claude_email");--> statement-breakpoint
CREATE UNIQUE INDEX "link_requests_one_waiting_idx" ON "link_requests" USING btree ("person_id") WHERE "link_requests"."status" = 'waiting';