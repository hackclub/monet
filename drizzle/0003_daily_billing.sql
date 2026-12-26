ALTER TABLE "bills" ADD COLUMN "hold" text;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "final_notice_on" date;--> statement-breakpoint
ALTER TABLE "claude_accounts" ADD COLUMN "renewal_seat_from" date;--> statement-breakpoint
ALTER TABLE "payment_batches" ADD COLUMN "charged_on" date DEFAULT current_date NOT NULL;