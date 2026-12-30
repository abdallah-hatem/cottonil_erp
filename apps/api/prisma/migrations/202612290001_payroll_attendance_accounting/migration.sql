-- The monthly payroll (owner, 2026-12-29): pay and social insurance on the employee, HR's monthly
-- attendance, penalties with escalating violation rules and incentives with their own rules (both
-- adapted from the school ERP), payroll runs calculated from them with tax and insurance, and the
-- accounting journal the approved months post to.

-- CreateEnum
CREATE TYPE "InsuranceStatus" AS ENUM ('INSURED', 'NOT_INSURED');

-- CreateEnum
CREATE TYPE "PenaltyAction" AS ENUM ('NOTICE', 'WARNING', 'DEDUCT_DAYS', 'SUSPENSION', 'DISMISSAL');

-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('PENDING', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "IncentiveBasis" AS ENUM ('FIXED', 'DAYS', 'PERCENT');

-- CreateEnum
CREATE TYPE "IncentiveTrigger" AS ENUM ('MANUAL', 'PERFECT_ATTENDANCE');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'APPROVED', 'POSTED', 'PAID');

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EXPENSE');

-- CreateEnum
CREATE TYPE "JournalSource" AS ENUM ('PAYROLL_ACCRUAL', 'PAYROLL_PAYMENT');

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "allowances" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "basicSalary" BIGINT,
ADD COLUMN     "insuranceNumber" TEXT,
ADD COLUMN     "insuranceStartDate" DATE,
ADD COLUMN     "insuranceStatus" "InsuranceStatus" NOT NULL DEFAULT 'NOT_INSURED',
ADD COLUMN     "insuredWage" BIGINT;

