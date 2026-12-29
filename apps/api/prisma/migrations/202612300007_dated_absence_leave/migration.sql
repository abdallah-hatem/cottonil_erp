-- Absence and leave are dated, whole days (owner, 2026-12-30), entered by hand or found from the
-- fingerprints: a working day with no punch is leave when HR dated leave on it, else an absence.
-- Perfect attendance is broken only in the half month a dated day falls in.

ALTER TABLE "AttendanceMonth"
  ADD COLUMN "absentDates" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "paidLeaveDates" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "unpaidLeaveDates" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- Months recorded as counts: the days without a punch give the dates, paid leave first, then
-- unpaid leave, then absence. A count with no such day left cannot be dated and is dropped, so
-- every count is its dates' count from now on.
UPDATE "AttendanceMonth" SET
  "paidLeaveDates" = COALESCE("noPunchDays"[1:FLOOR("paidLeaveDays")::int], ARRAY[]::INTEGER[]),
  "unpaidLeaveDates" = COALESCE("noPunchDays"[FLOOR("paidLeaveDays")::int + 1:
    FLOOR("paidLeaveDays" + "unpaidLeaveDays")::int], ARRAY[]::INTEGER[]),
  "absentDates" = COALESCE("noPunchDays"[FLOOR("paidLeaveDays" + "unpaidLeaveDays")::int + 1:
    FLOOR("paidLeaveDays" + "unpaidLeaveDays" + "absentDays")::int], ARRAY[]::INTEGER[])
WHERE "absentDays" + "paidLeaveDays" + "unpaidLeaveDays" > 0;

UPDATE "AttendanceMonth" SET
  "absentDays" = COALESCE(cardinality("absentDates"), 0),
  "paidLeaveDays" = COALESCE(cardinality("paidLeaveDates"), 0),
  "unpaidLeaveDays" = COALESCE(cardinality("unpaidLeaveDates"), 0);
