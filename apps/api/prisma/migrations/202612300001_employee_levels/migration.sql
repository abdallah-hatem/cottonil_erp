-- Employee levels (owner, 2026-12-30): each employee is set to a level, and each level has its own
-- rules — attendance (day divisor, absence rate, lateness steps, overtime, repetition window), the
-- penalty for each violation and the value of each incentive. What a level leaves unset follows the
-- company's default rules. Payroll lines keep a snapshot of the level they were calculated at.

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "levelId" UUID;

-- AlterTable
ALTER TABLE "PayrollRun" ADD COLUMN "levelRules" JSONB;

-- AlterTable
ALTER TABLE "PayrollLine" ADD COLUMN     "levelId" UUID,
ADD COLUMN     "levelNameAr" TEXT,
ADD COLUMN     "levelNameEn" TEXT;

-- CreateTable
CREATE TABLE "EmployeeLevel" (
    "id" UUID NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "payRules" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "fold_en" TEXT GENERATED ALWAYS AS (search_fold("nameEn")) STORED,
    "fold_ar" TEXT GENERATED ALWAYS AS (search_fold("nameAr")) STORED,
    "compact_en" TEXT GENERATED ALWAYS AS (replace(search_fold("nameEn"), ' ', '')) STORED,
    "compact_ar" TEXT GENERATED ALWAYS AS (replace(search_fold("nameAr"), ' ', '')) STORED,

    CONSTRAINT "EmployeeLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LevelPenaltyScale" (
    "levelId" UUID NOT NULL,
    "violationId" UUID NOT NULL,
    "levels" JSONB NOT NULL,

    CONSTRAINT "LevelPenaltyScale_pkey" PRIMARY KEY ("levelId","violationId")
);

-- CreateTable
CREATE TABLE "LevelIncentiveValue" (
    "levelId" UUID NOT NULL,
    "typeId" UUID NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "LevelIncentiveValue_pkey" PRIMARY KEY ("levelId","typeId")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeLevel_fold_en_key" ON "EmployeeLevel"("fold_en");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeLevel_fold_ar_key" ON "EmployeeLevel"("fold_ar");

-- CreateIndex
CREATE INDEX "EmployeeLevel_sortOrder_nameEn_idx" ON "EmployeeLevel"("sortOrder", "nameEn");

-- CreateIndex
CREATE INDEX "Employee_levelId_idx" ON "Employee"("levelId");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "EmployeeLevel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LevelPenaltyScale" ADD CONSTRAINT "LevelPenaltyScale_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "EmployeeLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LevelPenaltyScale" ADD CONSTRAINT "LevelPenaltyScale_violationId_fkey" FOREIGN KEY ("violationId") REFERENCES "Violation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LevelIncentiveValue" ADD CONSTRAINT "LevelIncentiveValue_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "EmployeeLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LevelIncentiveValue" ADD CONSTRAINT "LevelIncentiveValue_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "IncentiveType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EmployeeLevel"
  ADD CONSTRAINT "EmployeeLevel_fold_en_check" CHECK ("fold_en" <> ''),
  ADD CONSTRAINT "EmployeeLevel_fold_ar_check" CHECK ("fold_ar" <> '');
ALTER TABLE "LevelIncentiveValue"
  ADD CONSTRAINT "LevelIncentiveValue_value_check" CHECK ("value" > 0);
