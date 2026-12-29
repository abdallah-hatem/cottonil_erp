-- Overtime rules per level (owner, 2026-12-30): eligibility, a daily minimum, rounding, daily and
-- monthly caps, and day / night / rest-day rates (Labour Law 12/2003 art. 85). Overtime is recorded
-- day by day — from the fingerprint punches or by HR — and priced by the level's rules.

ALTER TABLE "AttendanceMonth" ADD COLUMN "overtimeEntries" JSONB NOT NULL DEFAULT '[]';

-- A month recorded as one total becomes one day of day-time overtime (on the 1st), capped at a day.
UPDATE "AttendanceMonth"
SET "overtimeEntries" = jsonb_build_array(jsonb_build_object(
      'day', 1, 'minutes', LEAST("overtimeMinutes", 1440), 'nightMinutes', 0, 'restDay', false)),
    "overtimeMinutes" = LEAST("overtimeMinutes", 1440)
WHERE "overtimeMinutes" > 0;

-- Rules saved with a single overtime percent keep it as the day rate (0 = not paid overtime).
UPDATE "PayRuleSettings"
SET "rules" = ("rules" - 'overtimePercent') || jsonb_build_object('overtime', jsonb_build_object(
      'eligible', COALESCE(("rules"->>'overtimePercent')::numeric, 135) > 0,
      'minMinutes', 30, 'roundTo', 15, 'dailyMaxMinutes', 120, 'monthlyMaxMinutes', NULL,
      'dayPercent', COALESCE(("rules"->>'overtimePercent')::numeric, 135),
      'nightPercent', 170, 'restDayPercent', 200, 'nightStart', '19:00'))
WHERE NOT ("rules" ? 'overtime');
UPDATE "EmployeeLevel"
SET "payRules" = ("payRules" - 'overtimePercent') || jsonb_build_object('overtime', jsonb_build_object(
      'eligible', COALESCE(("payRules"->>'overtimePercent')::numeric, 135) > 0,
      'minMinutes', 30, 'roundTo', 15, 'dailyMaxMinutes', 120, 'monthlyMaxMinutes', NULL,
      'dayPercent', COALESCE(("payRules"->>'overtimePercent')::numeric, 135),
      'nightPercent', 170, 'restDayPercent', 200, 'nightStart', '19:00'))
WHERE "payRules" IS NOT NULL AND NOT ("payRules" ? 'overtime');
