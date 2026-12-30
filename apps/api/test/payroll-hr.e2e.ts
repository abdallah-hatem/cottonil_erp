import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomInt, randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { machineServer } from '../src/machine-server';
import { AttendanceService } from '../src/modules/hr';
import { cairoDay, isoDay } from '@cottonil/shared';
import type { Server } from 'node:http';
import { DatabaseService } from '../src/database/database.service';

/*
 * The monthly payroll end to end: pay and insurance on the employee (an insured employee needs an
 * insurance number), HR's attendance, penalties that escalate and incentives, a run with tax and
 * insurance, the month lock, accounting's return and payment, and a second company that sees none
 * of it. Shares its database with the other suites, in companies of its own: every fixture is
 * removed at the end.
 */
const route = '/api/v1';
const month = '2025-03';
const levelMonth = '2025-04';
const punchMonth = '2025-05';
const tag = Array.from({ length: 10 }, () => String.fromCharCode(97 + randomInt(26))).join('');
const password = randomUUID();
let app: INestApplication, db: DatabaseService;
/** The fingerprint machines' own port. */
let machines: Server;
let hr: ReturnType<typeof request.agent>, payroll: typeof hr, accounting: typeof hr;
const users: string[] = [];
const employees: string[] = [];
let departmentId = '';
let violationId = '';
let incentiveTypeId = '';
let perfectTypeId = '';
let deductionTypeId = '';
let levelId = '';
/** This suite's company, and the second one that must not see it. */
let company = '';
let otherCompany = '';
const pin = String(randomInt(100_000_000, 999_999_999));

async function signIn(permissions: string[], tenantId = company) {
  const email = `${permissions.join('-')}-${tenantId.slice(0, 8)}-${tag}@cottonil.example`;
  const user = await db.user.create({
    data: { tenantId, email, passwordHash: await hash(password, 4), displayName: tag, permissions },
  });
  users.push(user.id);
  const agent = request.agent(app.getHttpServer());
  await agent
    .post(route + '/auth/login')
    .send({ email, password })
    .expect(200);
  return agent;
}

let serial = 0;
async function employee(fullName: string, tenantId = company, department = departmentId) {
  const row = await db.employee.create({
    data: {
      tenantId,
      fullName: `${fullName} ${tag}`,
      nationalId: '6' + String(randomInt(1e9)).padStart(9, '0') + String(serial++).padStart(4, '0'),
      birthDate: new Date('1990-01-01'),
      departmentId: department,
      jobTitle: 'Machinist',
      startDate: new Date('2025-01-01'),
      createdBy: users[0]!,
      requestKey: randomUUID(),
      fingerprint: 'fixture',
    },
    select: { id: true },
  });
  employees.push(row.id);
  return row.id;
}

const insuranceNumber = String(randomInt(1e8, 1e9));
const attendance = {
  workDays: 26,
  // Dated, whole days: absent on the 10th, paid leave on the 11th.
  absentDates: [10],
  paidLeaveDates: [11],
  unpaidLeaveDates: [],
  lateEntries: [{ day: 3, minutes: 61 }],
  earlyEntries: [],
  noPunchDays: [],
  missingPunchDays: [],
  overtimeEntries: [
    { day: 3, minutes: 120 },
    { day: 4, minutes: 120 },
  ],
};

beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = setup(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  machines = machineServer(app);
  db = app.get(DatabaseService);
  company = (
    await db.tenant.create({
      data: { nameEn: `Payroll ${tag}`, nameAr: `رواتب ${tag}` },
      select: { id: true },
    })
  ).id;
  hr = await signIn(['hr']);
  payroll = await signIn(['payroll']);
  accounting = await signIn(['accounting']);
  departmentId = (
    await db.department.create({
      data: { tenantId: company, nameEn: `Sewing ${tag}`, nameAr: `الخياطة ${tag}`, sortOrder: 1 },
      select: { id: true },
    })
  ).id;
  violationId = (
    await hr
      .post(route + '/hr/violations')
      .send({
        nameEn: `Absence ${tag}`,
        nameAr: `غياب ${tag}`,
        levels: [
          { level: 1, action: 'DEDUCT_DAYS', days: 1 },
          { level: 2, action: 'DEDUCT_DAYS', days: 2 },
        ],
      })
      .expect(201)
  ).body.data.id;
  incentiveTypeId = (
    await hr
      .post(route + '/hr/incentive-types')
      .send({ nameEn: `Quality ${tag}`, nameAr: `جودة ${tag}`, basis: 'FIXED', value: 50000 })
      .expect(201)
  ).body.data.id;
  perfectTypeId = (
    await hr
      .post(route + '/hr/incentive-types')
      .send({
        nameEn: `Perfect ${tag}`,
        nameAr: `انتظام ${tag}`,
        basis: 'DAYS',
        value: 1,
        trigger: 'PERFECT_ATTENDANCE',
      })
      .expect(201)
  ).body.data.id;
  deductionTypeId = (
    await db.payItemType.create({
      data: {
        tenantId: company,
        kind: 'DEDUCTION',
        nameEn: `Advance ${tag}`,
        nameAr: `سلفة ${tag}`,
        sortOrder: 1,
      },
      select: { id: true },
    })
  ).id;
});

