-- Unpaid Leave: unlimited, applied like any other leave type, deducted from salary.
INSERT INTO "leave_types" ("code", "name", "paid", "accrual", "quota", "sandwich", "allow_half_day", "requires_approval", "policy", "sort", "active")
VALUES ('UL', 'Unpaid Leave', 0, 'unlimited', '0', 1, 1, 0, 'Leave without pay, with no upper limit. Use it once your paid leave balances are used up. Unpaid days are deducted from salary.', 4, 1)
ON CONFLICT ("code") DO UPDATE SET "active" = 1;
