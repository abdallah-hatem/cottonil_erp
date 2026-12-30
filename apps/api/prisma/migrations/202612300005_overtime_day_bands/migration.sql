-- Overtime as the owner confirmed it (2026-12-30): measured from the shift end, day by day, and paid
-- in days by from–to hour bands; work on a rest day is not overtime. Only "paid overtime" and the
-- minimum minutes are kept from the earlier rules; their rates, blocks and caps are dropped and the
-- bands start empty until HR enters them. Hours per day existed only for the hourly rate: dropped.

UPDATE "PayRuleSettings"
SET "rules" = ("rules" - 'hoursPerDay') || jsonb_build_object('overtime', jsonb_build_object(
      'eligible', COALESCE(("rules"->'overtime'->>'eligible')::boolean, true),
      'minMinutes', COALESCE(("rules"->'overtime'->>'minMinutes')::int, 0),
      'bands', '[]'::jsonb))
WHERE NOT ("rules"->'overtime' ? 'bands');

UPDATE "EmployeeLevel"
SET "payRules" = ("payRules" - 'hoursPerDay') || jsonb_build_object('overtime', jsonb_build_object(
      'eligible', COALESCE(("payRules"->'overtime'->>'eligible')::boolean, true),
      'minMinutes', COALESCE(("payRules"->'overtime'->>'minMinutes')::int, 0),
      'bands', '[]'::jsonb))
WHERE "payRules" IS NOT NULL AND NOT ("payRules"->'overtime' ? 'bands');

-- Overtime days keep their day and minutes; rest-day entries are no longer overtime.
UPDATE "AttendanceMonth" a
SET "overtimeEntries" = COALESCE(e.entries, '[]'::jsonb),
    "overtimeMinutes" = COALESCE(e.total, 0)
FROM (
  SELECT m.id,
         jsonb_agg(jsonb_build_object('day', (x->>'day')::int, 'minutes', (x->>'minutes')::int))
           FILTER (WHERE NOT COALESCE((x->>'restDay')::boolean, false)) AS entries,
         SUM((x->>'minutes')::int)
           FILTER (WHERE NOT COALESCE((x->>'restDay')::boolean, false)) AS total
  FROM "AttendanceMonth" m
  LEFT JOIN LATERAL jsonb_array_elements(m."overtimeEntries") x ON true
  GROUP BY m.id
) e
WHERE a.id = e.id AND jsonb_array_length(a."overtimeEntries") > 0;
