-- Pay additions and deductions become types payroll maintains (§4, owner 2026-12-19), ported from
-- the school ERP's managed lists. The preview chooses a shown type per line instead of typing a
-- label; the table holds only the types, never an employee's amounts (§3: the preview keeps nothing).

CREATE TYPE "PayItemKind" AS ENUM ('ADDITION', 'DEDUCTION');

CREATE TABLE "PayItemType" (
    "id" UUID NOT NULL,
    "kind" "PayItemKind" NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "defaultAmount" BIGINT,
    "sortOrder" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    -- search_fold (202612170001_search_fold) of each name, kept by the database. Two names of one
    -- kind clash when their folds are equal, per language, shown or hidden; an addition and a
    -- deduction may share a name.
    "fold_en" TEXT GENERATED ALWAYS AS (search_fold("nameEn")) STORED,
    "fold_ar" TEXT GENERATED ALWAYS AS (search_fold("nameAr")) STORED,

    CONSTRAINT "PayItemType_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PayItemType_fold_en_check" CHECK ("fold_en" <> ''),
    CONSTRAINT "PayItemType_fold_ar_check" CHECK ("fold_ar" <> ''),
    -- Piastres, up to the preview's per-line limit (Number.MAX_SAFE_INTEGER).
    CONSTRAINT "PayItemType_defaultAmount_check" CHECK ("defaultAmount" BETWEEN 0 AND 9007199254740991)
);

CREATE UNIQUE INDEX "PayItemType_kind_fold_en_key" ON "PayItemType"("kind", "fold_en");
CREATE UNIQUE INDEX "PayItemType_kind_fold_ar_key" ON "PayItemType"("kind", "fold_ar");
CREATE INDEX "PayItemType_sortOrder_nameEn_idx" ON "PayItemType"("sortOrder", "nameEn");
