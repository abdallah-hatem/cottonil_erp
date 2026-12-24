-- An edit's audit entry keeps what changed, [{ field, before, after }] (§1). Entries written before
-- this, and every entry that is not an edit, stay null.
ALTER TABLE "Audit" ADD COLUMN "changes" JSONB;

-- The managed lists' search also finds a name typed without its spaces, or with extra ones (§3, §4),
-- as the employee search does with "search_compact".
ALTER TABLE "Department"
  ADD COLUMN "compact_en" TEXT GENERATED ALWAYS AS (replace(search_fold("nameEn"), ' ', '')) STORED,
  ADD COLUMN "compact_ar" TEXT GENERATED ALWAYS AS (replace(search_fold("nameAr"), ' ', '')) STORED;
ALTER TABLE "PayItemType"
  ADD COLUMN "compact_en" TEXT GENERATED ALWAYS AS (replace(search_fold("nameEn"), ' ', '')) STORED,
  ADD COLUMN "compact_ar" TEXT GENERATED ALWAYS AS (replace(search_fold("nameAr"), ' ', '')) STORED;
