# Cottonil ERP

Phase 1 is a local HR demo for registering hires and running the monthly payroll: HR's attendance, penalties and incentives, payroll's monthly runs with salary tax and social insurance, and accounting's review of each approved month. Use synthetic documents and fictional people only. The Next.js web app includes the bilingual HR employee directory.

## Local setup

Use Node 22.14+ or a later supported LTS, pnpm 10.18.3 and Docker Compose v2. Run from this directory.

```sh
pnpm install --frozen-lockfile
pnpm run setup
APP_ORIGIN=http://127.0.0.1:3000 pnpm start
```

Setup generates private credentials once in apps/api/.env, starts the dedicated PostgreSQL 17 service on 127.0.0.1:55432, generates Prisma, applies migrations, builds the API, web app and shared package and seeds the demo operator. Keep the env file with the local database volume. Repeating setup preserves the existing user. Stop the API with Ctrl+C and stop PostgreSQL with `docker compose --env-file apps/api/.env stop db`.

The API listens at http://127.0.0.1:4201/api/v1. Sign in through POST /auth/login with email `hr@cottonil.example` and the local DEMO_PASSWORD value. Use a client with a cookie jar. The account has HR, payroll and accounting permissions; `payroll@`, `hronly@` and `accounting@cottonil.example` have one each. Browser requests must use the same origin unless APP_ORIGIN is configured.

## Employee directory

Run `pnpm --filter web start --hostname 127.0.0.1` in a second terminal after setup. Open http://127.0.0.1:3000/en/hr/employees or /ar/hr/employees. Use the demo account described above. The web server forwards /api/v1 to the API. For an alternate API location, set API_ORIGIN before building the web app. APP_ORIGIN must match the browser origin exactly.

The seed creates the operator only. Register a synthetic employee through the API below to populate a fresh directory. The server assigns a stable EMP- code. Start status and age use the calendar date in Cairo. The directory uses POST /hr/employees/search with the EmployeeSearch contract from @cottonil/shared. Add up to 12 filters, combine with all or any, and press Search. Use commas for up to 50 choices. Date and age ranges include both endpoints. Clear all followed by Search returns all records of the open tab. Recording a last working day moves an employee from Current to Archived at once, even for a day still to come; clearing it moves them back. The search's optional `view` picks a tab (`current`, `missingDocs`, `expiringDocs`, `archived`); without it, everyone is searched. Only HR can search or open the full profile via GET /hr/employees/:id.

