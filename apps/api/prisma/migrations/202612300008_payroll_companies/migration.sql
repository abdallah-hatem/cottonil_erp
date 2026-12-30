-- Payroll belongs to a company (§5), like every other table: each payroll, attendance, penalty,
-- incentive, level and machine table gets its tenantId, every row pointing at another row points at
-- one of its own company (composite foreign keys), and the names, numbers and months that were
-- unique are unique per company. A ZK machine's serial number stays unique across companies: the
-- machine names itself by it alone, and its punches belong to its company.
--
-- Rows already here belong to the company of what they point at; the rest to the default company.


ALTER TABLE "Employee" DROP CONSTRAINT "Employee_levelId_fkey";

ALTER TABLE "AttendanceMonth" DROP CONSTRAINT "AttendanceMonth_employeeId_fkey";

ALTER TABLE "LevelPenaltyScale" DROP CONSTRAINT "LevelPenaltyScale_levelId_fkey";

ALTER TABLE "LevelPenaltyScale" DROP CONSTRAINT "LevelPenaltyScale_violationId_fkey";

ALTER TABLE "LevelIncentiveValue" DROP CONSTRAINT "LevelIncentiveValue_levelId_fkey";

ALTER TABLE "LevelIncentiveValue" DROP CONSTRAINT "LevelIncentiveValue_typeId_fkey";

ALTER TABLE "PenaltyRecord" DROP CONSTRAINT "PenaltyRecord_employeeId_fkey";

ALTER TABLE "PenaltyRecord" DROP CONSTRAINT "PenaltyRecord_violationId_fkey";

ALTER TABLE "IncentiveRecord" DROP CONSTRAINT "IncentiveRecord_employeeId_fkey";

ALTER TABLE "IncentiveRecord" DROP CONSTRAINT "IncentiveRecord_typeId_fkey";

ALTER TABLE "PayrollLine" DROP CONSTRAINT "PayrollLine_runId_fkey";

ALTER TABLE "PayrollLine" DROP CONSTRAINT "PayrollLine_employeeId_fkey";

ALTER TABLE "PayrollAdjustment" DROP CONSTRAINT "PayrollAdjustment_runId_fkey";

ALTER TABLE "PayrollAdjustment" DROP CONSTRAINT "PayrollAdjustment_employeeId_fkey";

ALTER TABLE "PayrollAdjustment" DROP CONSTRAINT "PayrollAdjustment_typeId_fkey";

DROP INDEX "Employee_insuranceNumber_key";
DROP INDEX "Employee_fingerprintId_key";
DROP INDEX "Employee_levelId_idx";
DROP INDEX "AttendanceMonth_month_idx";
DROP INDEX "EmployeeLevel_fold_en_key";
DROP INDEX "EmployeeLevel_fold_ar_key";
DROP INDEX "EmployeeLevel_sortOrder_nameEn_idx";
DROP INDEX "Violation_fold_en_key";
DROP INDEX "Violation_fold_ar_key";
DROP INDEX "Violation_sortOrder_nameEn_idx";
DROP INDEX "PenaltyRecord_date_idx";
DROP INDEX "IncentiveType_fold_en_key";
DROP INDEX "IncentiveType_fold_ar_key";
DROP INDEX "IncentiveType_sortOrder_nameEn_idx";
DROP INDEX "IncentiveRecord_date_idx";
DROP INDEX "Punch_at_idx";
DROP INDEX "Punch_pin_at_key";
DROP INDEX "PayrollRun_month_key";
DROP INDEX "PayrollAdjustment_runId_idx";

-- The column, with the default company as its value for now.
ALTER TABLE "EmployeeLevel" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Violation" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "IncentiveType" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "AttendanceDevice" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Punch" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "MonthLock" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "PayRuleSettings" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "TaxSettings" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "PayrollRun" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "AttendanceMonth" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "PenaltyRecord" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "IncentiveRecord" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "LevelPenaltyScale" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "LevelIncentiveValue" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "PayrollLine" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "PayrollAdjustment" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';

