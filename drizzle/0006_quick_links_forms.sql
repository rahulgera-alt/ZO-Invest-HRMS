-- Quick Links: "Employee Referral" becomes the Feedback Box; the Finance helpdesk opens the HRMS form.
UPDATE "quick_links" SET "title" = 'Feedback Box', "kind" = 'link', "url" = '/forms/feedback', "file_id" = NULL WHERE "title" = 'Employee Referral';--> statement-breakpoint
UPDATE "quick_links" SET "kind" = 'link', "url" = '/forms/finance', "file_id" = NULL WHERE "title" = 'Finance Queries Helpdesk';
