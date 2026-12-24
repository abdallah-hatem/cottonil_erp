-- The directory's name and job title filters ignore Arabic letter variants, marks, case and digit
-- script (§1, 2026-12-24), and the payroll lookup orders employees by the number in their code
-- (EMP-10000 after EMP-9999, §3). The database keeps all three columns itself; the app never writes
-- them. search_fold and pg_trgm come from 202612170001_search_fold.
ALTER TABLE "Employee"
  ADD COLUMN "fold_name" TEXT GENERATED ALWAYS AS (search_fold("fullName")) STORED,
  ADD COLUMN "fold_job_title" TEXT GENERATED ALWAYS AS (search_fold("jobTitle")) STORED,
  ADD COLUMN "code_number" BIGINT GENERATED ALWAYS AS (substring("code" from '[0-9]+$')::bigint) STORED;

CREATE INDEX "Employee_code_number_idx" ON "Employee"("code_number");
CREATE INDEX "Employee_fold_name_idx" ON "Employee" USING GIN ("fold_name" public.gin_trgm_ops);
CREATE INDEX "Employee_fold_job_title_idx" ON "Employee" USING GIN ("fold_job_title" public.gin_trgm_ops);
