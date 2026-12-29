import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomInt, randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { payBaseMax, type Permission } from '@cottonil/shared';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { AuthRepository } from '../src/core/auth/auth.repository';
import { DatabaseService } from '../src/database/database.service';
import { EmployeesRepository } from '../src/modules/hr/employees/employees.repository';
import { TENANT } from './tenant';

/*
 * What the API refuses, limits, logs and records (docs/plans/2026-12-24-audit-fixes.md, section B).
 * It shares one database with hr.e2e.ts, so every fixture is random and nothing counts whole tables.
 */

const route = '/api/v1',
  login = route + '/auth/login',
  people = route + '/hr/employees',
  departments = route + '/hr/departments',
  payTypes = route + '/hr/payroll/item-types',
  lookup = route + '/hr/payroll/employees',
  preview = route + '/hr/payroll/preview';
const password = randomUUID();

let app: INestApplication, db: DatabaseService;
let api: ReturnType<typeof request.agent>, operator: string;

const start = async () => {
  const started = setup(await NestFactory.create(AppModule, { logger: false }));
  await started.init();
  return started;
};
const email = () => `${randomUUID()}@cottonil.example`;
const tagged = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

/** A new operator, signed in once. */
async function person(permissions: Permission[] = []) {
  const user = await db.user.create({
    data: {
      tenantId: TENANT,
      email: email(),
      passwordHash: await hash(password, 4),
      displayName: 'Hardening',
      permissions,
    },
  });
  const agent = request.agent(app.getHttpServer());
  await agent.post(login).send({ email: user.email, password }).expect(200);
  return { id: user.id, email: user.email, agent };
}

beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = await start();
  db = app.get(DatabaseService);
  const demo = await person(['hr', 'payroll']);
  api = demo.agent;
  operator = demo.id;
});
afterAll(async () => {
  await app?.close();
});
afterEach(() => jest.restoreAllMocks());

const department = async () =>
  (
    await api
      .post(departments)
      .send({ nameEn: tagged('Hardening'), nameAr: tagged('تحصين') })
      .expect(201)
  ).body.data as { id: string; nameEn: string; nameAr: string; sortOrder: number };

/** A synthetic employee written straight to the table. */
const employee = async (startDate: string) =>
  db.employee.create({
    data: {
      tenantId: TENANT,
      fullName: tagged('Hardening Employee'),
      nationalId: '8' + String(randomInt(10 ** 13)).padStart(13, '0'),
      birthDate: new Date('1990-01-01'),
      departmentId: (await department()).id,
      jobTitle: 'Machinist',
      startDate: new Date(startDate),
      createdBy: operator,
      requestKey: randomUUID(),
      fingerprint: 'fixture',
    },
    select: { id: true, code: true, fullName: true },
  });
const pay = (employeeId: string, extra: object = {}) =>
  api
    .post(preview)
    .send({ employeeId, month: '2026-12', base: 800000, additions: [], deductions: [], ...extra });

