CREATE TABLE "candidates" (
	"id" serial PRIMARY KEY NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"gender" text,
	"designation" text,
	"department_id" integer,
	"location_id" integer,
	"manager_id" integer,
	"employment_type" "employment_type" DEFAULT 'full_time' NOT NULL,
	"joining_date" date,
	"stage" text DEFAULT 'preboarding' NOT NULL,
	"offer" jsonb,
	"offer_released_at" timestamp with time zone,
	"responded_at" timestamp with time zone,
	"response_note" text,
	"docs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"token" text NOT NULL,
	"employee_id" integer,
	"archive_reason" text,
	"owner_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidates_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "onboarding_task_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"owner" text NOT NULL,
	"stage" text NOT NULL,
	"days" integer DEFAULT 0 NOT NULL,
	"kind" text DEFAULT 'general' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "onboarding_tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_id" integer NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"owner" text NOT NULL,
	"assignee_id" integer,
	"due_date" date NOT NULL,
	"kind" text DEFAULT 'general' NOT NULL,
	"file_id" integer,
	"status" text DEFAULT 'not_started' NOT NULL,
	"note" text,
	"completed_by_id" integer,
	"completed_at" timestamp with time zone,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_manager_id_employees_id_fk" FOREIGN KEY ("manager_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidates" ADD CONSTRAINT "candidates_owner_id_employees_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_tasks" ADD CONSTRAINT "onboarding_tasks_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_tasks" ADD CONSTRAINT "onboarding_tasks_assignee_id_employees_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_tasks" ADD CONSTRAINT "onboarding_tasks_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_tasks" ADD CONSTRAINT "onboarding_tasks_completed_by_id_employees_id_fk" FOREIGN KEY ("completed_by_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "candidates_stage" ON "candidates" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "onboarding_tasks_employee" ON "onboarding_tasks" USING btree ("employee_id");--> statement-breakpoint
INSERT INTO "onboarding_task_templates" ("title", "description", "owner", "stage", "days", "kind", "sort") VALUES
('Upload PAN card', 'A clear photo or PDF of your PAN card.', 'employee', 'before_joining', 3, 'document', 1),
('Upload bank account proof', 'Cancelled cheque or the first page of your passbook, for salary.', 'employee', 'before_joining', 3, 'document', 2),
('Arrange laptop and ID card', 'Keep the laptop, charger and ID card ready for day one.', 'hr', 'before_joining', 1, 'general', 3),
('Create email and tool accounts', 'Work email, Slack and Google Drive. Add the sign-in email to the HRMS profile.', 'hr', 'before_joining', 1, 'general', 4),
('Welcome and team introduction', 'Introduce the new joiner to the team and share the first-week plan.', 'manager', 'joining_day', 0, 'general', 5),
('Set up HRMS sign-in', 'Set a password on the HRMS profile and share it with the joiner.', 'hr', 'joining_day', 0, 'general', 6),
('Read and acknowledge company policies', 'Go through the documents under Org → Documents.', 'employee', 'after_joining', 3, 'general', 7),
('First-week check-in', 'A short conversation on how the first week went.', 'manager', 'after_joining', 7, 'general', 8),
('30-day check-in', 'Review goals and support needed after the first month.', 'manager', 'after_joining', 30, 'general', 9);
