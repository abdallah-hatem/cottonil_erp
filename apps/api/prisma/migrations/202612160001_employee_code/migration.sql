CREATE SEQUENCE "Employee_code_seq" START WITH 1001;
ALTER TABLE "Employee" ADD COLUMN "code" TEXT NOT NULL DEFAULT ('EMP-'::text || nextval('"Employee_code_seq"'::regclass));
ALTER SEQUENCE "Employee_code_seq" OWNED BY "Employee"."code";
CREATE UNIQUE INDEX "Employee_code_key" ON "Employee"("code");
