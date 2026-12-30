-- The rules the owner confirmed (2026-12-30): no payroll journals — accounting reviews an approved
-- month, returns it or marks it paid, so the journal, its accounts and the POSTED status go (a
-- posted month is simply approved again, waiting to be paid). Early leave is recorded apart from
-- late arrival, with its own bands; built months keep the days with no punch and with a single
-- punch, for missing-punch flags and perfect attendance by half month.

UPDATE "PayrollRun" SET "status" = 'APPROVED' WHERE "status"::text = 'POSTED';

-- AlterEnum
BEGIN;
CREATE TYPE "PayrollStatus_new" AS ENUM ('DRAFT', 'APPROVED', 'PAID');
ALTER TABLE "PayrollRun" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "PayrollRun" ALTER COLUMN "status" TYPE "PayrollStatus_new" USING ("status"::text::"PayrollStatus_new");
ALTER TYPE "PayrollStatus" RENAME TO "PayrollStatus_old";
ALTER TYPE "PayrollStatus_new" RENAME TO "PayrollStatus";
DROP TYPE "PayrollStatus_old";
ALTER TABLE "PayrollRun" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
COMMIT;

-- DropForeignKey
ALTER TABLE "JournalEntry" DROP CONSTRAINT "JournalEntry_createdBy_fkey";

-- DropForeignKey
ALTER TABLE "JournalLine" DROP CONSTRAINT "JournalLine_accountCode_fkey";

-- DropForeignKey
ALTER TABLE "JournalLine" DROP CONSTRAINT "JournalLine_entryId_fkey";

-- AlterTable
ALTER TABLE "AttendanceMonth" ADD COLUMN     "earlyEntries" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "earlyMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "missingPunchDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "noPunchDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- AlterTable
ALTER TABLE "PayrollRun" DROP COLUMN "postedAt";

-- DropTable
DROP TABLE "JournalEntry";

-- DropTable
DROP TABLE "JournalLine";

-- DropTable
DROP TABLE "LedgerAccount";

-- DropEnum
DROP TYPE "AccountType";

-- DropEnum
DROP TYPE "JournalSource";
