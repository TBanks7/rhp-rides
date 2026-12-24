ALTER TABLE "people" ADD COLUMN "driver_agreed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD COLUMN "offer_declined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD COLUMN "last_driver_id" uuid;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD CONSTRAINT "ride_legs_last_driver_id_people_id_fk" FOREIGN KEY ("last_driver_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ride_legs_last_driver_id_idx" ON "ride_legs" USING btree ("last_driver_id","service_id");