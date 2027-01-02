-- The papers HR keeps for each employee, when two of them expire, and how far ahead to say so.
ALTER TABLE "Employee"
  ADD COLUMN "militaryExpiryDate" DATE,
  -- The 13th digit of a national ID is odd for a man: only men need a military certificate.
  ADD COLUMN "male" BOOLEAN GENERATED ALWAYS AS
    (substr("nationalId", 13, 1) IN ('1', '3', '5', '7', '9')) STORED;

CREATE TYPE "EmployeeFileKind" AS ENUM (
  'idCardFront', 'idCardBack', 'birthCertificate', 'militaryCertificate',
  'workPermit', 'insurancePrint', 'proofOfResidence', 'healthCertificate'
);

CREATE TABLE "EmployeeFile" (
  "id" UUID NOT NULL,
  "tenantId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "kind" "EmployeeFileKind" NOT NULL,
  "type" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "content" BYTEA NOT NULL,
  "uploadedBy" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "replacedAt" TIMESTAMP(3),
  CONSTRAINT "EmployeeFile_pkey" PRIMARY KEY ("id")
);
-- Photos and PDFs are compressed already.
ALTER TABLE "EmployeeFile" ALTER COLUMN "content" SET STORAGE EXTERNAL;
CREATE INDEX "EmployeeFile_tenantId_employeeId_kind_idx" ON "EmployeeFile"("tenantId", "employeeId", "kind");
CREATE INDEX "EmployeeFile_uploadedBy_idx" ON "EmployeeFile"("uploadedBy");
-- One current file of each kind.
CREATE UNIQUE INDEX "EmployeeFile_current_key" ON "EmployeeFile"("employeeId", "kind") WHERE "replacedAt" IS NULL;
ALTER TABLE "EmployeeFile"
  ADD CONSTRAINT "EmployeeFile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "EmployeeFile_tenantId_employeeId_fkey" FOREIGN KEY ("tenantId", "employeeId") REFERENCES "Employee"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "EmployeeFile_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DocumentSettings" (
  "tenantId" UUID NOT NULL,
  "expiringDays" INTEGER,
  "updatedBy" UUID NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DocumentSettings_pkey" PRIMARY KEY ("tenantId"),
  CONSTRAINT "DocumentSettings_days_check" CHECK ("expiringDays" > 0)
);
ALTER TABLE "DocumentSettings"
  ADD CONSTRAINT "DocumentSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