describe('refused input and the error log', () => {
  test('Prisma failure logged without the value that caused it', async () => {
    const { id } = await employee('2026-01-01');
    const secret = `Mona ${randomUUID()}`;
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    let thrown: Error | undefined;
    // A real database error whose message quotes the value.
    jest.spyOn(app.get(EmployeesRepository), 'startDate').mockImplementationOnce(async () => {
      try {
        return await db.$queryRaw`SELECT CAST(${secret}::text AS integer)`;
      } catch (err) {
        thrown = err as Error;
        throw err;
      }
    });
    const res = await pay(id).expect(500);
    expect(res.body.error).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain(secret);
    expect(thrown?.message).toContain(secret);
    expect(log).toHaveBeenCalledTimes(1);
    const [line, stack] = log.mock.calls[0].map(String);
    expect(line).toBe('POST /api/v1/hr/payroll/preview 500 PrismaClientKnownRequestError P2010');
    expect(stack).toMatch(/^\s+at /);
    expect(line + stack).not.toContain(secret);
    expect(line + stack).not.toContain(id);
  });

  test('NUL in name, search, path: 400 INVALID_INPUT, never a 500', async () => {
    const rule = { field: 'fullName', condition: 'contains', values: ['a\0b'] };
    for (const res of [
      await api.post(departments).send({ nameEn: 'Cut\0ting', nameAr: 'تجربة' }),
      await api.get(lookup + '?q=%00'),
      await api.get(departments + '?q=a%00b'),
      await api.post(people + '/search').send({ match: 'all', rules: [rule] }),
      await api.get(people + '/%00'),
      await api.patch(payTypes + '/a%00b').send({ nameEn: 'x' }),
      await request(app.getHttpServer()).post(login).send({ email: 'a\0@b.example', password }),
    ])
      expect([res.status, res.body.error]).toEqual([400, 'INVALID_INPUT']);
  });

  test('300 KB body → 413', async () => {
    const res = await api
      .post(departments)
      .send({ nameEn: 'a'.repeat(300_000), nameAr: 'تجربة' })
      .expect(413);
    expect(res.body).toMatchObject({ success: false, statusCode: 413, error: 'BODY_TOO_LARGE' });
    // The directory search takes long lists: 300 KB reaches its own checks, 700 KB does not.
    const search = (size: number) =>
      api.post(people + '/search').send({ match: 'all', rules: [], extra: 'a'.repeat(size) });
    expect((await search(300_000).expect(400)).body.error).toBe('INVALID_INPUT');
    expect((await search(700_000).expect(413)).body.error).toBe('BODY_TOO_LARGE');
  });
});