-- What points at an employee, level or run takes its company.
UPDATE "AttendanceMonth" r SET "tenantId" = e."tenantId" FROM "Employee" e WHERE e."id" = r."employeeId";
UPDATE "PenaltyRecord" r SET "tenantId" = e."tenantId" FROM "Employee" e WHERE e."id" = r."employeeId";
UPDATE "IncentiveRecord" r SET "tenantId" = e."tenantId" FROM "Employee" e WHERE e."id" = r."employeeId";
UPDATE "LevelPenaltyScale" r SET "tenantId" = l."tenantId" FROM "EmployeeLevel" l WHERE l."id" = r."levelId";
UPDATE "LevelIncentiveValue" r SET "tenantId" = l."tenantId" FROM "EmployeeLevel" l WHERE l."id" = r."levelId";
UPDATE "PayrollLine" r SET "tenantId" = p."tenantId" FROM "PayrollRun" p WHERE p."id" = r."runId";
UPDATE "PayrollAdjustment" r SET "tenantId" = p."tenantId" FROM "PayrollRun" p WHERE p."id" = r."runId";

-- From here on every insert names its company.
ALTER TABLE "EmployeeLevel" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "Violation" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "IncentiveType" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "AttendanceDevice" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "Punch" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "MonthLock" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "PayRuleSettings" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "TaxSettings" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "PayrollRun" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "AttendanceMonth" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "PenaltyRecord" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "IncentiveRecord" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "LevelPenaltyScale" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "LevelIncentiveValue" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "PayrollLine" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "PayrollAdjustment" ALTER COLUMN "tenantId" DROP DEFAULT;

-- A month is locked per company; the rules are one row per company.
ALTER TABLE "MonthLock" DROP CONSTRAINT "MonthLock_pkey",
ADD CONSTRAINT "MonthLock_pkey" PRIMARY KEY ("tenantId", "month");
ALTER TABLE "PayRuleSettings" DROP CONSTRAINT "PayRuleSettings_pkey",
DROP COLUMN "id",
ADD CONSTRAINT "PayRuleSettings_pkey" PRIMARY KEY ("tenantId");
ALTER TABLE "TaxSettings" DROP CONSTRAINT "TaxSettings_pkey",
DROP COLUMN "id",
ADD CONSTRAINT "TaxSettings_pkey" PRIMARY KEY ("tenantId");

CREATE INDEX "Employee_tenantId_levelId_idx" ON "Employee"("tenantId", "levelId");
CREATE UNIQUE INDEX "Employee_tenantId_id_key" ON "Employee"("tenantId", "id");
CREATE UNIQUE INDEX "Employee_tenantId_insuranceNumber_key" ON "Employee"("tenantId", "insuranceNumber");
CREATE UNIQUE INDEX "Employee_tenantId_fingerprintId_key" ON "Employee"("tenantId", "fingerprintId");
CREATE UNIQUE INDEX "PayItemType_tenantId_id_key" ON "PayItemType"("tenantId", "id");
CREATE INDEX "AttendanceMonth_tenantId_month_idx" ON "AttendanceMonth"("tenantId", "month");
CREATE INDEX "EmployeeLevel_tenantId_sortOrder_nameEn_idx" ON "EmployeeLevel"("tenantId", "sortOrder", "nameEn");
CREATE UNIQUE INDEX "EmployeeLevel_tenantId_id_key" ON "EmployeeLevel"("tenantId", "id");
CREATE UNIQUE INDEX "EmployeeLevel_tenantId_fold_en_key" ON "EmployeeLevel"("tenantId", "fold_en");
CREATE UNIQUE INDEX "EmployeeLevel_tenantId_fold_ar_key" ON "EmployeeLevel"("tenantId", "fold_ar");
CREATE INDEX "LevelPenaltyScale_tenantId_idx" ON "LevelPenaltyScale"("tenantId");
CREATE INDEX "LevelIncentiveValue_tenantId_idx" ON "LevelIncentiveValue"("tenantId");
CREATE INDEX "Violation_tenantId_sortOrder_nameEn_idx" ON "Violation"("tenantId", "sortOrder", "nameEn");
CREATE UNIQUE INDEX "Violation_tenantId_id_key" ON "Violation"("tenantId", "id");
CREATE UNIQUE INDEX "Violation_tenantId_fold_en_key" ON "Violation"("tenantId", "fold_en");
CREATE UNIQUE INDEX "Violation_tenantId_fold_ar_key" ON "Violation"("tenantId", "fold_ar");
CREATE INDEX "PenaltyRecord_tenantId_date_idx" ON "PenaltyRecord"("tenantId", "date");
CREATE INDEX "IncentiveType_tenantId_sortOrder_nameEn_idx" ON "IncentiveType"("tenantId", "sortOrder", "nameEn");
CREATE UNIQUE INDEX "IncentiveType_tenantId_id_key" ON "IncentiveType"("tenantId", "id");
CREATE UNIQUE INDEX "IncentiveType_tenantId_fold_en_key" ON "IncentiveType"("tenantId", "fold_en");
CREATE UNIQUE INDEX "IncentiveType_tenantId_fold_ar_key" ON "IncentiveType"("tenantId", "fold_ar");
CREATE INDEX "IncentiveRecord_tenantId_date_idx" ON "IncentiveRecord"("tenantId", "date");
CREATE INDEX "AttendanceDevice_tenantId_idx" ON "AttendanceDevice"("tenantId");
CREATE INDEX "Punch_tenantId_at_idx" ON "Punch"("tenantId", "at");
CREATE UNIQUE INDEX "Punch_tenantId_pin_at_key" ON "Punch"("tenantId", "pin", "at");
CREATE UNIQUE INDEX "PayrollRun_tenantId_id_key" ON "PayrollRun"("tenantId", "id");
CREATE UNIQUE INDEX "PayrollRun_tenantId_month_key" ON "PayrollRun"("tenantId", "month");
CREATE INDEX "PayrollLine_tenantId_idx" ON "PayrollLine"("tenantId");
CREATE INDEX "PayrollAdjustment_tenantId_runId_idx" ON "PayrollAdjustment"("tenantId", "runId");

