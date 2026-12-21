CREATE TABLE "activity" (
	"id" serial PRIMARY KEY NOT NULL,
	"ref" text NOT NULL,
	"actor_id" integer,
	"actor_label" text NOT NULL,
	"action" text NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exit_task_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"owner" text NOT NULL,
	"days_before" integer DEFAULT 0 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exit_tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"exit_id" integer NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"owner" text NOT NULL,
	"assignee_id" integer,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'not_started' NOT NULL,
	"note" text,
	"completed_by_id" integer,
	"completed_at" timestamp with time zone,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exits" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_id" integer NOT NULL,
	"type" text NOT NULL,
	"status" text DEFAULT 'under_review' NOT NULL,
	"requested_by_id" integer,
	"reason" text NOT NULL,
	"comment" text,
	"notice_date" date NOT NULL,
	"notice_days" integer NOT NULL,
	"policy_lwd" date NOT NULL,
	"preferred_lwd" date,
	"last_working_day" date NOT NULL,
	"reviewers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"review_note" text,
	"reviewed_by_id" integer,
	"reviewed_at" timestamp with time zone,
	"rehire" text DEFAULT 'undecided' NOT NULL,
	"survey_required" integer DEFAULT 0 NOT NULL,
	"survey" jsonb,
	"survey_at" timestamp with time zone,
	"prior_status" text DEFAULT 'active' NOT NULL,
	"fnf_status" text DEFAULT 'pending' NOT NULL,
	"fnf_settled_on" date,
	"fnf_note" text,
	"closed_at" timestamp with time zone,
	"closed_by_id" integer,
	"close_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipient_id" integer NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"link" text,
	"ref" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_actor_id_employees_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_tasks" ADD CONSTRAINT "exit_tasks_exit_id_exits_id_fk" FOREIGN KEY ("exit_id") REFERENCES "public"."exits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_tasks" ADD CONSTRAINT "exit_tasks_assignee_id_employees_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exit_tasks" ADD CONSTRAINT "exit_tasks_completed_by_id_employees_id_fk" FOREIGN KEY ("completed_by_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exits" ADD CONSTRAINT "exits_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exits" ADD CONSTRAINT "exits_requested_by_id_employees_id_fk" FOREIGN KEY ("requested_by_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exits" ADD CONSTRAINT "exits_reviewed_by_id_employees_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exits" ADD CONSTRAINT "exits_closed_by_id_employees_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_id_employees_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_ref" ON "activity" USING btree ("ref","at");--> statement-breakpoint
CREATE INDEX "exit_tasks_exit" ON "exit_tasks" USING btree ("exit_id");--> statement-breakpoint
CREATE INDEX "exits_employee" ON "exits" USING btree ("employee_id");--> statement-breakpoint
CREATE INDEX "exits_status" ON "exits" USING btree ("status");--> statement-breakpoint
CREATE INDEX "notifications_recipient" ON "notifications" USING btree ("recipient_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_ref" ON "notifications" USING btree ("ref");--> statement-breakpoint
INSERT INTO "exit_task_templates" ("title", "description", "owner", "days_before", "sort") VALUES
('Hand over work and documents', 'List open work, owners and where files live; walk the manager through it.', 'employee', 3, 1),
('Confirm the handover is complete', 'Check the handover note and reassign open work.', 'manager', 1, 2),
('Return laptop, ID card and other assets', 'Hand everything over to HR or IT on or before the last day.', 'employee', 0, 3),
('Remove access to email and tools', 'Turn off email, Slack, Google Drive, code and other accounts after the last working day.', 'hr', 0, 4),
('Conduct the exit interview', 'Talk through the reasons for leaving and capture feedback.', 'hr', 2, 5),
('Prepare full and final settlement', 'Leave encashment, notice recovery and other dues. Pay within 2 working days of the last day.', 'hr', 0, 6),
('Issue relieving and experience letters', 'Send both letters once the full and final settlement is done.', 'hr', 0, 7);
