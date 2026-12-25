CREATE TABLE "mcp_requests" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_id" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"owner" text NOT NULL,
	"auth" text NOT NULL,
	"repo_url" text,
	"data_access" text NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"reviewer_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_requests_reviewed" CHECK ("mcp_requests"."status" = 'waiting' or "mcp_requests"."reviewer_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "mcp_requests" ADD CONSTRAINT "mcp_requests_requester_id_people_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_requests" ADD CONSTRAINT "mcp_requests_reviewer_id_people_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcp_requests_status_idx" ON "mcp_requests" USING btree ("status");