ALTER TABLE "Employee" ADD CONSTRAINT "Employee_tenantId_levelId_fkey" FOREIGN KEY ("tenantId", "levelId") REFERENCES "EmployeeLevel"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceMonth" ADD CONSTRAINT "AttendanceMonth_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceMonth" ADD CONSTRAINT "AttendanceMonth_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeeLevel" ADD CONSTRAINT "EmployeeLevel_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LevelPenaltyScale" ADD CONSTRAINT "LevelPenaltyScale_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LevelPenaltyScale" ADD CONSTRAINT "LevelPenaltyScale_tenantId_levelId_fkey" FOREIGN KEY ("tenantId", "levelId") REFERENCES "EmployeeLevel"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LevelPenaltyScale" ADD CONSTRAINT "LevelPenaltyScale_tenantId_violationId_fkey" FOREIGN KEY ("tenantId", "violationId") REFERENCES "Violation"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LevelIncentiveValue" ADD CONSTRAINT "LevelIncentiveValue_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LevelIncentiveValue" ADD CONSTRAINT "LevelIncentiveValue_tenantId_levelId_fkey" FOREIGN KEY ("tenantId", "levelId") REFERENCES "EmployeeLevel"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LevelIncentiveValue" ADD CONSTRAINT "LevelIncentiveValue_tenantId_typeId_fkey" FOREIGN KEY ("tenantId", "typeId") REFERENCES "IncentiveType"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Violation" ADD CONSTRAINT "Violation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PenaltyRecord" ADD CONSTRAINT "PenaltyRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PenaltyRecord" ADD CONSTRAINT "PenaltyRecord_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PenaltyRecord" ADD CONSTRAINT "PenaltyRecord_tenantId_violationId_fkey" FOREIGN KEY ("tenantId", "violationId") REFERENCES "Violation"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IncentiveType" ADD CONSTRAINT "IncentiveType_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IncentiveRecord" ADD CONSTRAINT "IncentiveRecord_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IncentiveRecord" ADD CONSTRAINT "IncentiveRecord_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "IncentiveRecord" ADD CONSTRAINT "IncentiveRecord_tenantId_typeId_fkey" FOREIGN KEY ("tenantId", "typeId") REFERENCES "IncentiveType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceDevice" ADD CONSTRAINT "AttendanceDevice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Punch" ADD CONSTRAINT "Punch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MonthLock" ADD CONSTRAINT "MonthLock_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayRuleSettings" ADD CONSTRAINT "PayRuleSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_tenantId_runId_fkey" FOREIGN KEY ("tenantId", "runId") REFERENCES "PayrollRun"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_tenantId_runId_fkey" FOREIGN KEY ("tenantId", "runId") REFERENCES "PayrollRun"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollAdjustment" ADD CONSTRAINT "PayrollAdjustment_tenantId_typeId_fkey" FOREIGN KEY ("tenantId", "typeId") REFERENCES "PayItemType"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TaxSettings" ADD CONSTRAINT "TaxSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
