import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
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
  await post(hire).expect(201);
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
  const png = await sharp(
    Buffer.from(
      '<svg width="1300" height="340" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><g font-size="64" font-family="Arial,sans-serif"><text x="65" y="90">Name: Sara Adel</text><text x="65" y="185">National ID: 01234567890123</text><text x="65" y="280">DOB: 1998-06-17</text></g></svg>',
    ),
  )
    .png()
    .toBuffer();
  const ids: string[] = [];
  for (const kind of ['nationalId', 'birthCertificate']) {
    const { body } = await api
      .post(scans)
      .field('kind', kind)
      .attach('image', png, 'sample.png')
      .expect(201);
    expect(body.data.fields).toContainEqual(
      expect.objectContaining({ field: 'nationalId', value: '01234567890123' }),
    );
    ids.push(body.data.scanId);
  }
  const data = { ...hire, nationalId: '01234567890123', scanIds: ids },
    key = randomUUID();
  const [one, two] = await Promise.all([post(data, key).expect(201), post(data, key).expect(201)]);
  expect(one.body.data).toEqual(two.body.data);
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
