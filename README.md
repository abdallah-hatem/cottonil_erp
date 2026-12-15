# Cottonil ERP

Phase 1 is a local HR demo backend for registering selected hires and previewing monthly pay. Use synthetic documents and fictional people only. The web app is on hold.

## Local setup

Use Node 22.14+ or a later supported LTS, pnpm 10.18.3 and Docker Compose v2. Run from this directory.

```sh
pnpm install --frozen-lockfile
pnpm run setup
pnpm start
```

Setup generates private credentials once in apps/api/.env, starts the dedicated PostgreSQL 17 service on 127.0.0.1:55432, generates Prisma, applies migrations, builds both packages and seeds the demo operator. Keep the env file with the local database volume. Repeating setup preserves the existing user. Stop the API with Ctrl+C and stop PostgreSQL with `docker compose --env-file apps/api/.env stop db`.

The API listens at http://127.0.0.1:4201/api/v1. Sign in through POST /auth/login with email `hr@cottonil.example` and the local DEMO_PASSWORD value. Use a client with a cookie jar. The account has both HR and payroll permissions. Browser requests must use the same origin unless APP_ORIGIN is configured.

## Walkthrough

1. POST /hr/scans once per synthetic document. Send multipart image and kind (nationalId or birthCertificate). Use a PNG or JPEG up to 8 MiB with clear, separate lines for name, national ID and date of birth. See the [sample generator in the tests](apps/api/src/modules/hr/scans/ocr.spec.ts). English and Arabic language data is installed with the project. No OCR service or system Tesseract installation is needed.
2. Inspect the suggestions, reconcile discrepancies manually and confirm the employee. A scan reference belongs to its creator and lasts 15 minutes. The server keeps no image or OCR transcript. DELETE /hr/scans/:scanId cancels an unused scan. Process one image at a time. Retry SCAN_BUSY after the prior scan completes.
3. POST /hr/employees with a new UUID v4 Idempotency-Key header. Reuse that key and payload on retries. The confirmed record persists and the scan references are consumed. GET /hr/employees lists summaries.
4. POST /hr/payroll/preview with the employee ID and integer amounts in piastres. The preview does not persist a salary, issue a payment or generate a payslip. Sign out via POST /auth/logout.

Extraction is tuned to labeled synthetic input. Accuracy on real card layouts, photographs and unfamiliar templates has not been established.

## Verification

Run `pnpm ci:local` for TypeScript and formatting checks. With dependencies and the Prisma client installed, this works with Docker closed.

Only [GitHub Actions](.github/workflows/backend.yml) runs the unit and integration suites. The database runner migrates a temporary schema on the runner and removes it afterward. Use the workflow logs for failures. Rebuild with `pnpm build` before restarting after edits.

The API uses NestJS, Prisma and PostgreSQL. Shared contracts live in packages/shared. Authentication uses opaque cookie sessions with hashed tokens.
