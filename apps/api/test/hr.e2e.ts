import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createHash, randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import sharp from 'sharp';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { DatabaseService } from '../src/database/database.service';

let app: INestApplication, db: DatabaseService;
let api: ReturnType<typeof request.agent>, hr: typeof api, payroll: typeof api;
let operator: string, other: string, employeeId: string;
const password = randomUUID();
const route = '/api/v1',
  people = route + '/hr/employees',
  scans = route + '/hr/scans',
  preview = route + '/hr/payroll/preview';
const hire = {
  confirmed: true,
  fullName: 'مريم علي',
  birthDate: '1998-06-17',
  department: 'QA',
  jobTitle: 'Inspector',
  startDate: '2026-12-01',
  nationalId: '00000000000001',
  scanIds: [] as string[],
};
const line = (amount: number) => ({ amount, label: 'Manual' });
const pay = () => ({
  employeeId,
  month: '2026-12',
  base: 800000,
  additions: [line(30000), line(20000)],
  deductions: [line(12550)],
});
const post = (data: object, key: string = randomUUID()) =>
  api.post(people).set('Idempotency-Key', key).send(data);
beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = setup(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  db = app.get(DatabaseService);
  for (const [name, permissions] of [
    ['demo', ['hr', 'payroll']],
    ['hr', ['hr']],
    ['payroll', ['payroll']],
  ] as const) {
    const email = name + '@cottonil.example';
    const user = await db.user.create({
      data: {
        email,
        passwordHash: await hash(password, 4),
        displayName: name,
        permissions: [...permissions],
      },
    });
    const agent = request.agent(app.getHttpServer());
    await agent
      .post(route + '/auth/login')
      .send({ email, password })
      .expect(200);
    if (name === 'demo') {
      operator = user.id;
      api = agent;
    } else if (name === 'hr') {
      other = user.id;
      hr = agent;
    } else payroll = agent;
  }
  const initial = await post({ ...hire, nationalId: '00000000000000' }).expect(201);
  employeeId = initial.body.data.id;
});
afterAll(async () => {
  await app?.close();
});
test('S1 separate HR and payroll access', async () => {
  const anon = request(app.getHttpServer());
  for (const res of [
    await anon.get(people).expect(401),
    await anon.post(preview).send(pay()).expect(401),
  ])
    expect(res.body.error).toBe('SESSION_REQUIRED');
  const list = await hr.get(people + '?q=مريم&limit=1').expect(200);
  expect(list.body.meta.total).toBe(1);
  expect(list.body.data[0]).not.toHaveProperty('nationalId');
  await payroll.get(people).expect(403);
  await hr.post(preview).send(pay()).expect(403);
  await payroll.post(preview).send(pay()).expect(200);
});
test('S2 confirm manual entry', async () => {
  await post({ ...hire, confirmed: false }).expect(400);
  await api.post(people).send(hire).expect(400);
  const created = await post(hire).expect(201);
  expect(created.body.data.code).toMatch(/^EMP-\d+$/);
  expect(await db.user.count()).toBe(3);
});
test('S3 reject foreign and expired scans', async () => {
  for (const [userId, offset] of [
    [other, 60000],
    [operator, -60000],
  ] as const) {
    const scan = await db.scan.create({
      data: { userId, kind: 'nationalId', expiresAt: new Date(Date.now() + offset) },
    });
    await post({ ...hire, nationalId: '00000000000002', scanIds: [scan.id] }).expect(404);
  }
});
test('S4 replay after real scan consumption', async () => {
  const documents = [
    {
      kind: 'nationalId',
      lines: ['Name: Sara Adel', 'National ID: 01234567890123', 'DOB: 1998-06-17'],
    },
    {
      kind: 'birthCertificate',
      lines: [
        'Father ID: 01234567890124',
        'Child ID: 01234567890123',
        'Name: Sara Adel',
        'DOB: 1998-06-17',
      ],
    },
  ];
  const ids = await Promise.all(
    documents.map(async ({ kind, lines }) => {
      const text = lines
        .map((line, index) => `<text x="65" y="${90 + 95 * index}">${line}</text>`)
        .join('');
      const png = await sharp(
        Buffer.from(
          `<svg width="1300" height="${95 * lines.length + 55}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><g font-size="64" font-family="Arial,sans-serif">${text}</g></svg>`,
        ),
      )
        .png()
        .toBuffer();
      const { body } = await api
        .post(scans)
        .field('kind', kind)
        .attach('image', png, 'sample.png')
        .expect(201);
      expect(body.data.fields).toContainEqual(
        expect.objectContaining({
          field: 'nationalId',
          value: '01234567890123',
          needsReview: true,
        }),
      );
      return body.data.scanId as string;
    }),
  );
  const data = { ...hire, nationalId: '01234567890123', scanIds: ids },
    key = randomUUID();
  const [one, two] = await Promise.all([post(data, key).expect(201), post(data, key).expect(201)]);
  expect(one.body.data).toEqual(two.body.data);
  expect(one.body.data.code).toMatch(/^EMP-\d+$/);
  expect(await db.scan.count({ where: { id: { in: ids } } })).toBe(0);
  expect(
    await db.audit.count({ where: { recordId: one.body.data.id, action: 'hr.employee.created' } }),
  ).toBe(1);
  const changed = await post({ ...data, jobTitle: 'Manager' }, key).expect(409);
  expect(changed.body.error).toBe('KEY_REUSED');
});
test('S5 concurrent duplicate in two digit sets', async () => {
  const responses = await Promise.all(
    ['٠٠٠٠٠٠٠٠٠٠٠٠٠٣', '00000000000003'].map((nationalId) => post({ ...hire, nationalId })),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  const fail = responses.find((r) => r.status === 409)!;
  expect(fail.body.error).toBe('DUPLICATE_ID');
  expect(fail.body.data).toBeUndefined();
});
test('S6 preview twice and remove adjustments', async () => {
  for (let i = 0; i < 2; i++)
    expect((await api.post(preview).send(pay()).expect(200)).body.data).toMatchObject({
      totalAdditions: 50000,
      totalDeductions: 12550,
      net: 837450,
    });
  expect(
    (
      await api
        .post(preview)
        .send({ ...pay(), additions: [], deductions: [] })
        .expect(200)
    ).body.data.net,
  ).toBe(800000);
});
test('S7 preserve a negative net', async () => {
  expect(
    (
      await api
        .post(preview)
        .send({ ...pay(), base: 10000, additions: [], deductions: [line(10000), line(1)] })
        .expect(200)
    ).body.data.net,
  ).toBe(-1);
});
test('S8 reject invalid money', async () => {
  for (const additions of [
    [line(-1)],
    [line(0.5)],
    [line(Number.MAX_SAFE_INTEGER), line(1)],
    [null],
    [[]],
  ]) {
    const result = await api
      .post(preview)
      .send({ ...pay(), additions })
      .expect(400);
    expect(result.body.error).toBe('INVALID_INPUT');
  }
});
test('reject bad uploads and cross-origin writes', async () => {
  const bad = await api
    .post(scans)
    .field('kind', 'nationalId')
    .attach('image', Buffer.from('bad'), 'fake.png')
    .expect(415);
  expect(bad.body.error).toBe('UNSUPPORTED_IMAGE');
  await api.post(preview).set('Origin', 'https://other.example').send(pay()).expect(403);
});
test('rotate sessions and revoke on logout', async () => {
  await api.get(route + '/auth/me').expect(200);
  await api.post(route + '/auth/refresh').expect(200);
  await api.post(route + '/auth/logout').expect(200);
  await api.get(route + '/auth/me').expect(401);
  await api.post(route + '/auth/refresh').expect(401);
});

async function freshCookies() {
  const login = await request(app.getHttpServer())
    .post(route + '/auth/login')
    .send({ email: 'demo@cottonil.example', password })
    .expect(200);
  const cookies = login.get('Set-Cookie') as unknown as string[];
  function get(name: string) {
    const pair = cookies.find((c) => c.startsWith(name + '='))?.split(';')[0];
    if (!pair) throw Error('Missing session cookie');
    return pair;
  }
  return { access: get('cottonil_access'), refresh: get('cottonil_refresh') };
}

test('logout after expiry clears cookies, revokes the saved refresh credential only once and leaves other sessions active', async () => {
  const otherSession = await freshCookies();
  const { access, refresh } = await freshCookies();
  const accessHash = createHash('sha256').update(access.split('=')[1]).digest('hex');
  const session = await db.session.update({
    where: { accessHash },
    data: { accessExpiresAt: new Date(0) },
  });
  const client = request(app.getHttpServer());
  await client
    .get(route + '/auth/me')
    .set('Cookie', access)
    .expect(401);
  await client
    .post(route + '/auth/logout')
    .set('Origin', 'https://other.example')
    .set('Cookie', refresh)
    .expect(403);
  expect(await db.session.count({ where: { id: session.id } })).toBe(1);
  for (const cookie of [refresh, refresh, 'cottonil_access=invalid']) {
    const response = await client
      .post(route + '/auth/logout')
      .set('Cookie', cookie)
      .expect(200);
    expect(response.body.data).toEqual({ signedOut: true });
    const cleared = response.get('Set-Cookie') as unknown as string[];
    for (const [name, path] of [
      ['cottonil_access', '/api/v1'],
      ['cottonil_refresh', '/api/v1/auth'],
    ]) {
      expect(
        cleared.some(
          (line) =>
            line.startsWith(name + '=;') &&
            line.includes('Path=' + path + ';') &&
            line.includes('Expires=Thu, 01 Jan 1970'),
        ),
      ).toBe(true);
    }
  }
  await client.post(route + '/auth/logout').expect(200);
  await client
    .post(route + '/auth/refresh')
    .set('Cookie', refresh)
    .expect(401);
  expect(
    await db.audit.count({
      where: { action: 'auth.session.revoked', recordId: session.id, userId: operator },
    }),
  ).toBe(1);
  await client
    .post(route + '/auth/refresh')
    .set('Cookie', otherSession.refresh)
    .expect(200);
});

test('logout uses a valid access cookie if refresh is malformed', async () => {
  const { access, refresh } = await freshCookies();
  const client = request(app.getHttpServer());
  await client
    .post(route + '/auth/logout')
    .set('Cookie', access + '; cottonil_refresh=invalid')
    .expect(200);
  await client
    .post(route + '/auth/refresh')
    .set('Cookie', refresh)
    .expect(401);
  await client
    .get(route + '/auth/me')
    .set('Cookie', access)
    .expect(401);
});

test('HR directory combines filters before pagination and masks national IDs', async () => {
  const search = people + '/search';
  const rules = [
    { field: 'nationalId', condition: 'oneOf', values: ['٠٠٠٠٠٠٠٠٠٠٠٠٠٠', '99999999999999'] },
    { field: 'startDate', condition: 'between', values: [hire.startDate, hire.startDate] },
    { field: 'department', condition: 'equals', values: ['qa'] },
  ];
  const query = { rules, match: 'all', limit: 1, page: 1 };
  await request(app.getHttpServer()).post(search).send(query).expect(401);
  await payroll.post(search).send(query).expect(403);
  await payroll.get(people + '/' + employeeId).expect(403);
  const response = await hr.post(search).send(query).expect(200);
  expect(response.body.meta.total).toBe(1);
  expect(response.body.data[0]).toMatchObject({
    id: employeeId,
    idSuffix: '0000',
    code: expect.stringMatching(/^EMP-\d+$/),
  });
  expect(response.body.data[0]).not.toHaveProperty('nationalId');
  expect(response.body.data[0]).not.toHaveProperty('birthDate');
  const detail = await hr.get(people + '/' + employeeId).expect(200);
  expect(detail.body.data.nationalId).toBe('00000000000000');
  expect(detail.body.data.code).toBe(response.body.data[0].code);
  const literal = await hr
    .post(search)
    .send({ ...query, rules: [{ field: 'fullName', condition: 'contains', values: ['%'] }] })
    .expect(200);
  expect(literal.body.meta.total).toBe(0);
});
test('HR directory rejects unknown fields, invalid operators, lists and dates', async () => {
  for (const rule of [
    { field: 'passwordHash', condition: 'equals', values: ['x'] },
    { field: 'nationalId', condition: 'greater', values: ['1'] },
    { field: 'department', condition: 'oneOf', values: [] },
    { field: 'birthDate', condition: 'equals', values: ['2025-02-29'] },
    { field: 'startDate', condition: 'between', values: ['2026-10-10', '2026-01-01'] },
    { field: 'age', condition: 'less', values: ['-1'] },
  ])
    await hr
      .post(people + '/search')
      .send({ match: 'all', rules: [rule] })
      .expect(400);
});

test('HR directory paginates equal names deterministically across repeated match-any searches', async () => {
  const numbers = ['00000000009011', '00000000009012'];
  const ids: string[] = [];
  for (const nationalId of numbers) {
    const created = await hr
      .post(people)
      .set('Idempotency-Key', randomUUID())
      .send({ ...hire, fullName: 'Directory Twin', nationalId })
      .expect(201);
    ids.push(created.body.data.id);
  }
  ids.sort();
  const rules = numbers.map((nationalId) => ({
    field: 'nationalId',
    condition: 'equals',
    values: [nationalId],
  }));
  for (const page of [1, 2, 1]) {
    const response = await hr
      .post(people + '/search')
      .send({ rules, match: 'any', page, limit: 1 })
      .expect(200);
    expect(response.body.meta).toMatchObject({
      total: 2,
      page,
      hasPreviousPage: page === 2,
      hasNextPage: page === 1,
    });
    expect(response.body.data).toEqual([expect.objectContaining({ id: ids[page - 1] })]);
  }
});
test('HR directory preserves literal Arabic digits in employee names, departments and job titles', async () => {
  const fields = { fullName: 'موظف ٣', department: 'خط ٢', jobTitle: 'مشغل ٤' };
  const created = await hr
    .post(people)
    .set('Idempotency-Key', randomUUID())
    .send({ ...hire, ...fields, nationalId: '00000000009013' })
    .expect(201);
  const rules = Object.entries(fields).map(([field, value]) => ({
    field,
    condition: 'equals',
    values: [value],
  }));
  const response = await hr
    .post(people + '/search')
    .send({ match: 'all', rules })
    .expect(200);
  expect(response.body.data).toEqual([expect.objectContaining({ id: created.body.data.id })]);
});
test('HR directory accepts 12 rules and 50 choices and rejects 13 rules or 51 choices', async () => {
  const values = Array.from({ length: 50 }, (_, i) => String(i).padStart(14, '0'));
  const list = { field: 'nationalId', condition: 'oneOf', values };
  const department = { field: 'department', condition: 'equals', values: ['QA'] };
  const rules = [list, ...Array.from({ length: 11 }, () => department)];
  const response = await hr
    .post(people + '/search')
    .send({ match: 'all', rules })
    .expect(200);
  expect(response.body.data).toContainEqual(expect.objectContaining({ id: employeeId }));
  await hr
    .post(people + '/search')
    .send({ match: 'all', rules: [...rules, department] })
    .expect(400);
  await hr
    .post(people + '/search')
    .send({ match: 'all', rules: [{ ...list, values: [...values, '00000000000050'] }] })
    .expect(400);
});

test('HR directory applies each operator to the correct side of a boundary', async () => {
  const nationalId = '00000000009144';
  const created = await hr
    .post(people)
    .set('Idempotency-Key', randomUUID())
    .send({ ...hire, fullName: 'QA_100%', nationalId })
    .expect(201);
  const id = created.body.data.id;
  await request(app.getHttpServer())
    .get(people + '/' + id)
    .expect(401);
  const profile = (await hr.get(people + '/' + id).expect(200)).body.data;
  for (const [field, condition, values, match] of [
    ['nationalId', 'startsWith', ['٠٠٠'], true],
    ['nationalId', 'endsWith', ['9144'], true],
    ['nationalId', 'contains', ['۰۰۹۱'], true],
    ['nationalId', 'notEquals', [nationalId], false],
    ['fullName', 'contains', ['_100%'], true],
    ['fullName', 'equals', ['qa_100%'], true],
    ['code', 'equals', [profile.code], true],
    ['status', 'equals', [profile.status], true],
    ['age', 'less', [String(profile.age)], false],
    ['age', 'greater', [String(profile.age - 1)], true],
    ['age', 'between', [String(profile.age), String(profile.age)], true],
    ['birthDate', 'before', [hire.birthDate], false],
    ['startDate', 'after', [hire.startDate], false],
    ['startDate', 'between', ['2026-12-02', '2026-12-01'], null],
  ] as const) {
    const rules = [
      { field: 'nationalId', condition: 'equals', values: [nationalId] },
      { field, condition, values },
    ];
    const result = await hr
      .post(people + '/search')
      .send({ match: 'all', rules })
      .expect(match === null ? 400 : 200);
    if (match !== null)
      expect({ field, condition, total: result.body.meta.total }).toEqual({
        field,
        condition,
        total: match ? 1 : 0,
      });
  }
});

test('HR search accepts twelve full lists of long Arabic names together', async () => {
  const rules = Array.from({ length: 12 }, (_, i) => ({
    field: 'fullName',
    condition: 'oneOf',
    values: Array.from({ length: 50 }, (_, j) => 'س'.repeat(145) + String(i * 50 + j)),
  }));
  const result = await hr
    .post(people + '/search')
    .send({ match: 'all', rules })
    .expect(200);
  expect(result.body.meta.total).toBe(0);
  await hr
    .post(people + '/search')
    .send({ match: 'all', rules: [], extra: 'a'.repeat(620000) })
    .expect(413);
});
