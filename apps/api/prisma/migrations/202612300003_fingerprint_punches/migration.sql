-- ZK fingerprint machines (owner, 2026-12-30): machines push punches (ADMS) or HR imports their USB
-- attendance log; each employee carries their machine user number; HR builds the month's work
-- days, absences and late days from the punches against the shift of the employee's level.

-- AlterTable
ALTER TABLE "AttendanceMonth" ADD COLUMN     "fromPunches" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "fingerprintId" TEXT;

-- CreateTable
CREATE TABLE "AttendanceDevice" (
    "id" UUID NOT NULL,
    "serialNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Punch" (
    "id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Punch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceDevice_serialNumber_key" ON "AttendanceDevice"("serialNumber");

-- CreateIndex
CREATE INDEX "Punch_at_idx" ON "Punch"("at");

-- CreateIndex
CREATE UNIQUE INDEX "Punch_pin_at_key" ON "Punch"("pin", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_fingerprintId_key" ON "Employee"("fingerprintId");


ALTER TABLE "Employee" ADD CONSTRAINT "Employee_fingerprint_id_check" CHECK ("fingerprintId" ~ '^[0-9]{1,9}$');