afterAll(async () => {
  if (db)
    for (const tenantId of [company, otherCompany].filter(Boolean)) {
      const where = { where: { tenantId } };
      await db.payrollAdjustment.deleteMany(where);
      await db.payrollLine.deleteMany(where);
      await db.payrollRun.deleteMany(where);
      await db.monthLock.deleteMany(where);
      await db.attendanceMonth.deleteMany(where);
      await db.penaltyRecord.deleteMany(where);
      await db.incentiveRecord.deleteMany(where);
      await db.levelPenaltyScale.deleteMany(where);
      await db.levelIncentiveValue.deleteMany(where);
      await db.violation.deleteMany(where);
      await db.incentiveType.deleteMany(where);
      await db.payItemType.deleteMany(where);
      await db.employee.deleteMany(where);
      await db.employeeLevel.deleteMany(where);
      await db.attendanceDevice.deleteMany(where);
      await db.punch.deleteMany(where);
      await db.department.deleteMany(where);
      await db.payRuleSettings.deleteMany(where);
      await db.taxSettings.deleteMany(where);
      await db.audit.deleteMany(where);
    }
  if (db) {
    // The users last: one company's user hired in the other.
    const companies = [company, otherCompany].filter(Boolean);
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.tenant.deleteMany({ where: { id: { in: companies } } });
  }
  await app?.close();
});

test('an insured employee must have an insurance number, unique to them', async () => {
  const mona = await employee('Mona Hassan');
  const karim = await employee('Karim Adel');
  const pay = {
    basicSalary: 800000,
    allowances: 200000,
    insuranceStatus: 'INSURED',
    insuranceNumber: null,
    insuredWage: 600000,
    insuranceStartDate: '2025-01-01',
  };
  const without = await hr.put(`${route}/hr/employees/${mona}/pay`).send(pay).expect(400);
  expect(without.body.error).toBe('INSURANCE_NUMBER_REQUIRED');
  const stray = await hr
    .put(`${route}/hr/employees/${mona}/pay`)
    .send({ ...pay, insuranceStatus: 'NOT_INSURED', insuredWage: null, insuranceNumber: '1234567' })
    .expect(400);
  expect(stray.body.error).toBe('INSURANCE_FIELDS_NOT_ALLOWED');
  await hr
    .put(`${route}/hr/employees/${mona}/pay`)
    .send({ ...pay, insuranceNumber })
    .expect(200);
  const taken = await hr
    .put(`${route}/hr/employees/${karim}/pay`)
    .send({ ...pay, basicSalary: 500000, insuranceNumber })
    .expect(409);
  expect(taken.body.error).toBe('DUPLICATE_INSURANCE_NUMBER');
  await hr
    .put(`${route}/hr/employees/${karim}/pay`)
    .send({
      basicSalary: 500000,
      allowances: 0,
      insuranceStatus: 'NOT_INSURED',
      insuranceNumber: null,
      insuredWage: null,
      insuranceStartDate: null,
    })
    .expect(200);
  const profile = await hr.get(`${route}/hr/employees/${mona}`).expect(200);
  expect(profile.body.data.pay).toMatchObject({ insuranceNumber, basicSalary: 800000 });
  // The database refuses an insured employee without a number even past the API.
  await expect(
    db.employee.update({ where: { id: karim }, data: { insuranceStatus: 'INSURED' } }),
  ).rejects.toThrow();
  // Payroll cannot change pay; HR cannot see accounting.
  await payroll.put(`${route}/hr/employees/${mona}/pay`).send(pay).expect(403);
  await hr.get(`${route}/accounting/payroll`).expect(403);
});

test('attendance, escalating penalties and incentives feed a run with tax and insurance', async () => {
  const [mona, karim] = employees as [string, string];
  await hr.put(`${route}/hr/attendance/${mona}/${month}`).send(attendance).expect(200);
  const over = await hr
    .put(`${route}/hr/attendance/${karim}/${month}`)
    .send({ ...attendance, workDays: 1 })
    .expect(400);
  expect(over.body.error).toBe('DAYS_EXCEED_WORK_DAYS');
  const twice = await hr
    .put(`${route}/hr/attendance/${karim}/${month}`)
    .send({ ...attendance, unpaidLeaveDates: [10] })
    .expect(400);
  expect(twice.body.error).toBe('OVERLAPPING_DATES');
  await hr
    .put(`${route}/hr/attendance/${karim}/${month}`)
    .send({
      ...attendance,
      absentDates: [],
      paidLeaveDates: [],
      lateEntries: [],
      overtimeEntries: [],
    })
    .expect(200);

  const first = await hr
    .post(route + '/hr/penalties')
    .send({ employeeId: mona, violationId, date: `${month}-03` })
    .expect(201);
  expect(first.body.data).toMatchObject({ level: 1, days: 1, status: 'PENDING' });
  await hr.post(`${route}/hr/penalties/${first.body.data.id}/approve`).expect(200);
  const second = await hr
    .post(route + '/hr/penalties')
    .send({ employeeId: mona, violationId, date: `${month}-10` })
    .expect(201);
  expect(second.body.data).toMatchObject({ level: 2, days: 2 });
  const bonus = await hr
    .post(route + '/hr/incentives')
    .send({ employeeId: mona, typeId: incentiveTypeId, date: `${month}-20` })
    .expect(201);
  const automatic = await hr
    .post(route + '/hr/incentives')
    .send({ employeeId: mona, typeId: perfectTypeId, date: `${month}-20` })
    .expect(400);
  expect(automatic.body.error).toBe('INCENTIVE_TYPE_AUTOMATIC');

  await payroll.post(`${route}/payroll/runs/${month}/calculate`).expect(200);
  const pending = await payroll.post(`${route}/payroll/runs/${month}/approve`).expect(409);
  expect(pending.body.error).toBe('PENDING_RECORDS');
  // The refused approval left the month open.
  await hr.put(`${route}/hr/attendance/${mona}/${month}`).send(attendance).expect(200);
  await hr
    .post(`${route}/hr/penalties/${second.body.data.id}/cancel`)
    .send({ reason: 'Excused' })
    .expect(200);
  await hr.post(`${route}/hr/incentives/${bonus.body.data.id}/approve`).expect(200);

  const run = await payroll
    .post(`${route}/payroll/runs/${month}/adjustments`)
    .send({ employeeId: mona, typeId: deductionTypeId, amount: 20000 })
    .expect(201);
  const line = run.body.data.lines.find(
    (l: { employee: { id: string } }) => l.employee.id === mona,
  );
  // A day is basic ÷ 26 = 307.69: 10,000 − absence 307.69 − penalty 307.69 + bonus 500.00 +
  // perfect attendance for the 16th–end only (the absence and leave are on the 10th and 11th):
  // half of a day, 153.85. No lateness or overtime bands and no tax scale are set yet.
  expect(line).toMatchObject({
    presentDays: 24,
    latenessAmount: 0,
    overtimeAmount: 0,
    incentiveAmount: 65385,
    gross: 1003847,
    employeeInsurance: 66000,
    employerInsurance: 112500,
    martyrFund: 502,
    // Tax comes last: gross − insurance 660.00 − the advance 200.00 − the fund 5.02.
    taxable: 917345,
    incomeTax: 0,
    otherDeductions: 20000,
    insuranceNumber,
  });
  expect(line.net).toBe(line.gross - line.employeeInsurance - line.martyrFund - 20000);
  const karimLine = run.body.data.lines.find(
    (l: { employee: { id: string } }) => l.employee.id === karim,
  );
  // Both halves perfect: half of 5,000 ÷ 26 each (96.16, rounded per half).
  expect(karimLine).toMatchObject({ incentiveAmount: 19232, employeeInsurance: 0, flags: [] });
});

