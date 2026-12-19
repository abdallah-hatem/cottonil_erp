-- Departments become a list HR maintains (§4, owner 2026-12-19), ported from the school ERP's
-- lookup lists. An employee points at a department instead of holding typed text, so a rename shows
-- on every employee at once.

CREATE TABLE "Department" (
    "id" UUID NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    -- search_fold (202612170001_search_fold) of each name, kept by the database. Two names clash when
    -- their folds are equal (case, marks, Arabic letter variants, spaces), per language, shown or
    -- hidden. The directory's department filter compares against these too.
    "fold_en" TEXT GENERATED ALWAYS AS (search_fold("nameEn")) STORED,
    "fold_ar" TEXT GENERATED ALWAYS AS (search_fold("nameAr")) STORED,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id"),
    -- A name that folds to nothing (only marks or zero-width characters) is no name.
    CONSTRAINT "Department_fold_en_check" CHECK ("fold_en" <> ''),
    CONSTRAINT "Department_fold_ar_check" CHECK ("fold_ar" <> '')
);

CREATE UNIQUE INDEX "Department_fold_en_key" ON "Department"("fold_en");
CREATE UNIQUE INDEX "Department_fold_ar_key" ON "Department"("fold_ar");
CREATE INDEX "Department_sortOrder_nameEn_idx" ON "Department"("sortOrder", "nameEn");

-- Every department already typed on an employee becomes a department with that text as both names
-- (§4): one per fold (the first spelling in text order wins), positioned by name. A text that folds
-- to nothing is not expected (the API refused blank departments) and would stop the migration.
INSERT INTO "Department" ("id", "nameEn", "nameAr", "sortOrder", "updatedAt")
SELECT gen_random_uuid(), "name", "name", (row_number() OVER (ORDER BY "name"))::int, CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT ON (search_fold(btrim("department"))) btrim("department") AS "name"
    FROM "Employee"
    ORDER BY search_fold(btrim("department")), btrim("department")
) AS "typed";

ALTER TABLE "Employee" ADD COLUMN "departmentId" UUID;

UPDATE "Employee" AS e
SET "departmentId" = d."id"
FROM "Department" AS d
WHERE d."fold_en" = search_fold(btrim(e."department"));

ALTER TABLE "Employee" ALTER COLUMN "departmentId" SET NOT NULL;
ALTER TABLE "Employee" DROP COLUMN "department";

CREATE INDEX "Employee_departmentId_idx" ON "Employee"("departmentId");

ALTER TABLE "Employee" ADD CONSTRAINT "Employee_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
