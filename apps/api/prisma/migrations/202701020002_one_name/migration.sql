-- One name per department, level, violation, incentive, pay item type and company, shown in both
-- languages (owner, 2027-01-02). The Arabic name stays; the English one is removed.

ALTER TABLE "Tenant"
  DROP COLUMN "fold_en", DROP COLUMN "fold_ar", DROP COLUMN "compact_en", DROP COLUMN "compact_ar";
ALTER TABLE "Tenant" DROP COLUMN "nameEn";
ALTER TABLE "Tenant" RENAME COLUMN "nameAr" TO "name";
ALTER TABLE "Tenant"
  ADD COLUMN "fold" TEXT GENERATED ALWAYS AS (search_fold("name")) STORED,
  ADD COLUMN "compact" TEXT GENERATED ALWAYS AS (replace(search_fold("name"), ' ', '')) STORED;
CREATE UNIQUE INDEX "Tenant_fold_key" ON "Tenant"("fold");

ALTER TABLE "Department"
  DROP COLUMN "fold_en", DROP COLUMN "fold_ar", DROP COLUMN "compact_en", DROP COLUMN "compact_ar";
ALTER TABLE "Department" DROP COLUMN "nameEn";
ALTER TABLE "Department" RENAME COLUMN "nameAr" TO "name";
ALTER TABLE "Department"
  ADD COLUMN "fold" TEXT GENERATED ALWAYS AS (search_fold("name")) STORED,
  ADD COLUMN "compact" TEXT GENERATED ALWAYS AS (replace(search_fold("name"), ' ', '')) STORED;
CREATE UNIQUE INDEX "Department_tenantId_fold_key" ON "Department"("tenantId", "fold");
CREATE INDEX "Department_tenantId_sortOrder_name_idx" ON "Department"("tenantId", "sortOrder", "name");

ALTER TABLE "PayItemType"
  DROP COLUMN "fold_en", DROP COLUMN "fold_ar", DROP COLUMN "compact_en", DROP COLUMN "compact_ar";
ALTER TABLE "PayItemType" DROP COLUMN "nameEn";
ALTER TABLE "PayItemType" RENAME COLUMN "nameAr" TO "name";
ALTER TABLE "PayItemType"
  ADD COLUMN "fold" TEXT GENERATED ALWAYS AS (search_fold("name")) STORED,
  ADD COLUMN "compact" TEXT GENERATED ALWAYS AS (replace(search_fold("name"), ' ', '')) STORED;
CREATE UNIQUE INDEX "PayItemType_tenantId_kind_fold_key" ON "PayItemType"("tenantId", "kind", "fold");
CREATE INDEX "PayItemType_tenantId_sortOrder_name_idx" ON "PayItemType"("tenantId", "sortOrder", "name");

ALTER TABLE "EmployeeLevel"
  DROP COLUMN "fold_en", DROP COLUMN "fold_ar", DROP COLUMN "compact_en", DROP COLUMN "compact_ar";
ALTER TABLE "EmployeeLevel" DROP COLUMN "nameEn";
ALTER TABLE "EmployeeLevel" RENAME COLUMN "nameAr" TO "name";
ALTER TABLE "EmployeeLevel"
  ADD COLUMN "fold" TEXT GENERATED ALWAYS AS (search_fold("name")) STORED,
  ADD COLUMN "compact" TEXT GENERATED ALWAYS AS (replace(search_fold("name"), ' ', '')) STORED;
CREATE UNIQUE INDEX "EmployeeLevel_tenantId_fold_key" ON "EmployeeLevel"("tenantId", "fold");
CREATE INDEX "EmployeeLevel_tenantId_sortOrder_name_idx" ON "EmployeeLevel"("tenantId", "sortOrder", "name");

ALTER TABLE "Violation"
  DROP COLUMN "fold_en", DROP COLUMN "fold_ar", DROP COLUMN "compact_en", DROP COLUMN "compact_ar";