test('approval locks the month; accounting returns it or marks it paid', async () => {
  const [mona] = employees as [string];
  const approved = await payroll.post(`${route}/payroll/runs/${month}/approve`).expect(200);
  expect(approved.body.data.status).toBe('APPROVED');
  const locked = await hr
    .put(`${route}/hr/attendance/${mona}/${month}`)
    .send(attendance)
    .expect(409);
  expect(locked.body.error).toBe('MONTH_LOCKED');
  await payroll.post(`${route}/payroll/runs/${month}/calculate`).expect(409);
  await payroll.get(`${route}/accounting/payroll`).expect(403);

  const review = await accounting.get(`${route}/accounting/payroll/${month}`).expect(200);
  expect(review.body.data).toMatchObject({ status: 'APPROVED', paidAt: null });
  expect(review.body.data).not.toHaveProperty('accrual');

  await accounting
    .post(`${route}/accounting/payroll/${month}/return`)
    .send({ reason: 'Check overtime' })
    .expect(200);
  await hr.put(`${route}/hr/attendance/${mona}/${month}`).send(attendance).expect(200);
  const draft = await payroll.get(`${route}/payroll/runs/${month}`).expect(200);
  expect(draft.body.data).toMatchObject({ status: 'DRAFT', returnReason: 'Check overtime' });

  await payroll.post(`${route}/payroll/runs/${month}/approve`).expect(200);
  const paid = await accounting.post(`${route}/accounting/payroll/${month}/pay`).expect(200);
  expect(paid.body.data.status).toBe('PAID');
  await accounting
    .post(`${route}/accounting/payroll/${month}/return`)
    .send({ reason: 'Too late' })
    .expect(409);
  const slip = await payroll.get(`${route}/payroll/runs/${month}/lines/${mona}`).expect(200);
  expect(slip.body.data.details.penalties).toHaveLength(1);
  // The quality award and perfect attendance for the 16th–end.
  expect(slip.body.data.details.incentives).toHaveLength(2);
});

