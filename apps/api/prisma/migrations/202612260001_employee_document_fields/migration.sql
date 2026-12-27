-- Read from the hire's documents and reviewed by HR: mother's name (birth certificate),
-- address (ID front), religion and the ID card's expiry date (ID back).
ALTER TABLE "Employee" ADD COLUMN "motherName" TEXT;
ALTER TABLE "Employee" ADD COLUMN "address" TEXT;
ALTER TABLE "Employee" ADD COLUMN "religion" VARCHAR(16);
ALTER TABLE "Employee" ADD COLUMN "idExpiryDate" DATE;
