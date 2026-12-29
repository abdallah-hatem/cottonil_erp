-- Multi-tenancy: every table belongs to a tenant (a company). Rows already here belong to the
-- default tenant below. Children reference their parents by (tenantId, id), so the database itself
-- refuses an employee in one tenant pointing at another tenant's department or user.

CREATE TABLE "Tenant" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- The default tenant: owns every existing row. The seed uses the same id.
INSERT INTO "Tenant" ("id", "name", "slug")
VALUES ('00000000-0000-4000-8000-000000000001', 'Cottonil', 'cottonil');

-- Add the column with the default tenant as its value, then drop the default: from here on every
-- insert names its tenant.
ALTER TABLE "User" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Session" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Scan" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Employee" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Department" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "PayItemType" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
ALTER TABLE "Audit" ADD COLUMN "tenantId" UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';

ALTER TABLE "User" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "Session" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "Scan" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "Employee" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "Department" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "PayItemType" ALTER COLUMN "tenantId" DROP DEFAULT;
ALTER TABLE "Audit" ALTER COLUMN "tenantId" DROP DEFAULT;

-- The targets of the composite foreign keys.
CREATE UNIQUE INDEX "User_tenantId_id_key" ON "User"("tenantId", "id");
CREATE UNIQUE INDEX "Department_tenantId_id_key" ON "Department"("tenantId", "id");

-- Uniqueness is per tenant now.
DROP INDEX "Employee_nationalId_key";
CREATE UNIQUE INDEX "Employee_tenantId_nationalId_key" ON "Employee"("tenantId", "nationalId");
DROP INDEX "Department_fold_en_key";
DROP INDEX "Department_fold_ar_key";
CREATE UNIQUE INDEX "Department_tenantId_fold_en_key" ON "Department"("tenantId", "fold_en");
CREATE UNIQUE INDEX "Department_tenantId_fold_ar_key" ON "Department"("tenantId", "fold_ar");
DROP INDEX "PayItemType_kind_fold_en_key";
DROP INDEX "PayItemType_kind_fold_ar_key";
CREATE UNIQUE INDEX "PayItemType_tenantId_kind_fold_en_key" ON "PayItemType"("tenantId", "kind", "fold_en");
CREATE UNIQUE INDEX "PayItemType_tenantId_kind_fold_ar_key" ON "PayItemType"("tenantId", "kind", "fold_ar");

-- Every lookup starts with the tenant.
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");
CREATE INDEX "Session_tenantId_userId_idx" ON "Session"("tenantId", "userId");
CREATE INDEX "Scan_tenantId_userId_idx" ON "Scan"("tenantId", "userId");
DROP INDEX "Employee_departmentId_idx";
CREATE INDEX "Employee_tenantId_departmentId_idx" ON "Employee"("tenantId", "departmentId");
CREATE INDEX "Employee_tenantId_createdBy_idx" ON "Employee"("tenantId", "createdBy");
DROP INDEX "Employee_code_number_idx";
CREATE INDEX "Employee_tenantId_code_number_idx" ON "Employee"("tenantId", "code_number");
DROP INDEX "Department_sortOrder_nameEn_idx";
CREATE INDEX "Department_tenantId_sortOrder_nameEn_idx" ON "Department"("tenantId", "sortOrder", "nameEn");
DROP INDEX "PayItemType_sortOrder_nameEn_idx";
CREATE INDEX "PayItemType_tenantId_sortOrder_nameEn_idx" ON "PayItemType"("tenantId", "sortOrder", "nameEn");
DROP INDEX "Audit_recordId_createdAt_idx";
CREATE INDEX "Audit_tenantId_recordId_createdAt_idx" ON "Audit"("tenantId", "recordId", "createdAt");
CREATE INDEX "Audit_tenantId_userId_idx" ON "Audit"("tenantId", "userId");

-- Each table belongs to its tenant.
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Session" ADD CONSTRAINT "Session_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Department" ADD CONSTRAINT "Department_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayItemType" ADD CONSTRAINT "PayItemType_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Parents within the same tenant: replace the single-column foreign keys.
ALTER TABLE "Session" DROP CONSTRAINT "Session_userId_fkey";
ALTER TABLE "Session" ADD CONSTRAINT "Session_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Scan" DROP CONSTRAINT "Scan_userId_fkey";
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Employee" DROP CONSTRAINT "Employee_departmentId_fkey";
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_tenantId_departmentId_fkey" FOREIGN KEY ("tenantId", "departmentId") REFERENCES "Department"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Employee" DROP CONSTRAINT "Employee_createdBy_fkey";
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_tenantId_createdBy_fkey" FOREIGN KEY ("tenantId", "createdBy") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Audit" DROP CONSTRAINT "Audit_userId_fkey";
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_tenantId_userId_fkey" FOREIGN KEY ("tenantId", "userId") REFERENCES "User"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