test('an employee’s level brings its own attendance rules, penalty scale and incentive value', async () => {
  const level = await hr
    .post(route + '/hr/levels')
    .send({ nameEn: `Worker ${tag}`, nameAr: `عامل ${tag}` })
    .expect(201);
  levelId = level.body.data.id;
  const defaults = (await hr.get(route + '/hr/pay-rules').expect(200)).body.data;
  delete defaults.updatedAt;
  // Two days of pay for each day of absence at this level.
  await hr
    .put(`${route}/hr/levels/${levelId}/pay-rules`)
    .send({ ...defaults, absenceDayRate: 2 })
    .expect(200);
  const scaled = await hr
    .put(`${route}/hr/levels/${levelId}/penalties/${violationId}`)
    .send({ levels: [{ level: 1, action: 'DEDUCT_DAYS', days: 3 }] })
    .expect(200);
  expect(scaled.body.data.scales).toHaveLength(1);
  const bad = await hr
    .put(`${route}/hr/levels/${levelId}/incentives/${incentiveTypeId}`)
    .send({ value: 0 })
    .expect(400);
  expect(bad.body.error).toBe('INVALID_VALUE');
  await hr
    .put(`${route}/hr/levels/${levelId}/incentives/${incentiveTypeId}`)
    .send({ value: 75000 })
    .expect(200);

  const sara = await employee('Sara Nabil');
  await hr
    .put(`${route}/hr/employees/${sara}/pay`)
    .send({
      basicSalary: 600000,
      allowances: 0,
      insuranceStatus: 'NOT_INSURED',
      insuranceNumber: null,
      insuredWage: null,
      insuranceStartDate: null,
      levelId,
    })
    .expect(200);
  const profile = await hr.get(`${route}/hr/employees/${sara}`).expect(200);
  expect(profile.body.data.level).toMatchObject({ id: levelId });

  await hr
    .put(`${route}/hr/attendance/${sara}/${levelMonth}`)
    .send({ ...attendance, paidLeaveDates: [], lateEntries: [], overtimeEntries: [] })
    .expect(200);
  const penalty = await hr
    .post(route + '/hr/penalties')
    .send({ employeeId: sara, violationId, date: `${levelMonth}-07` })
    .expect(201);
  expect(penalty.body.data).toMatchObject({ level: 1, days: 3 });
  await hr.post(`${route}/hr/penalties/${penalty.body.data.id}/approve`).expect(200);
  const bonus = await hr
    .post(route + '/hr/incentives')
    .send({ employeeId: sara, typeId: incentiveTypeId, date: `${levelMonth}-15` })
    .expect(201);
  expect(bonus.body.data.value).toBe(75000);
  await hr.post(`${route}/hr/incentives/${bonus.body.data.id}/approve`).expect(200);

  const run = await payroll.post(`${route}/payroll/runs/${levelMonth}/calculate`).expect(200);
  const line = run.body.data.lines.find(
    (l: { employee: { id: string } }) => l.employee.id === sara,
  );
  // 6,000 ÷ 26 a day: 1 absent day × 2 = 461.54; 3 penalty days = 692.31; the level's 750.00
  // bonus, plus perfect attendance for the 16th–end (115.39).
  expect(line).toMatchObject({
    absenceAmount: 46154,
    penaltyAmount: 69231,
    incentiveAmount: 86539,
  });
  expect(line.employee.level).toMatchObject({ id: levelId });
  expect(run.body.data.rules.levels.map((l: { id: string }) => l.id)).toContain(levelId);

  // Back to the company rules: one absent day costs one day again.
  await hr.delete(`${route}/hr/levels/${levelId}/pay-rules`).expect(200);
  const again = await payroll.post(`${route}/payroll/runs/${levelMonth}/calculate`).expect(200);
  const back = again.body.data.lines.find(
    (l: { employee: { id: string } }) => l.employee.id === sara,
  );
  expect(back.absenceAmount).toBe(23077);
});

