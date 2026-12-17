-- Arabic-aware employee search (owner, 2026-12-17), ported from the school ERP's
-- 20261122100000_search_fold (school 11c5a92b). The database keeps the search text up to date
-- itself: a fold function, two generated columns on "Employee" and a trigram index on each. The app
-- never writes these columns.

-- In public, and its operator class named with the schema, so the e2e runner's throwaway schema
-- (DATABASE_URL ?schema=test_…) still finds it.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

-- search_fold(text): exactly what searchKey() in packages/shared/src/search.ts does; the API e2e
-- checks the two agree on apps/api/test/search-fixture.ts.
--   0. Arabic-Indic (U+0660-U+0669) and Persian (U+06F0-U+06F9) digits become Western. Cottonil's
--      change: the school fold has no such step, and its mark range below also deletes ٠-٩.
--   1. NFD, then drop Latin combining accents (U+0300-U+036F), Arabic marks (U+064B-U+0670), the
--      tatweel (U+0640) and zero-width characters (U+200B-U+200F, U+FEFF).
--   2. Fold the Arabic letter variants: أ إ آ ٱ -> ا, ى -> ي, ة -> ه, ؤ -> و, ئ -> ي.
--   3. lower(); every whitespace-like character becomes one space, runs collapse, ends trimmed.
-- IMMUTABLE so generated columns and indexes can use it.
CREATE OR REPLACE FUNCTION search_fold(input text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT btrim(regexp_replace(
    lower(translate(
      regexp_replace(normalize(translate(input, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), NFD), '[\u0300-\u036F\u064B-\u0670\u0640\u200B-\u200F\uFEFF]', '', 'g'),
      'أإآٱىةؤئ', 'اااايهوي')),
    '[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+', ' ', 'g'), ' ')
$$;

-- Employee: code and full name.
ALTER TABLE "Employee"
  ADD COLUMN "search_text" TEXT GENERATED ALWAYS AS (search_fold(coalesce("code", '') || ' ' || coalesce("fullName", ''))) STORED,
  ADD COLUMN "search_compact" TEXT GENERATED ALWAYS AS (replace(search_fold(coalesce("code", '') || ' ' || coalesce("fullName", '')), ' ', '')) STORED;
CREATE INDEX "Employee_search_text_idx" ON "Employee" USING GIN ("search_text" public.gin_trgm_ops);
CREATE INDEX "Employee_search_compact_idx" ON "Employee" USING GIN ("search_compact" public.gin_trgm_ops);
