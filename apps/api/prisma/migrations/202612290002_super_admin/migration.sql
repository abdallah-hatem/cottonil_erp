-- Super admins (§5): one login that works in every company, and the companies and users they keep.

-- A company has a name in each language, unique after the search fold like a department's.
ALTER TABLE "Tenant" RENAME COLUMN "name" TO "nameEn";
ALTER TABLE "Tenant" ADD COLUMN "nameAr" TEXT;
UPDATE "Tenant" SET "nameAr" = CASE
  WHEN "id" = '00000000-0000-4000-8000-000000000001' THEN 'قطونيل'
  ELSE "nameEn"
END;
ALTER TABLE "Tenant" ALTER COLUMN "nameAr" SET NOT NULL;
-- Nothing ever read the slug.
DROP INDEX "Tenant_slug_key";
ALTER TABLE "Tenant" DROP COLUMN "slug";
ALTER TABLE "Tenant"
  ADD COLUMN "fold_en" TEXT GENERATED ALWAYS AS (search_fold("nameEn")) STORED,
  ADD COLUMN "fold_ar" TEXT GENERATED ALWAYS AS (search_fold("nameAr")) STORED,
  ADD COLUMN "compact_en" TEXT GENERATED ALWAYS AS (replace(search_fold("nameEn"), ' ', '')) STORED,
  ADD COLUMN "compact_ar" TEXT GENERATED ALWAYS AS (replace(search_fold("nameAr"), ' ', '')) STORED;
CREATE UNIQUE INDEX "Tenant_fold_en_key" ON "Tenant"("fold_en");
CREATE UNIQUE INDEX "Tenant_fold_ar_key" ON "Tenant"("fold_ar");

ALTER TABLE "User"
  ADD COLUMN "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "fold_name" TEXT GENERATED ALWAYS AS (search_fold("displayName")) STORED;

-- A super admin acts in companies they do not belong to, so a row names its user by id alone.
-- An employee's department keeps the composite key: it is always the employee's own company's.
ALTER TABLE "Session" DROP CONSTRAINT "Session_tenantId_userId_fkey";
ALTER TABLE "Scan" DROP CONSTRAINT "Scan_tenantId_userId_fkey";
ALTER TABLE "Employee" DROP CONSTRAINT "Employee_tenantId_createdBy_fkey";
ALTER TABLE "Audit" DROP CONSTRAINT "Audit_tenantId_userId_fkey";
DROP INDEX "User_tenantId_id_key";
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX "Session_tenantId_userId_idx";
CREATE INDEX "Session_tenantId_idx" ON "Session"("tenantId");
CREATE INDEX "Session_userId_idx" ON "Session"("userId");
DROP INDEX "Scan_tenantId_userId_idx";
CREATE INDEX "Scan_tenantId_idx" ON "Scan"("tenantId");
CREATE INDEX "Scan_userId_idx" ON "Scan"("userId");
DROP INDEX "Employee_tenantId_createdBy_idx";
CREATE INDEX "Employee_createdBy_idx" ON "Employee"("createdBy");
DROP INDEX "Audit_tenantId_userId_idx";
CREATE INDEX "Audit_userId_idx" ON "Audit"("userId");

-- A retried hire is looked up in its own company, never answered with another company's employee.
DROP INDEX "Employee_createdBy_requestKey_key";
CREATE UNIQUE INDEX "Employee_tenantId_createdBy_requestKey_key" ON "Employee"("tenantId", "createdBy", "requestKey");