test('a ZK machine pushes punches; HR builds late days and absences from them', async () => {
  const serial = `ZK${tag}`.toUpperCase();
  const omar = await employee('Omar Fathy');
  await hr
    .put(`${route}/hr/employees/${omar}/pay`)
    .send({
      basicSalary: 600000,
      allowances: 0,
      insuranceStatus: 'NOT_INSURED',
      insuranceNumber: null,
      insuredWage: null,
      insuranceStartDate: null,
      levelId: null,
      fingerprintId: '00' + pin,
    })
    .expect(200);
  // The card shows the ID as the machines send it, without leading zeros.
  const cards = await hr
    .post(route + '/hr/employees/search')
    .send({ q: 'Omar Fathy ' + tag, match: 'all', rules: [] })
    .expect(200);
  expect(cards.body.data[0]).toMatchObject({ id: omar, fingerprintId: pin });
  const unknown = await request(machines).get(`/iclock/cdata?SN=${serial}`).expect(404);
  expect(unknown.text).toBe('UNKNOWN DEVICE');
  await hr
    .post(route + '/hr/attendance-devices')
    .send({ serialNumber: serial, name: 'Gate 1' })
    .expect(201);
  const options = await request(machines).get(`/iclock/cdata?SN=${serial}&options=all`).expect(200);
  expect(options.text).toContain(`GET OPTION FROM: ${serial}`);
  // May 2025: the 4th is a Sunday. 20 minutes late; 45 minutes late and 30 early; on time.
  const lines = [
    `${pin}\t2025-05-04 08:20:00\t0\t1\t0\t0`,
    `${pin}\t2025-05-04 16:05:00\t1\t1\t0\t0`,
    `${pin}\t2025-05-05 08:45:00\t0\t1\t0\t0`,
    `${pin}\t2025-05-05 15:30:00\t1\t1\t0\t0`,
  ].join('\n');
  const pushed = await request(machines)
    .post(`/iclock/cdata?SN=${serial}&table=ATTLOG&Stamp=1`)
    .set('Content-Type', 'text/plain')
    .send(lines)
    .expect(200);
  expect(pushed.text).toBe('OK: 4');
  // The same lines again, from the USB export: nothing new. Plus a long Tuesday (to 18:30) and a
  // Friday, a rest day, worked 09:00–13:00.
  const extra = [
    `${pin}\t2025-05-06 07:59:00\t0\t1\t0\t0`,
    `${pin}\t2025-05-06 18:30:00\t1\t1\t0\t0`,
    `${pin}\t2025-05-09 09:00:00\t0\t1\t0\t0`,
    `${pin}\t2025-05-09 13:00:00\t1\t1\t0\t0`,
  ];
  const imported = await hr
    .post(route + '/hr/attendance-devices/import')
    .send({ content: [lines, ...extra].join('\n') })
    .expect(200);
  expect(imported.body.data).toMatchObject({ read: 8, added: 4, skipped: 0 });

  // Company bands for this test only (none by default). Lateness: 15 minutes' grace, 15–30 → ¼,
  // 30–60 → ½, above → 1 day. Early leave: up to 60 → ¼, above → ½. Overtime: 1–2 hours → ¼,
  // above → ½.
  const rules = (await hr.get(route + '/hr/pay-rules').expect(200)).body.data;
  delete rules.updatedAt;
  await hr
    .put(route + '/hr/pay-rules')
    .send({
      ...rules,
      lateness: {
        graceMinutes: 15,
        bands: [
          { from: 15, to: 30, days: 0.25 },
          { from: 30, to: 60, days: 0.5 },
          { from: 60, to: null, days: 1 },
        ],
      },
      earlyLeave: {
        bands: [
          { from: 0, to: 60, days: 0.25 },
          { from: 60, to: null, days: 0.5 },
        ],
      },
      overtime: {
        eligible: true,
        minMinutes: 30,
        bands: [
          { from: 1, to: 2, days: 0.25 },
          { from: 2, to: null, days: 0.5 },
        ],
      },
    })
    .expect(200);

  // The daily view reads the punches as they are, before any build.
  const day = (body: object) => ({ match: 'all', rules: [], ...body });
  const daily = async (date: string, q = tag, search: object = {}) =>
    (
      await hr
        .post(`${route}/hr/attendance/daily`)
        .send(day({ date, q, ...search }))
        .expect(200)
    ).body.data as { employee: { id: string }; [key: string]: unknown }[];
  const sunday = await daily('2025-05-04');
  // Whoever came in is first.
  expect(sunday[0]).toMatchObject({
    employee: { id: omar },
    firstIn: '08:20',
    lastOut: '16:05',
    reason: null,
  });
  expect(sunday.slice(1).every((r) => r.firstIn === null && r.reason !== null)).toBe(true);
  const omarOn = async (date: string) => (await daily(date, 'Omar Fathy ' + tag))[0];
  // Worked on a rest day: still shown. The next Friday he did not come.
  expect(await omarOn('2025-05-09')).toMatchObject({ firstIn: '09:00', lastOut: '13:00' });
  expect(await omarOn('2025-05-16')).toMatchObject({ firstIn: null, reason: 'REST_DAY' });
  expect(await omarOn('2025-05-07')).toMatchObject({ firstIn: null, reason: 'NO_PUNCH' });
  // The directory's filters: every one must match, or any; and the employment dates still hold.
  const named = { field: 'fullName', condition: 'startsWith', values: ['omar fathy'] };
  const nobody = { field: 'jobTitle', condition: 'equals', values: ['Nobody ' + tag] };
  const ids = async (date: string, search: object) =>
    (await daily(date, tag, search)).map((r) => r.employee.id);
  expect(await ids('2025-05-04', { rules: [named] })).toEqual([omar]);
  expect(await ids('2025-05-04', { rules: [named, nobody] })).toEqual([]);
  expect(await ids('2025-05-04', { match: 'any', rules: [named, nobody] })).toEqual([omar]);
  expect(await ids('1990-01-01', { match: 'any', rules: [named, nobody] })).toEqual([]);
  // The day's own columns. Omar's shift is 08:00-17:00: 20 minutes late and 55 early on Sunday the
  // 4th, absent on the 7th, and neither on a Friday, a rest day, whether he came or not. In June
  // he forgets to punch out on the 1st and is on leave on the 2nd.
  await hr
    .post(route + '/hr/attendance-devices/import')
    .send({ content: `${pin}\t2025-06-01 08:00:00\t0\t1\t0\t0` })
    .expect(200);
  await hr
    .put(`${route}/hr/attendance/${omar}/2025-06`)
    .send({ ...attendance, absentDates: [], paidLeaveDates: [2], unpaidLeaveDates: [] })
    .expect(200);
  const omarIs = async (date: string, ...rules: object[]) =>
    (await ids(date, { rules: [named, ...rules] })).length === 1;
  const only = (field: string, condition: string, ...values: string[]) => ({
    field,
    condition,
    values,
  });
  expect(await omarOn('2025-05-04')).toMatchObject({ lateMinutes: 20, earlyMinutes: 55 });
  expect(await omarOn('2025-05-09')).toMatchObject({ lateMinutes: 0, earlyMinutes: 0 });
  const flags = ['absent', 'late', 'leftEarly', 'missingPunchOut', 'onLeave', 'noFingerprintId'];
  for (const [date, ...yes] of [
    ['2025-05-04', 'late', 'leftEarly'],
    ['2025-05-07', 'absent'],
    ['2025-05-09'],
    ['2025-05-16'],
    ['2025-06-01', 'missingPunchOut'],
    ['2025-06-02', 'onLeave'],
  ])
    for (const flag of flags) {
      const is = yes.includes(flag);
      expect([date, flag, await omarIs(date, only(flag, 'equals', 'yes'))]).toEqual([
        date,
        flag,
        is,
      ]);
      expect([date, flag, await omarIs(date, only(flag, 'equals', 'no'))]).toEqual([
        date,
        flag,
        !is,
      ]);
    }
  for (const [rule, is] of [
    [only('lateMinutes', 'atLeast', '20'), true],
    [only('lateMinutes', 'atLeast', '٢١'), false],
    [only('lateMinutes', 'between', '10', '20'), true],
    [only('lateMinutes', 'between', '1', '19'), false],
    [only('earlyMinutes', 'atLeast', '55'), true],
    [only('earlyMinutes', 'atLeast', '56'), false],
    // He has no level: he is not on this one.
    [only('levelId', 'equals', levelId), false],
    [only('levelId', 'notEquals', levelId), true],
  ] as const)
    expect([rule, await omarIs('2025-05-04', rule)]).toEqual([rule, is]);
  // "Any" reaches across the employee's columns and the day's, whichever side matches.
  const late = only('late', 'equals', 'yes');
  const absent = only('absent', 'equals', 'yes');
  const any = async (...rules: object[]) =>
    (await ids('2025-05-04', { match: 'any', rules })).includes(omar);
  expect(await any(nobody, late)).toBe(true);
  expect(await any(named, absent)).toBe(true);
  expect(await any(nobody, absent)).toBe(false);
  expect(await any(late, absent)).toBe(true);
  // The directory has no day to ask about.
  await hr
    .post(route + '/hr/employees/search')
    .send({ match: 'all', rules: [late] })
    .expect(400);
  const refused = [
    ...[
      only('lateMinutes', 'atLeast', '0'),
      only('lateMinutes', 'atLeast', '1441'),
      only('lateMinutes', 'between', '30', '20'),
      only('lateMinutes', 'equals', '20'),
      only('absent', 'equals', 'maybe'),
      only('absent', 'notEquals', 'yes'),
      only('levelId', 'equals', 'Supervisor'),
    ].map((rule) => ({ date: '2025-05-04', rules: [rule] })),
    { date: '2025-02-30' },
    { date: '2025-05-04', rules: [{ field: 'age', condition: 'contains', values: ['3'] }] },
  ];
  for (const body of refused)
    await hr.post(`${route}/hr/attendance/daily`).send(day(body)).expect(400);
  await payroll
    .post(`${route}/hr/attendance/daily`)
    .send(day({ date: '2025-05-04' }))
    .expect(403);

  const built = await hr.post(`${route}/hr/attendance/${punchMonth}/build`).expect(200);
  expect(built.body.data.built).toBeGreaterThanOrEqual(1);
  const sheet = await hr
    .get(`${route}/hr/attendance?month=${punchMonth}&q=${encodeURIComponent('Omar Fathy ' + tag)}`)
    .expect(200);
  const record = sheet.body.data[0].record;
  expect(record).toMatchObject({
    fromPunches: true,
    // The shift is 08:00–17:00. The Friday, a rest day, is not counted.
    lateEntries: [
      { day: 4, minutes: 20 },
      { day: 5, minutes: 45 },
    ],
    earlyEntries: [
      { day: 4, minutes: 55 },
      { day: 5, minutes: 90 },
    ],
    missingPunchDays: [],
    overtimeEntries: [{ day: 6, minutes: 90 }],
  });
  expect(record.noPunchDays).toHaveLength(23);
  // May 2025 has 26 working days (Saturday to Thursday); three were punched.
  expect(record.workDays).toBe(26);
  expect(record.absentDays).toBe(23);

  const run = await payroll.post(`${route}/payroll/runs/${punchMonth}/calculate`).expect(200);
  const line = run.body.data.lines.find(
    (l: { employee: { id: string } }) => l.employee.id === omar,
  );
  // A day is 6,000 ÷ 26 = 230.77. Late: 20 min → ¼, 45 → ½. Early: 55 min → ¼, 90 → ½.
  // Overtime: 1.5 hours on the 6th → ¼.
  expect(line).toMatchObject({
    latenessDays: 0.75,
    latenessAmount: 17308,
    earlyLeaveDays: 0.75,
    earlyLeaveAmount: 17308,
    overtimeDays: 0.25,
    overtimeAmount: 5769,
  });
});

