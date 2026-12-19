-- DIR-007: spending can be tagged by department so budget use is not by category only.
ALTER TABLE "Expense" ADD COLUMN "department" TEXT;
CREATE INDEX "Expense_department_incurredAt_idx" ON "Expense"("department", "incurredAt");
