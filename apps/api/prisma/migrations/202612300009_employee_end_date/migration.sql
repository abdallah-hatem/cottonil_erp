-- An employee's last working day: attendance and payroll leave them out from the next month.
ALTER TABLE "Employee"
  ADD COLUMN "endDate" DATE,
  ADD CONSTRAINT "Employee_end_date_check" CHECK ("endDate" >= "startDate");
