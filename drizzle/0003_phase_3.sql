ALTER TABLE "push_subscriptions" DROP CONSTRAINT "push_subscriptions_endpoint_hash_unique";--> statement-breakpoint
DROP INDEX "push_subscriptions_session_id_idx";--> statement-breakpoint
ALTER TABLE "device_codes" ADD COLUMN "phone_confirmed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD COLUMN "offered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD COLUMN "by_coordinator" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "times_changed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "push_subscriptions_endpoint_hash_idx" ON "push_subscriptions" USING btree ("endpoint_hash");--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_session_id_unique" UNIQUE("session_id");