-- CreateTable
CREATE TABLE "AttendanceMonth" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "month" CHAR(7) NOT NULL,
    "workDays" INTEGER NOT NULL,
    "absentDays" DECIMAL(5,2) NOT NULL,
    "paidLeaveDays" DECIMAL(5,2) NOT NULL,
    "unpaidLeaveDays" DECIMAL(5,2) NOT NULL,
    "lateMinutes" INTEGER NOT NULL,
    "overtimeMinutes" INTEGER NOT NULL,
    "updatedBy" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AttendanceMonth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Violation" (
    "id" UUID NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "note" TEXT,
    "levels" JSONB NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "fold_en" TEXT GENERATED ALWAYS AS (search_fold("nameEn")) STORED,
    "fold_ar" TEXT GENERATED ALWAYS AS (search_fold("nameAr")) STORED,
    "compact_en" TEXT GENERATED ALWAYS AS (replace(search_fold("nameEn"), ' ', '')) STORED,
    "compact_ar" TEXT GENERATED ALWAYS AS (replace(search_fold("nameAr"), ' ', '')) STORED,

    CONSTRAINT "Violation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PenaltyRecord" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "violationId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'PENDING',
    "level" INTEGER NOT NULL,
    "action" "PenaltyAction" NOT NULL,
    "days" DECIMAL(5,2),
    "note" TEXT,
    "cancelReason" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "PenaltyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncentiveType" (
    "id" UUID NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "basis" "IncentiveBasis" NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "trigger" "IncentiveTrigger" NOT NULL DEFAULT 'MANUAL',
    "sortOrder" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "fold_en" TEXT GENERATED ALWAYS AS (search_fold("nameEn")) STORED,
    "fold_ar" TEXT GENERATED ALWAYS AS (search_fold("nameAr")) STORED,
    "compact_en" TEXT GENERATED ALWAYS AS (replace(search_fold("nameEn"), ' ', '')) STORED,
    "compact_ar" TEXT GENERATED ALWAYS AS (replace(search_fold("nameAr"), ' ', '')) STORED,

    CONSTRAINT "IncentiveType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncentiveRecord" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'PENDING',
    "basis" "IncentiveBasis" NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "note" TEXT,
    "cancelReason" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "IncentiveRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthLock" (
    "month" CHAR(7) NOT NULL,
    "lockedBy" UUID NOT NULL,
    "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonthLock_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "PayRuleSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "rules" JSONB NOT NULL,
    "updatedBy" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayRuleSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" UUID NOT NULL,
    "month" CHAR(7) NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "calculatedAt" TIMESTAMP(3) NOT NULL,
    "calculatedBy" UUID NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "postedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "payRules" JSONB NOT NULL,
    "taxRules" JSONB NOT NULL,
    "skipped" JSONB NOT NULL,
    "totals" JSONB NOT NULL,

    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollLine" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "departmentId" UUID NOT NULL,
    "departmentNameEn" TEXT NOT NULL,
    "departmentNameAr" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "basicSalary" BIGINT NOT NULL,
    "allowances" BIGINT NOT NULL,
    "insuranceStatus" "InsuranceStatus" NOT NULL,
    "insuranceNumber" TEXT,
    "gross" BIGINT NOT NULL,
    "employeeInsurance" BIGINT NOT NULL,
    "employerInsurance" BIGINT NOT NULL,
    "incomeTax" BIGINT NOT NULL,
    "martyrFund" BIGINT NOT NULL,
    "otherDeductions" BIGINT NOT NULL,
    "net" BIGINT NOT NULL,
    "amounts" JSONB NOT NULL,
    "details" JSONB NOT NULL,

    CONSTRAINT "PayrollLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollAdjustment" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "rules" JSONB NOT NULL,
    "updatedBy" UUID NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "memo" TEXT NOT NULL,
    "source" "JournalSource" NOT NULL,
    "month" CHAR(7) NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" UUID NOT NULL,
    "entryId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "accountCode" TEXT NOT NULL,
    "debit" BIGINT NOT NULL,
    "credit" BIGINT NOT NULL,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AttendanceMonth_month_idx" ON "AttendanceMonth"("month");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceMonth_employeeId_month_key" ON "AttendanceMonth"("employeeId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "Violation_fold_en_key" ON "Violation"("fold_en");

-- CreateIndex
CREATE UNIQUE INDEX "Violation_fold_ar_key" ON "Violation"("fold_ar");

-- CreateIndex
CREATE INDEX "Violation_sortOrder_nameEn_idx" ON "Violation"("sortOrder", "nameEn");

-- CreateIndex
CREATE INDEX "PenaltyRecord_employeeId_violationId_status_date_idx" ON "PenaltyRecord"("employeeId", "violationId", "status", "date");

-- CreateIndex
CREATE INDEX "PenaltyRecord_date_idx" ON "PenaltyRecord"("date");

-- CreateIndex
CREATE UNIQUE INDEX "IncentiveType_fold_en_key" ON "IncentiveType"("fold_en");

-- CreateIndex
CREATE UNIQUE INDEX "IncentiveType_fold_ar_key" ON "IncentiveType"("fold_ar");

-- CreateIndex
CREATE INDEX "IncentiveType_sortOrder_nameEn_idx" ON "IncentiveType"("sortOrder", "nameEn");

-- CreateIndex
CREATE INDEX "IncentiveRecord_employeeId_date_idx" ON "IncentiveRecord"("employeeId", "date");

-- CreateIndex
CREATE INDEX "IncentiveRecord_date_idx" ON "IncentiveRecord"("date");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_month_key" ON "PayrollRun"("month");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollLine_runId_employeeId_key" ON "PayrollLine"("runId", "employeeId");

-- CreateIndex
CREATE INDEX "PayrollAdjustment_runId_idx" ON "PayrollAdjustment"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_number_key" ON "JournalEntry"("number");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_source_month_key" ON "JournalEntry"("source", "month");

-- CreateIndex
CREATE UNIQUE INDEX "JournalLine_entryId_position_key" ON "JournalLine"("entryId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_insuranceNumber_key" ON "Employee"("insuranceNumber");

-- AddForeignKey
ALTER TABLE "AttendanceMonth" ADD CONSTRAINT "AttendanceMonth_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceMonth" ADD CONSTRAINT "AttendanceMonth_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PenaltyRecord" ADD CONSTRAINT "PenaltyRecord_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PenaltyRecord" ADD CONSTRAINT "PenaltyRecord_violationId_fkey" FOREIGN KEY ("violationId") REFERENCES "Violation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PenaltyRecord" ADD CONSTRAINT "PenaltyRecord_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncentiveRecord" ADD CONSTRAINT "IncentiveRecord_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncentiveRecord" ADD CONSTRAINT "IncentiveRecord_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "IncentiveType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IncentiveRecord" ADD CONSTRAINT "IncentiveRecord_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthLock" ADD CONSTRAINT "MonthLock_lockedBy_fkey" FOREIGN KEY ("lockedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_calculatedBy_fkey" FOREIGN KEY ("calculatedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "PayItemType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountCode_fkey" FOREIGN KEY ("accountCode") REFERENCES "LedgerAccount"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An insured employee has an insurance number, an insured wage and a start date; one who is not
-- insured has none of them. Money is never negative.
ALTER TABLE "Employee"
  ADD CONSTRAINT "Employee_insurance_check" CHECK (
    ("insuranceStatus" = 'INSURED' AND "insuranceNumber" IS NOT NULL AND "insuredWage" IS NOT NULL
      AND "insuranceStartDate" IS NOT NULL)
    OR ("insuranceStatus" = 'NOT_INSURED' AND "insuranceNumber" IS NULL AND "insuredWage" IS NULL
      AND "insuranceStartDate" IS NULL)),
  ADD CONSTRAINT "Employee_insurance_number_check" CHECK ("insuranceNumber" ~ '^[0-9]{6,15}$'),
  ADD CONSTRAINT "Employee_pay_check" CHECK (
    ("basicSalary" IS NULL OR "basicSalary" BETWEEN 1 AND 100000000)
    AND "allowances" BETWEEN 0 AND 100000000
    AND ("insuredWage" IS NULL OR "insuredWage" BETWEEN 1 AND 100000000));

-- Days in quarter steps; leave and absence never exceed the scheduled days.
ALTER TABLE "AttendanceMonth"
  ADD CONSTRAINT "AttendanceMonth_month_check" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "AttendanceMonth_days_check" CHECK (
    "workDays" BETWEEN 0 AND 31
    AND "absentDays" >= 0 AND "paidLeaveDays" >= 0 AND "unpaidLeaveDays" >= 0
    AND "absentDays" * 4 = trunc("absentDays" * 4)
    AND "paidLeaveDays" * 4 = trunc("paidLeaveDays" * 4)
    AND "unpaidLeaveDays" * 4 = trunc("unpaidLeaveDays" * 4)
    AND "absentDays" + "paidLeaveDays" + "unpaidLeaveDays" <= "workDays"
    AND "lateMinutes" BETWEEN 0 AND 44640 AND "overtimeMinutes" BETWEEN 0 AND 44640);

ALTER TABLE "Violation"
  ADD CONSTRAINT "Violation_fold_en_check" CHECK ("fold_en" <> ''),
  ADD CONSTRAINT "Violation_fold_ar_check" CHECK ("fold_ar" <> '');
ALTER TABLE "IncentiveType"
  ADD CONSTRAINT "IncentiveType_fold_en_check" CHECK ("fold_en" <> ''),
  ADD CONSTRAINT "IncentiveType_fold_ar_check" CHECK ("fold_ar" <> ''),
  ADD CONSTRAINT "IncentiveType_value_check" CHECK ("value" > 0);

ALTER TABLE "PayrollRun"
  ADD CONSTRAINT "PayrollRun_month_check" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "PayrollAdjustment"
  ADD CONSTRAINT "PayrollAdjustment_amount_check" CHECK ("amount" BETWEEN 1 AND 9007199254740991);
ALTER TABLE "JournalLine"
  ADD CONSTRAINT "JournalLine_amount_check" CHECK (
    "debit" >= 0 AND "credit" >= 0 AND ("debit" = 0) <> ("credit" = 0));

-- The ledger accounts payroll posts to (PAYROLL_ACCOUNTS in packages/shared/src/payroll.ts).
INSERT INTO "LedgerAccount" ("code", "nameEn", "nameAr", "type") VALUES
  ('1110', 'Bank', 'البنك', 'ASSET'),
  ('2110', 'Salaries payable', 'رواتب مستحقة', 'LIABILITY'),
  ('2120', 'Social insurance payable', 'تأمينات اجتماعية مستحقة', 'LIABILITY'),
  ('2130', 'Salary tax payable', 'ضريبة كسب العمل المستحقة', 'LIABILITY'),
  ('2140', 'Martyrs'' fund payable', 'صندوق الشهداء المستحق', 'LIABILITY'),
  ('2150', 'Other payroll deductions payable', 'استقطاعات رواتب أخرى مستحقة', 'LIABILITY'),
  ('5100', 'Salaries and wages', 'الرواتب والأجور', 'EXPENSE'),
  ('5110', 'Company social insurance', 'حصة الشركة في التأمينات', 'EXPENSE');
