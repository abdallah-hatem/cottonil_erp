-- Lateness day by day (owner, 2026-12-30): HR records each late day and its minutes; the grace is
-- per day, and a late day costs the days of the from–to band its minutes fall in, per level.

ALTER TABLE "AttendanceMonth" ADD COLUMN "lateEntries" JSONB NOT NULL DEFAULT '[]';

-- A month recorded as one total becomes one late day carrying it (on the 1st), capped at a day.
UPDATE "AttendanceMonth"
SET "lateEntries" = jsonb_build_array(jsonb_build_object('day', 1, 'minutes', LEAST("lateMinutes", 1440))),
    "lateMinutes" = LEAST("lateMinutes", 1440)
WHERE "lateMinutes" > 0;

-- Rules saved with monthly hourly steps take the default daily grace and bands.
UPDATE "PayRuleSettings"
SET "rules" = jsonb_set("rules", '{lateness}', '{"graceMinutes": 15, "bands": [{"from": 15, "to": 30, "days": 0.25}, {"from": 30, "to": 60, "days": 0.5}, {"from": 60, "to": 120, "days": 0.75}, {"from": 120, "to": null, "days": 1}]}'::jsonb)
WHERE NOT ("rules"->'lateness' ? 'bands');
UPDATE "EmployeeLevel"
SET "payRules" = jsonb_set("payRules", '{lateness}', '{"graceMinutes": 15, "bands": [{"from": 15, "to": 30, "days": 0.25}, {"from": 30, "to": 60, "days": 0.5}, {"from": 60, "to": 120, "days": 0.75}, {"from": 120, "to": null, "days": 1}]}'::jsonb)
WHERE "payRules" IS NOT NULL AND NOT ("payRules"->'lateness' ? 'bands');
