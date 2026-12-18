CREATE TABLE "time_policies" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_default" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "time_policies_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "time_policy_id" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_time_policy_id_time_policies_id_fk" FOREIGN KEY ("time_policy_id") REFERENCES "public"."time_policies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Everyone starts on one default policy that keeps today's rules, including the existing web clock-in switch.
INSERT INTO "time_policies" ("name", "description", "is_default", "config")
VALUES ('ZOInvest - Attendance', 'Default attendance policy for ZOInvest', 1,
  jsonb_build_object('web', COALESCE((SELECT ("value"->>'webClockIn')::boolean FROM "settings" WHERE "key" = 'attendance'), true)));