test('HR asks a machine for past days: it takes the request once, sends the punches and answers', async () => {
  const serial = `ZF${tag}`.toUpperCase();
  const devices = route + '/hr/attendance-devices';
  const { id } = (await hr.post(devices).send({ serialNumber: serial, name: 'Gate F' }).expect(201))
    .body.data;
  const poll = async () =>
    (await request(machines).get(`/iclock/getrequest?SN=${serial}`).expect(200)).text;
  const answer = (body: string) =>
    request(machines).post(`/iclock/devicecmd?SN=${serial}`).send(body).expect(200);
  const status = async () =>
    (await hr.get(devices).expect(200)).body.data.find((d: { id: string }) => d.id === id).fetch;
  expect(await poll()).toBe('OK');
  expect(await status()).toBeNull();

  const ask = (from: string, to: string) => hr.post(`${devices}/${id}/fetch`).send({ from, to });
  await ask('2025-04-03', '2025-04-01').expect(400);
  await ask('2025-04-01', '2999-01-01').expect(400);
  await ask('2025-02-30', '2025-04-01').expect(400);
  await payroll
    .post(`${devices}/${id}/fetch`)
    .send({ from: '2025-04-01', to: '2025-04-02' })
    .expect(403);
  await ask('2025-04-01', '2025-04-02').expect(200);
  expect(await status()).toEqual({
    from: '2025-04-01',
    to: '2025-04-02',
    state: 'WAITING',
    added: 0,
  });
  expect(await poll()).toBe(
    'C:1:DATA QUERY ATTLOG StartTime=2025-04-01 00:00:00\tEndTime=2025-04-02 23:59:59',
  );
  // Handed out once.
  expect(await poll()).toBe('OK');
  // A machine sends no Content-Type. One punch is outside the days asked for.
  await request(machines)
    .post(`/iclock/cdata?SN=${serial}&table=ATTLOG&Stamp=1`)
    .unset('Content-Type')
    .send(
      `${pin}\t2025-04-01 08:00:00\t0\t1\n${pin}\t2025-04-02 23:59:59\t1\t1\n${pin}\t2025-04-03 08:00:00\t0\t1`,
    )
    .expect(200);
  expect(await status()).toMatchObject({ state: 'SENT', added: 2 });
  await answer('ID=1&Return=0&CMD=DATA');
  expect(await status()).toMatchObject({ state: 'DONE', added: 2 });

  // A new request replaces the last; a late answer to the old one changes nothing.
  await ask('2025-04-05', '2025-04-05').expect(200);
  expect(await poll()).toMatch(/^C:2:/);
  await answer('ID=1&Return=0&CMD=DATA');
  expect(await status()).toMatchObject({ state: 'SENT' });
  await answer('ID=2&Return=-1004&CMD=DATA');
  expect(await status()).toMatchObject({ state: 'REFUSED', added: 0 });

  await hr.patch(`${devices}/${id}`).send({ isActive: false }).expect(200);
  const blocked = await ask('2025-04-05', '2025-04-05').expect(409);
  expect(blocked.body.error).toBe('DEVICE_BLOCKED');
  await request(machines).get(`/iclock/getrequest?SN=${serial}`).expect(404);
});

