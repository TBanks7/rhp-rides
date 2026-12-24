DROP INDEX "rate_limits_window_start_idx";--> statement-breakpoint
ALTER TABLE "rate_limits" ADD COLUMN "last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "rate_limits_last_attempt_at_idx" ON "rate_limits" USING btree ("last_attempt_at");