ALTER TABLE "Violation" DROP COLUMN "nameEn";
ALTER TABLE "Violation" RENAME COLUMN "nameAr" TO "name";
ALTER TABLE "Violation"
  ADD COLUMN "fold" TEXT GENERATED ALWAYS AS (search_fold("name")) STORED,
  ADD COLUMN "compact" TEXT GENERATED ALWAYS AS (replace(search_fold("name"), ' ', '')) STORED;
CREATE UNIQUE INDEX "Violation_tenantId_fold_key" ON "Violation"("tenantId", "fold");
CREATE INDEX "Violation_tenantId_sortOrder_name_idx" ON "Violation"("tenantId", "sortOrder", "name");

ALTER TABLE "IncentiveType"
  DROP COLUMN "fold_en", DROP COLUMN "fold_ar", DROP COLUMN "compact_en", DROP COLUMN "compact_ar";
ALTER TABLE "IncentiveType" DROP COLUMN "nameEn";
ALTER TABLE "IncentiveType" RENAME COLUMN "nameAr" TO "name";
ALTER TABLE "IncentiveType"
  ADD COLUMN "fold" TEXT GENERATED ALWAYS AS (search_fold("name")) STORED,
  ADD COLUMN "compact" TEXT GENERATED ALWAYS AS (replace(search_fold("name"), ' ', '')) STORED;
CREATE UNIQUE INDEX "IncentiveType_tenantId_fold_key" ON "IncentiveType"("tenantId", "fold");
CREATE INDEX "IncentiveType_tenantId_sortOrder_name_idx" ON "IncentiveType"("tenantId", "sortOrder", "name");

-- What a payroll run keeps of those names.
ALTER TABLE "PayrollLine" DROP COLUMN "departmentNameEn", DROP COLUMN "levelNameEn";
ALTER TABLE "PayrollLine" RENAME COLUMN "departmentNameAr" TO "departmentName";
ALTER TABLE "PayrollLine" RENAME COLUMN "levelNameAr" TO "levelName";

-- Payslip items carry one name; which half of the month a perfect-attendance incentive is for
-- leaves the name for `half`, worded by the screen.
CREATE FUNCTION pg_temp.one_name(items jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT COALESCE(jsonb_agg(
    CASE
      WHEN NOT item ? 'nameAr' THEN item
      WHEN item->>'nameAr' LIKE '% (من 1 إلى 15)' AND item->>'nameEn' LIKE '% (1st–15th)'
        THEN item - 'nameEn' - 'nameAr' ||
          jsonb_build_object('name', left(item->>'nameAr', -length(' (من 1 إلى 15)')), 'half', 0)
      WHEN item->>'nameAr' LIKE '% (من 16 حتى آخر الشهر)' AND item->>'nameEn' LIKE '% (16th–end)'
        THEN item - 'nameEn' - 'nameAr' ||
          jsonb_build_object('name', left(item->>'nameAr', -length(' (من 16 حتى آخر الشهر)')), 'half', 1)
      ELSE item - 'nameEn' - 'nameAr' || jsonb_build_object('name', item->'nameAr')
    END ORDER BY position), '[]'::jsonb)
  FROM jsonb_array_elements(items) WITH ORDINALITY AS list(item, position)
$$;
UPDATE "PayrollLine" SET "details" = "details"
  || CASE WHEN "details" ? 'penalties' THEN jsonb_build_object('penalties', pg_temp.one_name("details"->'penalties')) ELSE '{}' END
  || CASE WHEN "details" ? 'incentives' THEN jsonb_build_object('incentives', pg_temp.one_name("details"->'incentives')) ELSE '{}' END
  || CASE WHEN "details" ? 'adjustments' THEN jsonb_build_object('adjustments', pg_temp.one_name("details"->'adjustments')) ELSE '{}' END;
UPDATE "PayrollRun" SET "levelRules" = pg_temp.one_name("levelRules") WHERE jsonb_typeof("levelRules") = 'array';