describe('request limits', () => {
  test('11th attempt on one account refused while another account signs in', async () => {
    const target = await person(); // The first attempt.
    const attempt = (typed: string, secret: string) =>
      request(app.getHttpServer()).post(login).send({ email: typed, password: secret });
    for (let n = 2; n <= 10; n++) await attempt(target.email, 'wrong').expect(401);
    // However the email is typed, and even with the right password.
    for (const typed of [target.email, ` ${target.email.toUpperCase()} `]) {
      const refused = await attempt(typed, password).expect(429);
      expect(refused.body.error).toBe('RATE_LIMITED');
      expect(refused.get('Set-Cookie')).toBeUndefined();
      const wait = Number(refused.get('Retry-After'));
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(60);
    }
    // From the same address: another account signs in, and the limited person's session still works.
    await person();
    await target.agent.get(route + '/auth/me').expect(200);
  });

  test('spoofed X-Forwarded-For does not buy new attempts', async () => {
    const target = await person();
    const attempt = (n: number) =>
      request(app.getHttpServer())
        .post(login)
        .set('X-Forwarded-For', `203.0.113.${n}`)
        .send({ email: target.email, password: 'wrong' });
    for (let n = 2; n <= 10; n++) await attempt(n).expect(401);
    await attempt(11).expect(429);
  });

  /** Sign-ins without a password (a quick 400), each about another account; the last one's status. */
  async function manyAccounts(server: INestApplication, forwardedFor: (n: number) => string) {
    const attempt = (n: number) =>
      request(server.getHttpServer())
        .post(login)
        .set('X-Forwarded-For', forwardedFor(n))
        .send({ email: email() });
    for (let n = 1; n <= 200; n++) await attempt(n).expect(400);
    return (await attempt(201)).status;
  }

  test('one address gets 200 sign-ins a minute whatever X-Forwarded-For it sends', async () => {
    // Its own app: the counters live in the app, and this uses up the address.
    const own = await start();
    try {
      expect(await manyAccounts(own, (n) => `203.0.113.${n}`)).toBe(429);
    } finally {
      await own.close();
    }
  });

  test('behind a trusted proxy the address is the one the proxy added, not the one the client sent', async () => {
    const before = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = 'loopback';
    const own = await start().finally(() => {
      if (before === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = before;
    });
    try {
      expect(await manyAccounts(own, (n) => `192.0.2.${n}, 203.0.113.7`)).toBe(429);
      await request(own.getHttpServer())
        .post(login)
        .set('X-Forwarded-For', '192.0.2.1, 203.0.113.8')
        .send({ email: email() })
        .expect(400);
    } finally {
      await own.close();
    }
  });

  test('junk requests without a session never stop others renewing, signing out or reaching sign-in', async () => {
    const colleague = await person();
    const own = await start();
    try {
      const agent = request.agent(own.getHttpServer());
      await agent.post(login).send({ email: colleague.email, password }).expect(200);
      const junk = (path: string) =>
        path === '/auth/me'
          ? request(own.getHttpServer()).get(route + path)
          : request(own.getHttpServer()).post(route + path);
      for (const [path, answer] of [
        ['/auth/me', 401],
        ['/auth/refresh', 401],
        ['/auth/logout', 200],
      ] as const)
        for (let n = 1; n <= 201; n++) await junk(path).expect(answer);
      await agent.post(route + '/auth/refresh').expect(200);
      await agent.post(route + '/auth/logout').expect(200);
    } finally {
      await own.close();
    }
  });

  test('one dead session cookie is still limited', async () => {
    const dead = () =>
      request(app.getHttpServer())
        .post(route + '/auth/refresh')
        .set('Cookie', `cottonil_refresh=${cookie}`);
    const cookie = randomUUID();
    for (let n = 1; n <= 120; n++) await dead().expect(401);
    await dead().expect(429);
  });

  test('a session cookie does not lift the address limit on sign-in', async () => {
    const own = await start();
    try {
      const attempt = (n: number) =>
        request(own.getHttpServer())
          .post(login)
          .set('Cookie', `cottonil_refresh=${n}`)
          .send({ email: email() });
      for (let n = 1; n <= 200; n++) await attempt(n).expect(400);
      await attempt(201).expect(429);
    } finally {
      await own.close();
    }
  });

  test('a signed-in person has 120 requests a minute on a route; a colleague at the same address is not limited', async () => {
    const [busy, colleague] = [await person(), await person()];
    const me = route + '/auth/me';
    for (let n = 1; n <= 120; n++) await busy.agent.get(me).expect(200);
    expect((await busy.agent.get(me).expect(429)).body.error).toBe('RATE_LIMITED');
    await colleague.agent.get(me).expect(200);
  });
});

describe('sessions', () => {
  test('refresh writes no audit row, sign-in and sign-out still do', async () => {
    const { id, agent } = await person();
    const actions = async () =>
      (await db.audit.findMany({ where: { userId: id }, select: { action: true } }))
        .map((entry) => entry.action)
        .sort();
    expect(await actions()).toEqual(['auth.session.created']);
    await agent.post(route + '/auth/refresh').expect(200);
    await agent.post(route + '/auth/refresh').expect(200);
    expect(await actions()).toEqual(['auth.session.created']);
    await agent.post(route + '/auth/logout').expect(200);
    expect(await actions()).toEqual(['auth.session.created', 'auth.session.revoked']);
  });

  test('expired session purged, live one kept', async () => {
    const [gone, live] = [await person(), await person()];
    await db.session.updateMany({
      where: { userId: gone.id },
      data: { accessExpiresAt: new Date(0), refreshExpiresAt: new Date(Date.now() - 1000) },
    });
    // An access that ran out is not the end of a session: its refresh still renews it.
    await db.session.updateMany({
      where: { userId: live.id },
      data: { accessExpiresAt: new Date(0) },
    });
    await app.get(AuthRepository).purgeExpired();
    expect(await db.session.count({ where: { userId: gone.id } })).toBe(0);
    expect(await db.session.count({ where: { userId: live.id } })).toBe(1);
    await live.agent.post(route + '/auth/refresh').expect(200);
  });
});

describe('managed lists', () => {
  const item = async (extra: object = {}) =>
    (
      await api
        .post(payTypes)
        .send({
          kind: 'ADDITION',
          nameEn: tagged('Hardening type'),
          nameAr: tagged('نوع تحصين'),
          ...extra,
        })
        .expect(201)
    ).body.data as { id: string; nameEn: string; nameAr: string };
  const trail = (recordId: string, action: string) =>
    db.audit.findMany({ where: { recordId, action }, select: { userId: true, changes: true } });

  test('`allowance transport` finds Transport allowance', async () => {
    const tag = randomUUID().slice(0, 8);
    const allowance = await item({
      nameEn: `Transport allowance ${tag}`,
      nameAr: `بدل الانتقال ${tag}`,
    });
    const found = async (list: string, q: string) =>
      (await api.get(`${list}?q=${encodeURIComponent(q)}`).expect(200)).body.data;
    for (const q of [
      `allowance transport ${tag}`,
      `trans ${tag} ALLOW`,
      `transportallowance${tag}`,
      `الإنتقال بدل ${tag}`,
      `بدلالانتقال ${tag}`,
    ])
      expect({ q, found: await found(payTypes, q) }).toEqual({ q, found: [allowance] });
    // A missing word, or words split between the two names, is no match.
    for (const q of [`allowance housing ${tag}`, `allowance بدل ${tag}`, `% ${tag}`])
      expect({ q, found: await found(payTypes, q) }).toEqual({ q, found: [] });

    const control = (
      await api
        .post(departments)
        .send({ nameEn: `Quality control ${tag}`, nameAr: `مراقبة الجودة ${tag}` })
        .expect(201)
    ).body.data;
    expect(await found(departments, `control quality ${tag}`)).toEqual([control]);
    expect(await found(departments, `الجوده مراقبه ${tag}`)).toEqual([control]);
  });

  test('rename audited with old and new', async () => {
    const before = await department();
    const nameEn = tagged('Renamed');
    await api.patch(`${departments}/${before.id}`).send({ nameEn }).expect(200);
    expect(await trail(before.id, 'hr.department.updated')).toEqual([
      { userId: operator, changes: [{ field: 'nameEn', before: before.nameEn, after: nameEn }] },
    ]);
    // The creation row stays as it was: who and when, no values.
    expect(await trail(before.id, 'hr.department.created')).toEqual([
      { userId: operator, changes: null },
    ]);
  });

  test('hide audited', async () => {
    const { id } = await department();
    await api.patch(`${departments}/${id}`).send({ isActive: false }).expect(200);
    expect(await trail(id, 'hr.department.updated')).toEqual([
      { userId: operator, changes: [{ field: 'isActive', before: true, after: false }] },
    ]);
  });

  test('a changed default amount and position are audited in piastres and numbers', async () => {
    const { id } = await item({ defaultAmount: 30000, sortOrder: 9100 });
    await api
      .patch(`${payTypes}/${id}`)
      .send({ defaultAmount: 45050, sortOrder: 9101 })
      .expect(200);
    const [{ changes }] = await trail(id, 'payroll.item_type.updated');
    expect(changes).toEqual([
      { field: 'sortOrder', before: 9100, after: 9101 },
      { field: 'defaultAmount', before: 30000, after: 45050 },
    ]);
  });
});

describe('pay preview rules', () => {
  test('month before start refused, start month accepted on its last day, later month accepted', async () => {
    const { id, code, fullName } = await employee('2026-11-30');
    const refused = await pay(id, { month: '2026-10' }).expect(400);
    expect(refused.body.error).toBe('MONTH_BEFORE_START');
    expect(refused.body.data).toBeUndefined();
    // Neither the refusal nor the lookup says when they started.
    expect(JSON.stringify(refused.body)).not.toContain('2026-11');
    const [found] = (await api.get(`${lookup}?q=${code}`).expect(200)).body.data;
    expect(found).toMatchObject({ id, fullName });
    expect(Object.keys(found).sort()).toEqual(['code', 'department', 'fullName', 'id']);
    for (const month of ['2026-11', '2026-12', '2027-01'])
      expect((await pay(id, { month }).expect(200)).body.data).toMatchObject({
        month,
        net: 800000,
      });
  });

  test('base 0, 1 piastre, the cap, cap + 1', async () => {
    const { id } = await employee('2026-01-01');
    expect(payBaseMax).toBe(100_000_000);
    for (const base of [0, payBaseMax + 1])
      expect((await pay(id, { base }).expect(400)).body.error).toBe('INVALID_INPUT');
    for (const base of [1, payBaseMax])
      expect((await pay(id, { base }).expect(200)).body.data).toMatchObject({ base, net: base });
  });
});
