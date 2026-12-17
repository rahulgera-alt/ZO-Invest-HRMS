CREATE TABLE "form_responses" (
	"id" serial PRIMARY KEY NOT NULL,
	"form" text NOT NULL,
	"employee_id" integer,
	"data" jsonb NOT NULL,
	"file_id" integer,
	"status" text DEFAULT 'new' NOT NULL,
	"reply" text,
	"resolved_by_id" integer,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_responses" ADD CONSTRAINT "form_responses_resolved_by_id_employees_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "form_responses_form" ON "form_responses" USING btree ("form","created_at");