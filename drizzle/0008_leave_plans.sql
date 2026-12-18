CREATE TABLE "leave_plan_types" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer NOT NULL,
	"leave_type_id" integer NOT NULL,
	"configured" integer DEFAULT 0 NOT NULL,
	"accrual" "accrual" NOT NULL,
	"quota" text DEFAULT '0' NOT NULL,
	"deducts_absence" integer DEFAULT 0 NOT NULL,
	"sandwich" integer DEFAULT 1 NOT NULL,
	"allow_half_day" integer DEFAULT 1 NOT NULL,
	"allow_negative" integer DEFAULT 0 NOT NULL,
	"requires_approval" integer DEFAULT 1 NOT NULL,
	"year_end" text DEFAULT 'reset' NOT NULL,
	"year_end_cap" text
);
--> statement-breakpoint
CREATE TABLE "leave_plans" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_default" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_plans_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "leave_year_end" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer,
	"employee_id" integer NOT NULL,
	"leave_type_id" integer NOT NULL,
	"year" integer NOT NULL,
	"closing" text NOT NULL,
	"carried" text NOT NULL,
	"encashed" text NOT NULL,
	"lapsed" text NOT NULL,
	"processed_by_id" integer,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "leave_plan_id" integer;--> statement-breakpoint
ALTER TABLE "leave_credits" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_types" ADD COLUMN "kind" text DEFAULT 'regular' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_plan_types" ADD CONSTRAINT "leave_plan_types_plan_id_leave_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."leave_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_plan_types" ADD CONSTRAINT "leave_plan_types_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_year_end" ADD CONSTRAINT "leave_year_end_plan_id_leave_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."leave_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_year_end" ADD CONSTRAINT "leave_year_end_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_year_end" ADD CONSTRAINT "leave_year_end_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_year_end" ADD CONSTRAINT "leave_year_end_processed_by_id_employees_id_fk" FOREIGN KEY ("processed_by_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "leave_plan_type" ON "leave_plan_types" USING btree ("plan_id","leave_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_year_end_once" ON "leave_year_end" USING btree ("employee_id","leave_type_id","year");--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_leave_plan_id_leave_plans_id_fk" FOREIGN KEY ("leave_plan_id") REFERENCES "public"."leave_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "leave_types" SET "kind" = CASE WHEN "accrual" = 'credits_only' THEN 'comp_off' WHEN "paid" = 0 THEN 'unpaid' WHEN "code" = 'BL' THEN 'incident' ELSE 'regular' END;--> statement-breakpoint
-- One default plan holding today's leave types and rules, so nobody's balance changes.
INSERT INTO "leave_plans" ("name", "description", "is_default") VALUES ('ZOInvest - Leave Plan', 'Default leave plan for ZOInvest', 1);--> statement-breakpoint
INSERT INTO "leave_plan_types" ("plan_id", "leave_type_id", "configured", "accrual", "quota", "deducts_absence", "sandwich", "allow_half_day", "allow_negative", "requires_approval", "year_end")
SELECT p."id", l."id", 1, l."accrual", l."quota", l."deducts_absence", l."sandwich", l."allow_half_day", l."allow_negative", l."requires_approval", CASE WHEN l."accrual" = 'monthly_upfront' THEN 'carry' ELSE 'reset' END
FROM "leave_types" l CROSS JOIN "leave_plans" p WHERE p."is_default" = 1;