The local wordmark comes from [Cottonil’s official store](https://www.cottonilonline.com/). No remote image request is needed at sign-in.

## Names

Departments, levels, violations, incentives, addition and deduction types and companies have one `name`, in whatever language it was typed; the Arabic and the English screens both show it. A name another item has is refused with 409 `<LIST>_NAME_TAKEN`. Migration `202701020002_one_name` keeps the Arabic name of what was there and removes the English one.

## Employee documents

HR keeps each employee's papers with their record: ID card front and back, birth certificate, military certificate (men only, by the 13th digit of the national ID), work permit and insurance print. Proof of residence and the health certificate are optional. None of them ever blocks a hire. New hire keeps the files chosen there once the record is saved; **Files** on a directory card and **Documents** on the record preview, download, add and replace them. Files are JPEG, PNG or PDF up to 8 MiB and are stored in the database (`EmployeeFile`), so its backups hold them and grow with them. A replaced file stays as an earlier version.

**Missing docs** lists the current employees without one of the needed papers. **Expiring soon** lists those whose ID card or military certificate has expired or will within the number of days HR sets on that tab, one number per company; until it is set, only what has expired.

API, all behind HR's permission: GET and POST `/hr/employees/:id/documents` (multipart `kind` and `file`), GET `/hr/employees/:id/documents/:fileId` for the file, PUT `/hr/employees/:id/documents/expiry`, GET and PUT `/hr/document-settings`.

## Walkthrough

1. POST /hr/scans once per synthetic document. Send multipart image and kind (nationalId or birthCertificate). Use a PNG or JPEG up to 8 MiB with clear, separate lines for name, national ID and date of birth. Use `National ID` or `الرقم القومي` on a card. Certificates need an explicit child label such as `Child ID` or `الرقم القومي للمولود`. Conflicting candidates leave the number blank for manual review. See the [sample generator in the tests](apps/api/src/modules/hr/scans/ocr.spec.ts). English and Arabic language data is installed with the project. No OCR service or system Tesseract installation is needed.
2. Inspect the suggestions, reconcile discrepancies manually and confirm the employee. A scan reference belongs to its creator and lasts 15 minutes. Scanning keeps no image or OCR transcript; the files are kept only with the saved record (Employee documents). DELETE /hr/scans/:scanId cancels an unused scan. Two images can run concurrently per API process. Retry SCAN_BUSY when a slot opens. OCR startup and recognition share a 30-second deadline.
3. POST /hr/employees with a new UUID v4 Idempotency-Key header. Reuse that key and payload on retries. The confirmed record persists and the scan references are consumed. A national ID already in the company is refused with 409 DUPLICATE_ID, or DUPLICATE_ID_ARCHIVED when its holder is archived: clear the last working day on their record to bring them back. GET /hr/employees lists summaries.
4. Sign out via POST /auth/logout. It clears both cookies, supports expired access with a valid refresh cookie and is safe to repeat.

Extraction is tuned to labeled synthetic input. Accuracy on real card layouts, photographs and unfamiliar templates has not been established.

## Monthly payroll

The menu has three areas, each behind its own permission. The pay rules below were confirmed by the owner on 29 and 30 December 2026, except these, which still need a yes: the 5-minute double-tap window; the social insurance and martyrs' fund rates; insurance taken in full when its period starts mid-month; fixed allowances paid in full whatever the attendance; and deductions left over when the net reaches zero not being carried to the next month. HR and accounting enter the company's bands, scale and rates; no bands and no tax scale are set by default, so nothing is deducted, paid or taxed for them until they are entered.

**Employee levels** (`/hr/levels`, HR): each employee is set to a level on their Pay & insurance card. A level can have its own rules (shift, lateness, early leave, overtime, absence rate, penalty repeat window), its own penalty for each violation and its own value for each incentive. Anything a level leaves unset follows the company rules (Attendance rules, `/hr/pay-rules`), as does an employee without a level. The seed creates the level names Worker, Skilled worker, Supervisor and Management, with no rules of their own.

**Attendance from the ZK fingerprint machines** (HR):

- **Machines push punches** over ADMS (the machine's Cloud Server setting) to `/iclock/cdata`, on a port of its own (see [Fingerprint machine port](#fingerprint-machine-port)). Only machines registered by serial number under Attendance → Fingerprint machines are accepted.
- **Fetch punches** (Fingerprint machines) asks a machine for the punches of past days, for example after a network cut. It takes the request when it next polls (`/iclock/getrequest`, `DATA QUERY ATTLOG`) and pushes everyone's punches of those days again; the protocol has no request for one employee. Punches already stored are skipped. A new request replaces the machine's earlier one. Written from open-source implementations of the attendance PUSH protocol and not yet tried on a real machine.
- **USB fallback:** a machine without push is read by importing the attendance log it saves to a USB stick (`*_attlog.dat`). A punch already stored is skipped.
- **Linking employees:** each employee's user number on the machines is their Fingerprint ID, shown on their directory card and edited on the Pay & insurance card. It must be the same number on every machine: a punch carries only that number, never a name, and is matched to the employee by it. The machines send everyone's punches; the ID picks out each employee's.
- **Attendance opens on a day** (`/hr/attendance`): who came in, with the first punch in and last punch out, earliest arrival first, read live from the punches. Someone with a single punch has no punch out; someone with none shows leave, a rest day, no fingerprint ID or no punch. The month payroll reads is on Attendance → Month sheet (`/hr/attendance/month`).
- **Build from fingerprints** (Month sheet) reads each working day against the employee's level shift (company default 08:00–17:00, Saturday to Thursday). No punch: an absence, unless HR dated leave on that day. One punch: a missing punch for HR to check and mark fixed, with lateness counted from that punch. Two or more: late arrival (shift start to first punch), early leave (last punch to shift end) and overtime (shift end to last punch). Rest days are not counted. Punches a few minutes apart are a double tap and count as one: the window is a setting of the attendance rules (5 minutes until HR changes it). Absence and leave (paid or unpaid) are always dated, whole days, whether built or entered by hand. HR records leave and may correct any day.

**How a month is worked out** (Payroll, `/payroll/runs`):

- **A day's value** is basic salary ÷ 26 (the month's working days, which HR may change on Attendance rules), allowances left out, for every day-based amount: absence (1 day per absent day by default), unpaid leave, lateness, early leave, penalty days, overtime, incentives in days, a mid-month joiner's working days before the start date and a leaver's after the last working day (the shift's rest days are not counted). Some months have 27 working days: a joiner's or leaver's days worked are still each paid a day, up to the whole salary.
- **Employees who leave:** HR records the last working day on the employee's Job card. They are paid to that day, whether the month sheet was built before or after it was recorded (payroll ignores the sheet's later days), with the month's insurance taken in full, and are off attendance and payroll from the next month.
- **Insurance period:** insurance is taken from the month the insurance period starts in (usually its first day), that month in full, and not before.
- **Lateness:** a daily grace, then from–to minute bands, each costing days; priced per day and added up.
- **Early leave:** its own from–to minute bands, with no grace.
- **Overtime:** whether the level is paid overtime, a minimum, and from–to hour bands, each paying days; per day, added up.
- **Penalties** (`/hr/penalties`, rules on Penalty rules): each approved repeat of a violation within the calendar year takes its next level; after the last level the last repeats. Day deductions and suspensions come off the month.
- **Incentives** (`/hr/incentives`, rules on Incentive rules): a fixed amount, days of pay or a percent of basic. An automatic perfect-attendance rule is judged per half month (1st–15th, 16th–end); each perfect half earns half its value. A dated absence, any dated leave, counted lateness or early leave, or an unfixed missing punch breaks only the half it falls in.
- **Gross** = salary + allowances − the attendance and penalty deductions (never below zero) + overtime + incentives + one-off additions.
- **Tax comes last**, on gross − the employee's insurance − one-off deductions − the martyrs' fund, through the monthly scale after the monthly exemption. Social insurance (11% employee, 18.75% company, insured wage 2,700–16,700 EGP a month) and the martyrs' fund (0.05%) are defaults for the accountant to check on Tax & insurance.
- **Net** = gross − insurance − fund − one-off deductions − tax, never below zero (flagged).
- **Approval** is refused until the month is over (Cairo), while its penalties or incentives are pending, and while anyone on the run has no attendance recorded or an unfixed missing punch. Approving locks HR's records of that month and hands it to accounting.

**Accounting** (`accounting`): Payroll review (`/accounting/payroll`) reviews each approved month's insurance and tax by employee, then returns it to payroll with a reason (which unlocks it) or marks it paid. No journal entries are made. Tax & insurance (`/accounting/tax-rules`) holds the monthly scale and rates.

**Demo data**: after `pnpm run setup` (or `pnpm seed`), run `pnpm --filter api run seed:demo`. It adds 500 synthetic employees across the departments and levels, with pay, social insurance (each insured one with a unique number, a few without a salary) and a Fingerprint ID. It registers two demo machines and generates punches for October and November 2026, with the attendance built from them. It records penalties and incentives only from the rules HR has added. Then open Monthly payroll and calculate either month. Rerunning it adds nothing.

A run keeps the rules it was calculated with and a snapshot of every employee's line, so later edits never change an approved month. Each employee's payslip is at `/payroll/runs/YYYY-MM/:employeeId`.

### Fingerprint machine port

The ZK protocol has no password: anyone who can reach `/iclock` and knows a registered serial number can send punches. So the API never serves it on its own port, which stays on 127.0.0.1. A second port serves `/iclock` and nothing else, and is closed unless set in `apps/api/.env`:

```sh
ICLOCK_PORT=4202
ICLOCK_HOST=192.168.1.10 # this server's address on the factory network; 127.0.0.1 when unset
```

**Block this port from the internet.** Use the factory network's address rather than `0.0.0.0`, allow the port in the server's firewall only from the machines' addresses, and never forward it on the router or publish it through a reverse proxy or tunnel. On each machine, set the Cloud Server address and port to these two values.

## Verification

Run `pnpm ci:local` for type checking, ESLint, dependency-cruiser and formatting. It works without Docker once dependencies and the Prisma client are installed.

[GitHub Actions](.github/workflows/backend.yml) runs the full suites on every PR. Developers can also use `pnpm test` and `pnpm test:e2e` after setup. The browser smoke suite (`pnpm smoke`, Chromium required) and integration tests use a temporary schema in the local Cottonil database and remove it afterward.

To reserve tests for GitHub Actions across all clones and worktrees on one machine, create `~/.config/cottonil-erp/ci-only`. For a single clone, set `git config --local ci.skipUnitTests true`. Either setting blocks both suites before Jest loads or the integration runner accesses the database. These settings stay local.

## Code graph for Claude Code

The repository shares a [graphify](https://github.com/Graphify-Labs/graphify) setup, so Claude Code can query a map of the code instead of searching file by file. Install the command once per machine (needs [uv](https://docs.astral.sh/uv/)):

```sh
uv tool install "graphifyy[sql]==0.9.45"
```

The skill, instructions and hooks in `.claude/` arrive with `git pull`. The graph is built on each machine in `graphify-out/`, which is not committed. It refreshes in the background when a Claude Code session starts; run `graphify update .` to refresh it at any other time, for example after a pull. Without the command, the hooks do nothing and Claude suggests installing it.

To upgrade for everyone, install the new version, run `graphify install --project`, then `git restore .claude/settings.json .claude/CLAUDE.md` (the installer writes paths from your own machine). Change the version here and in `.claude/settings.json`, and commit.

## Tenants

The app is multi-tenant: a tenant is a company of the group. Every table has a `tenantId` pointing at `Tenant`. Existing data and the seed belong to the default tenant Cottonil (id `00000000-0000-4000-8000-000000000001`). A user belongs to one tenant, and emails stay unique across tenants, so signing in finds the tenant. National IDs, insurance numbers, fingerprint IDs and list names (levels, violations and incentive rules included) are unique within a tenant. Composite foreign keys stop a row from pointing at another tenant's department, employee, level, rule or payroll run. Each company has its own pay rules, tax rules, payroll runs and month locks. A ZK machine's serial number is unique across tenants: the machine names itself by it alone, and its punches belong to the company that registered it. Employee codes come from one shared sequence and stay globally unique.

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
