-- HR's latest request that a machine send the punches of past days again.
ALTER TABLE "AttendanceDevice"
  ADD COLUMN "fetchNo" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "fetchFrom" DATE,
  ADD COLUMN "fetchTo" DATE,
  ADD COLUMN "fetchSentAt" TIMESTAMP(3),
  ADD COLUMN "fetchDoneAt" TIMESTAMP(3),
  ADD COLUMN "fetchResult" INTEGER,
  ADD CONSTRAINT "AttendanceDevice_fetch_check" CHECK ("fetchTo" >= "fetchFrom");
