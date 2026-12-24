CREATE TYPE "public"."actor_role" AS ENUM('person', 'coordinator', 'system');--> statement-breakpoint
CREATE TYPE "public"."car_seat" AS ENUM('none', 'bringing', 'needed');--> statement-breakpoint
CREATE TYPE "public"."direction" AS ENUM('to_church', 'from_church');--> statement-breakpoint
CREATE TYPE "public"."driver_status" AS ENUM('none', 'pending', 'approved', 'paused', 'declined');--> statement-breakpoint
CREATE TYPE "public"."leg_status" AS ENUM('held', 'open', 'offered', 'confirmed', 'picked_up', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."request_source" AS ENUM('rider', 'coordinator');--> statement-breakpoint
CREATE TYPE "public"."session_role" AS ENUM('person', 'coordinator');--> statement-breakpoint
CREATE TYPE "public"."usual_direction" AS ENUM('both', 'to_church', 'from_church');--> statement-breakpoint
CREATE TYPE "public"."zone" AS ENUM('north', 'south', 'east', 'west', 'downtown');--> statement-breakpoint
CREATE TABLE "app_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"service_time" time DEFAULT '10:00' NOT NULL,
	"pickup_start" time DEFAULT '09:00' NOT NULL,
	"pickup_end" time DEFAULT '10:00' NOT NULL,
	"cutoff_time" time DEFAULT '20:00' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_settings_one_row" CHECK ("app_settings"."id" = 1),
	CONSTRAINT "app_settings_window_order" CHECK ("app_settings"."pickup_start" < "app_settings"."pickup_end")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_role" "actor_role" NOT NULL,
	"actor_person_id" uuid,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "availability" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"is_available" boolean NOT NULL,
	"seats" smallint,
	"landmark_id" uuid,
	"to_church" boolean DEFAULT false NOT NULL,
	"from_church" boolean DEFAULT false NOT NULL,
	"max_trips" smallint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "availability_one_per_sunday" UNIQUE("service_id","person_id"),
	CONSTRAINT "availability_seats_range" CHECK ("availability"."seats" between 1 and 7),
	CONSTRAINT "availability_trips_range" CHECK ("availability"."max_trips" in (1, 2)),
	CONSTRAINT "availability_yes_is_complete" CHECK (not "availability"."is_available" or ("availability"."seats" is not null and ("availability"."to_church" or "availability"."from_church")))
);
--> statement-breakpoint
CREATE TABLE "device_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "landmarks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"zone" "zone" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "landmarks_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "notification_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid,
	"kind" text NOT NULL,
	"unique_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_log_unique_key_unique" UNIQUE("unique_key")
);
--> statement-breakpoint
CREATE TABLE "notification_preferences" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"weekly_reminder" boolean DEFAULT true NOT NULL,
	"open_rides" boolean DEFAULT true NOT NULL,
	"asked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"first_name" text,
	"last_name" text,
	"phone_encrypted" text,
	"phone_lookup" text,
	"address_encrypted" text,
	"landmark_id" uuid,
	"usual_headcount" smallint,
	"usual_direction" "usual_direction",
	"driver_status" "driver_status" DEFAULT 'none' NOT NULL,
	"usual_seats" smallint,
	"drives_from_landmark_id" uuid,
	"approved_at" timestamp with time zone,
	"link_token_hash" text,
	"link_failed_attempts" smallint DEFAULT 0 NOT NULL,
	"consented_at" timestamp with time zone,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"erased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "people_link_token_hash_unique" UNIQUE("link_token_hash"),
	CONSTRAINT "people_usual_headcount_range" CHECK ("people"."usual_headcount" between 1 and 8),
	CONSTRAINT "people_usual_seats_range" CHECK ("people"."usual_seats" between 1 and 7),
	CONSTRAINT "people_present_or_erased" CHECK ("people"."erased_at" is not null or ("people"."first_name" is not null and "people"."last_name" is not null and "people"."phone_encrypted" is not null and "people"."phone_lookup" is not null)),
	CONSTRAINT "people_erased_is_empty" CHECK ("people"."erased_at" is null or ("people"."first_name" is null and "people"."last_name" is null and "people"."phone_encrypted" is null and "people"."phone_lookup" is null and "people"."address_encrypted" is null and "people"."link_token_hash" is null))
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"person_id" uuid,
	"role" "session_role" NOT NULL,
	"endpoint_encrypted" text NOT NULL,
	"endpoint_hash" text NOT NULL,
	"keys_encrypted" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_success_at" timestamp with time zone,
	CONSTRAINT "push_subscriptions_endpoint_hash_unique" UNIQUE("endpoint_hash"),
	CONSTRAINT "push_subscriptions_role_matches" CHECK (("push_subscriptions"."role" = 'person') = ("push_subscriptions"."person_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key_hash" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "rate_limits_key_hash_window_start_pk" PRIMARY KEY("key_hash","window_start")
);
--> statement-breakpoint
CREATE TABLE "ride_legs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"service_id" uuid NOT NULL,
	"direction" "direction" NOT NULL,
	"status" "leg_status" NOT NULL,
	"driver_id" uuid,
	"trip_number" smallint,
	"confirmed_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"details_changed_at" timestamp with time zone,
	"rider_ready_at" timestamp with time zone,
	"on_my_way_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ride_legs_trip_range" CHECK ("ride_legs"."trip_number" in (1, 2)),
	CONSTRAINT "ride_legs_driver_matches_status" CHECK (case
        when "ride_legs"."status" in ('offered', 'confirmed', 'picked_up', 'completed') then "ride_legs"."driver_id" is not null and "ride_legs"."trip_number" is not null
        when "ride_legs"."status" in ('open', 'held') then "ride_legs"."driver_id" is null and "ride_legs"."trip_number" is null
        else true
      end)
);
--> statement-breakpoint
CREATE TABLE "ride_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"headcount" smallint NOT NULL,
	"ready_from" time,
	"landmark_id" uuid,
	"address_encrypted" text,
	"car_seat" "car_seat" DEFAULT 'none' NOT NULL,
	"adult_travelling" boolean NOT NULL,
	"note_encrypted" text,
	"is_late" boolean DEFAULT false NOT NULL,
	"source" "request_source" DEFAULT 'rider' NOT NULL,
	"split_from_id" uuid,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ride_requests_id_service" UNIQUE("id","service_id"),
	CONSTRAINT "ride_requests_headcount_range" CHECK ("ride_requests"."headcount" between 1 and 8)
);
--> statement-breakpoint
CREATE TABLE "rider_skips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rider_skips_one_per_sunday" UNIQUE("service_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_date" date NOT NULL,
	"service_time" time NOT NULL,
	"pickup_start" time NOT NULL,
	"pickup_end" time NOT NULL,
	"cutoff_at" timestamp with time zone NOT NULL,
	"notice" text,
	"is_cancelled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "services_service_date_unique" UNIQUE("service_date"),
	CONSTRAINT "services_is_sunday" CHECK (extract(isodow from "services"."service_date") = 7),
	CONSTRAINT "services_window_order" CHECK ("services"."pickup_start" < "services"."pickup_end")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"role" "session_role" NOT NULL,
	"person_id" uuid,
	"password_fingerprint" text,
	"phone_confirmed" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "sessions_role_matches" CHECK (("sessions"."role" = 'person' and "sessions"."person_id" is not null and "sessions"."password_fingerprint" is null) or ("sessions"."role" = 'coordinator' and "sessions"."person_id" is null and "sessions"."password_fingerprint" is not null))
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "availability" ADD CONSTRAINT "availability_landmark_id_landmarks_id_fk" FOREIGN KEY ("landmark_id") REFERENCES "public"."landmarks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_codes" ADD CONSTRAINT "device_codes_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_landmark_id_landmarks_id_fk" FOREIGN KEY ("landmark_id") REFERENCES "public"."landmarks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_drives_from_landmark_id_landmarks_id_fk" FOREIGN KEY ("drives_from_landmark_id") REFERENCES "public"."landmarks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD CONSTRAINT "ride_legs_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD CONSTRAINT "ride_legs_driver_id_people_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_legs" ADD CONSTRAINT "ride_legs_request_same_sunday_fk" FOREIGN KEY ("request_id","service_id") REFERENCES "public"."ride_requests"("id","service_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_requests" ADD CONSTRAINT "ride_requests_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_requests" ADD CONSTRAINT "ride_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_requests" ADD CONSTRAINT "ride_requests_landmark_id_landmarks_id_fk" FOREIGN KEY ("landmark_id") REFERENCES "public"."landmarks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ride_requests" ADD CONSTRAINT "ride_requests_split_from_id_ride_requests_id_fk" FOREIGN KEY ("split_from_id") REFERENCES "public"."ride_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_skips" ADD CONSTRAINT "rider_skips_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_skips" ADD CONSTRAINT "rider_skips_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_actor_person_id_idx" ON "audit_log" USING btree ("actor_person_id");--> statement-breakpoint
CREATE INDEX "audit_log_target_id_idx" ON "audit_log" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "availability_person_id_idx" ON "availability" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "availability_landmark_id_idx" ON "availability" USING btree ("landmark_id");--> statement-breakpoint
CREATE INDEX "device_codes_person_id_idx" ON "device_codes" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "device_codes_code_hash_idx" ON "device_codes" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "notification_log_person_kind_idx" ON "notification_log" USING btree ("person_id","kind","created_at");--> statement-breakpoint
CREATE INDEX "notification_log_created_at_idx" ON "notification_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "people_phone_lookup_idx" ON "people" USING btree ("phone_lookup");--> statement-breakpoint
CREATE INDEX "people_landmark_id_idx" ON "people" USING btree ("landmark_id");--> statement-breakpoint
CREATE INDEX "people_drives_from_landmark_id_idx" ON "people" USING btree ("drives_from_landmark_id");--> statement-breakpoint
CREATE INDEX "people_driver_status_idx" ON "people" USING btree ("driver_status");--> statement-breakpoint
CREATE INDEX "push_subscriptions_session_id_idx" ON "push_subscriptions" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "push_subscriptions_person_id_idx" ON "push_subscriptions" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "rate_limits_window_start_idx" ON "rate_limits" USING btree ("window_start");--> statement-breakpoint
CREATE UNIQUE INDEX "ride_legs_one_active_per_direction" ON "ride_legs" USING btree ("request_id","direction") WHERE "ride_legs"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "ride_legs_request_id_idx" ON "ride_legs" USING btree ("request_id","service_id");--> statement-breakpoint
CREATE INDEX "ride_legs_service_status_idx" ON "ride_legs" USING btree ("service_id","status");--> statement-breakpoint
CREATE INDEX "ride_legs_driver_id_idx" ON "ride_legs" USING btree ("driver_id","service_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ride_requests_one_active" ON "ride_requests" USING btree ("service_id","person_id") WHERE "ride_requests"."cancelled_at" is null and "ride_requests"."split_from_id" is null;--> statement-breakpoint
CREATE INDEX "ride_requests_person_id_idx" ON "ride_requests" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "ride_requests_landmark_id_idx" ON "ride_requests" USING btree ("landmark_id");--> statement-breakpoint
CREATE INDEX "ride_requests_split_from_id_idx" ON "ride_requests" USING btree ("split_from_id");--> statement-breakpoint
CREATE INDEX "rider_skips_person_id_idx" ON "rider_skips" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "sessions_person_id_idx" ON "sessions" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");