test('the machines’ port serves /iclock alone, and the API’s port refuses it', async () => {
  const path = `/iclock/cdata?SN=ZK${tag.toUpperCase()}`;
  await request(machines).get(path).expect(200);
  for (const hidden of [path, path.replace('/iclock', '/ICLOCK'), '/iclock/getrequest?SN=1'])
    expect((await request(app.getHttpServer()).get(hidden).expect(404)).body.error).toBe(
      'NOT_FOUND',
    );
  await request(app.getHttpServer()).post(path).send('x').expect(404);
  for (const other of [route + '/auth/session', '/', '/iclock', '/iclockx/cdata'])
    expect((await request(machines).get(other).expect(404)).text).toBe('NOT FOUND');
  await request(machines)
    .post(route + '/auth/login')
    .send({})
    .expect(404);
});

test('a month is approved only once over, with attendance for everyone and no missing punch', async () => {
  const closing = '2025-07';
  const [mona] = employees as [string];
  const current = isoDay(cairoDay()).slice(0, 7);
  await payroll.post(`${route}/payroll/runs/${current}/calculate`).expect(200);
  const refused = async (m: string, code: string) => {
    const res = await payroll.post(`${route}/payroll/runs/${m}/approve`).expect(409);
    expect(res.body.error).toBe(code);
    // Refused: still a draft, and HR's month still open.
    expect((await payroll.get(`${route}/payroll/runs/${m}`).expect(200)).body.data.status).toBe(
      'DRAFT',
    );
    expect(await db.monthLock.count({ where: { tenantId: company, month: m } })).toBe(0);
  };
  await refused(current, 'MONTH_NOT_OVER');

  await payroll.post(`${route}/payroll/runs/${closing}/calculate`).expect(200);
  await refused(closing, 'ATTENDANCE_MISSING');
  await hr.post(`${route}/hr/attendance/${closing}/fill`).send({ workDays: 27 }).expect(200);
  const record = { ...attendance, absentDates: [], paidLeaveDates: [], lateEntries: [] };
  await hr
    .put(`${route}/hr/attendance/${mona}/${closing}`)
    .send({ ...record, missingPunchDays: [7] })
    .expect(200);
  await refused(closing, 'MISSING_PUNCHES');
  await hr.put(`${route}/hr/attendance/${mona}/${closing}`).send(record).expect(200);
  await payroll.post(`${route}/payroll/runs/${closing}/approve`).expect(200);
});

test('two approvals at once: one wins, and the month stays locked', async () => {
  const busy = '2025-06';
  const [mona] = employees as [string];
  await hr.post(`${route}/hr/attendance/${busy}/fill`).send({ workDays: 26 }).expect(200);
  await payroll.post(`${route}/payroll/runs/${busy}/calculate`).expect(200);
  // Slow enough that both are inside the approval together.
  const service = app.get(AttendanceService);
  const read = service.forMonth.bind(service);
  const slow = jest.spyOn(service, 'forMonth').mockImplementation(async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    return read(...args);
  });
  try {
    const approve = () => payroll.post(`${route}/payroll/runs/${busy}/approve`);
    const answers = await Promise.all([approve(), approve()]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect(answers.find((a) => a.status === 409)!.body.error).toBe('RUN_NOT_DRAFT');
  } finally {
    slow.mockRestore();
  }
  const run = await payroll.get(`${route}/payroll/runs/${busy}`).expect(200);
  expect(run.body.data.status).toBe('APPROVED');
  const locked = await hr
    .put(`${route}/hr/attendance/${mona}/${busy}`)
    .send(attendance)
    .expect(409);
  expect(locked.body.error).toBe('MONTH_LOCKED');
});

