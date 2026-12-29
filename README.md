# Cottonil ERP

Phase 1 is a local HR demo backend for registering selected hires and previewing monthly pay. Use synthetic documents and fictional people only. The Next.js web app includes the bilingual HR employee directory.

## Local setup

Use Node 22.14+ or a later supported LTS, pnpm 10.18.3 and Docker Compose v2. Run from this directory.

```sh
pnpm install --frozen-lockfile
pnpm run setup
APP_ORIGIN=http://127.0.0.1:3000 pnpm start
```

Setup generates private credentials once in apps/api/.env, starts the dedicated PostgreSQL 17 service on 127.0.0.1:55432, generates Prisma, applies migrations, builds the API, web app and shared package and seeds the demo operator. Keep the env file with the local database volume. Repeating setup preserves the existing user. Stop the API with Ctrl+C and stop PostgreSQL with `docker compose --env-file apps/api/.env stop db`.

The API listens at http://127.0.0.1:4201/api/v1. Sign in through POST /auth/login with email `hr@cottonil.example` and the local DEMO_PASSWORD value. Use a client with a cookie jar. The account has both HR and payroll permissions. Browser requests must use the same origin unless APP_ORIGIN is configured.

## Employee directory

Run `pnpm --filter web start --hostname 127.0.0.1` in a second terminal after setup. Open http://127.0.0.1:3000/en/hr/employees or /ar/hr/employees. Use the demo account described above. The web server forwards /api/v1 to the API. For an alternate API location, set API_ORIGIN before building the web app. APP_ORIGIN must match the browser origin exactly.

The seed creates the operator only. Register a synthetic employee through the API below to populate a fresh directory. The server assigns a stable EMP- code. Start status and age use the calendar date in Cairo. The directory uses POST /hr/employees/search with the EmployeeSearch contract from @cottonil/shared. Add up to 12 filters, combine with all or any, and press Search. Use commas for up to 50 choices. Date and age ranges include both endpoints. Clear all followed by Search returns all records. Only HR can search or open the full profile via GET /hr/employees/:id.

The local wordmark comes from [Cottonil’s official store](https://www.cottonilonline.com/). No remote image request is needed at sign-in.

## Walkthrough

1. POST /hr/scans once per synthetic document. Send multipart image and kind (nationalId or birthCertificate). Use a PNG or JPEG up to 8 MiB with clear, separate lines for name, national ID and date of birth. Use `National ID` or `الرقم القومي` on a card. Certificates need an explicit child label such as `Child ID` or `الرقم القومي للمولود`. Conflicting candidates leave the number blank for manual review. See the [sample generator in the tests](apps/api/src/modules/hr/scans/ocr.spec.ts). English and Arabic language data is installed with the project. No OCR service or system Tesseract installation is needed.
2. Inspect the suggestions, reconcile discrepancies manually and confirm the employee. A scan reference belongs to its creator and lasts 15 minutes. The server keeps no image or OCR transcript. DELETE /hr/scans/:scanId cancels an unused scan. Two images can run concurrently per API process. Retry SCAN_BUSY when a slot opens. OCR startup and recognition share a 30-second deadline.
3. POST /hr/employees with a new UUID v4 Idempotency-Key header. Reuse that key and payload on retries. The confirmed record persists and the scan references are consumed. GET /hr/employees lists summaries.
4. POST /hr/payroll/preview with the employee ID and integer amounts in piastres. The preview does not persist a salary, issue a payment or generate a payslip. Sign out via POST /auth/logout. It clears both cookies, supports expired access with a valid refresh cookie and is safe to repeat.

Extraction is tuned to labeled synthetic input. Accuracy on real card layouts, photographs and unfamiliar templates has not been established.

## Verification

Run `pnpm ci:local` for type checking, ESLint, dependency-cruiser and formatting. It works without Docker once dependencies and the Prisma client are installed.

[GitHub Actions](.github/workflows/backend.yml) runs the full suites on every PR. Developers can also use `pnpm test` and `pnpm test:e2e` after setup. The browser smoke suite (`pnpm smoke`, Chromium required) and integration tests use a temporary schema in the local Cottonil database and remove it afterward.

To reserve tests for GitHub Actions across all clones and worktrees on one machine, create `~/.config/cottonil-erp/ci-only`. For a single clone, set `git config --local ci.skipUnitTests true`. Either setting blocks both suites before Jest loads or the integration runner accesses the database. These settings stay local.

## Tenants

The app is multi-tenant: a tenant is a company of the group. Every table has a `tenantId` pointing at `Tenant`. Existing data and the seed belong to the default tenant Cottonil (id `00000000-0000-4000-8000-000000000001`). A user belongs to one tenant, and emails stay unique across tenants, so signing in finds the tenant. National IDs and list names are unique within a tenant. A composite foreign key stops an employee from pointing at another tenant's department. Employee codes come from one shared sequence and stay globally unique.

A super admin (`User.isSuperAdmin`) works in any company, one at a time, with every permission, and keeps the companies and users under `/admin`. `Session.tenantId` is the company being worked in, so records point at their user by id alone. The web app sends the company on screen as `X-Company`; when the session has moved to another one, the API answers 409 `COMPANY_CHANGED` and does nothing. Users made on screen start with a temporary password and can use only `/auth/*` until they change it. An installation's first super admin is made from an existing user, after `pnpm build`:

```bash
pnpm --filter api super-admin person@example.com
```

New repository code must take the caller's `tenantId` and filter by it. `apps/api/src/tenant-rules.spec.ts` fails CI when a query does not. One that crosses companies on purpose is listed there with its reason.

## API module boundaries

- Register each business area under `apps/api/src/modules/<name>` with its own Nest module. Import another area only through its `index.ts`. Expose services, keep repositories private. Core areas follow the same convention.
- Core cannot import business modules. Common and database code cannot import business or core code. Domain logic imports only its own domain folder and shared contracts. Keep shared contracts framework-independent.
- Put Prisma operations in `*.repository.ts`. Controllers use services. Keep a write and its audit in one transaction.
- Put a line like `// ── hr ──` immediately before each Prisma model. The owner is `core` or a module directory name. Read across boundaries through services. Only the owner writes. The module rules suite checks Nest exports, public indexes, recognizable Prisma writes, nested writes and literal SQL. Review dynamically constructed queries separately.

The API uses NestJS, Prisma and PostgreSQL. Shared contracts live in packages/shared. Authentication uses opaque cookie sessions with hashed tokens.