test('someone who left is paid to the last working day, then is off attendance and payroll', async () => {
  const nour = await employee('Nour Leaver');
  await hr
    .put(`${route}/hr/employees/${nour}/pay`)
    .send({
      basicSalary: 600000,
      allowances: 0,
      insuranceStatus: 'NOT_INSURED',
      insuranceNumber: null,
      insuredWage: null,
      insuranceStartDate: null,
    })
    .expect(200);
  const end = (endDate: unknown, agent = hr) =>
    agent.put(`${route}/hr/employees/${nour}/end-date`).send({ endDate });
  expect((await end('2024-12-31').expect(400)).body.error).toBe('END_BEFORE_START');
  await end('2025-02-30').expect(400);
  await end('2025-08-10', payroll).expect(403);
  // August's sheet is saved before the last working day is known: the later days are absences.
  const later = [11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28, 30, 31];
  await hr
    .put(`${route}/hr/attendance/${nour}/2025-08`)
    .send({
      ...attendance,
      absentDates: later,
      paidLeaveDates: [],
      lateEntries: [],
      overtimeEntries: [],
    })
    .expect(200);
  // The database refuses it past the API too.
  await expect(
    db.employee.update({ where: { id: nour }, data: { endDate: new Date('2024-12-31') } }),
  ).rejects.toThrow();
  expect((await end('2025-08-10').expect(200)).body.data).toEqual({
    endDate: '2025-08-10',
    status: 'left',
  });
  const profile = await hr.get(`${route}/hr/employees/${nour}`).expect(200);
  expect(profile.body.data).toMatchObject({ endDate: '2025-08-10', status: 'left' });

  const line = async (m: string) =>
    (await payroll.post(`${route}/payroll/runs/${m}/calculate`).expect(200)).body.data.lines.find(
      (l: { employee: { id: string } }) => l.employee.id === nour,
    );
  const onSheet = async (m: string) =>
    (
      await hr
        .get(`${route}/hr/attendance?month=${m}&q=${encodeURIComponent('Nour Leaver ' + tag)}`)
        .expect(200)
    ).body.data.length;
  // August: 21 days after the 10th, three of them Fridays: 18 at 6,000 ÷ 26.
  // The sheet's absences on those same days are not taken a second time: 1,846.15 is left, plus half
  // a day (115.39) of perfect attendance for the 1st–15th.
  expect(await line('2025-08')).toMatchObject({
    daysAfterEnd: 18,
    afterEndAmount: 415385,
    absentDays: 0,
    absenceAmount: 0,
    gross: 196154,
  });
  expect(await onSheet('2025-08')).toBe(1);
  expect(await line('2025-09')).toBeUndefined();
  expect(await onSheet('2025-09')).toBe(0);
  await hr.post(`${route}/hr/attendance/2025-09/fill`).send({ workDays: 26 }).expect(200);
  expect(await db.attendanceMonth.count({ where: { employeeId: nour, month: '2025-09' } })).toBe(0);

  // The directory finds them as gone, not as started.
  const search = async (status: string) =>
    (
      await hr
        .post(route + '/hr/employees/search')
        .send({
          q: 'Nour Leaver ' + tag,
          match: 'all',
          rules: [{ field: 'status', condition: 'equals', values: [status] }],
          page: 1,
          limit: 12,
        })
        .expect(200)
    ).body.data.map((e: { status: string }) => e.status);
  expect(await search('left')).toEqual(['left']);
  expect(await search('started')).toEqual([]);
  // They stay after all.
  await end(null).expect(200);
  expect(await line('2025-09')).toMatchObject({ daysAfterEnd: 0 });
});

test('another company sees none of it, and its own month stays open', async () => {
  otherCompany = (
    await db.tenant.create({
      data: { nameEn: `Other ${tag}`, nameAr: `أخرى ${tag}` },
      select: { id: true },
    })
  ).id;
  const outsider = await signIn(['hr', 'payroll', 'accounting'], otherCompany);
  const [mona] = employees as [string];
  // This company's March is paid and locked; the other company's run, sheet and review are empty.
  await outsider.get(`${route}/payroll/runs/${month}`).expect(404);
  await outsider.get(`${route}/payroll/runs/${month}/lines/${mona}`).expect(404);
  await outsider.get(`${route}/accounting/payroll/${month}`).expect(404);
  expect((await outsider.get(`${route}/accounting/payroll`).expect(200)).body.data).toEqual([]);
  const sheet = await outsider
    .get(`${route}/hr/attendance?month=${month}&q=${encodeURIComponent(tag)}`)
    .expect(200);
  expect(sheet.body.data).toEqual([]);
  // Nor can it write to this company's employees, rules or machines.
  await outsider.put(`${route}/hr/attendance/${mona}/${levelMonth}`).send(attendance).expect(404);
  const penalty = await outsider
    .post(route + '/hr/penalties')
    .send({ employeeId: mona, violationId, date: `${levelMonth}-03` })
    .expect(400);
  expect(penalty.body.error).toBe('VIOLATION_NOT_FOUND');
  await outsider.get(`${route}/hr/levels/${levelId}/rules`).expect(404);
  const rules = (await outsider.get(route + '/hr/pay-rules').expect(200)).body.data;
  expect(rules).toMatchObject({ updatedAt: null, lateness: { graceMinutes: 0, bands: [] } });
  expect((await outsider.get(route + '/hr/attendance-devices').expect(200)).body.data).toEqual([]);
  const serial = await outsider
    .post(route + '/hr/attendance-devices')
    .send({ serialNumber: `ZK${tag}`.toUpperCase(), name: 'Copy' })
    .expect(409);
  expect(serial.body.error).toBe('DEVICE_SERIAL_TAKEN');
  // The lock is this company's: the other company records the same month.
  const department = (
    await db.department.create({
      data: { tenantId: otherCompany, nameEn: `Other ${tag}`, nameAr: `أخرى ${tag}`, sortOrder: 1 },
      select: { id: true },
    })
  ).id;
  const hoda = await employee('Hoda Samir', otherCompany, department);
  const [machine] = (await hr.get(route + '/hr/attendance-devices').expect(200)).body.data;
  await outsider
    .post(`${route}/hr/attendance-devices/${machine.id}/fetch`)
    .send({ from: '2025-04-01', to: '2025-04-01' })
    .expect(404);
  await outsider.put(`${route}/hr/attendance/${hoda}/${month}`).send(attendance).expect(200);
});
