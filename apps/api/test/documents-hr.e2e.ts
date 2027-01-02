import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { cairoDay, isoDay, maxFileBytes, neededKinds } from '@cottonil/shared';
import { hash } from 'bcryptjs';
import { randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { DatabaseService } from '../src/database/database.service';
import { TENANT } from './tenant';

// The papers HR keeps for an employee, and the two tabs that list who lacks one or has one expiring.
const people = '/api/v1/hr/employees';
const settings = '/api/v1/hr/document-settings';
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('synthetic')]);
const pdf = Buffer.from('%PDF-1.7 synthetic');
let app: INestApplication, db: DatabaseService;
let hr: ReturnType<typeof request.agent>, payroll: ReturnType<typeof request.agent>;
let other: ReturnType<typeof request.agent>;
let departmentId: string, otherTenant: string;

const inDays = (days: number) => isoDay(new Date(cairoDay().getTime() + days * 86_400_000));
const digits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('');

async function signIn(tenantId: string, permissions: ('hr' | 'payroll')[]) {
  const email = `docs-${randomUUID()}@cottonil.example`;
  const password = randomUUID();
  const passwordHash = await hash(password, 4);
  await db.user.create({
    data: { tenantId, email, passwordHash, displayName: 'Documents', permissions },
  });
  const agent = request.agent(app.getHttpServer());
  await agent.post('/api/v1/auth/login').send({ email, password }).expect(200);
  return agent;
}
async function hire(male: boolean, idExpiryDate: string | null = null) {
  const { body } = await hr
    .post(people)
    .set('Idempotency-Key', randomUUID())
    .send({
      confirmed: true,
      fullName: 'Papers ' + randomUUID(),
      birthDate: '1998-06-17',
      departmentId,
      jobTitle: 'Inspector',
      startDate: '2025-01-01',
      nationalId: '9' + digits(11) + (male ? '3' : '4') + '0',
      idExpiryDate,
      scanIds: [],
    })
    .expect(201);
  return body.data as { id: string; code: string };
}
const add = (id: string, kind: string, file: Buffer = png) =>
  hr.post(`${people}/${id}/documents`).field('kind', kind).attach('file', file, 'x.png');
const docs = async (id: string) =>
  (await hr.get(`${people}/${id}/documents`).expect(200)).body.data;
async function card(code: string, view: string) {
  const { body } = await hr
    .post(people + '/search')
    .send({ q: code, match: 'all', rules: [], view })
    .expect(200);
  return body.data[0];
}

beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = setup(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  db = app.get(DatabaseService);
  const name = 'Papers ' + randomUUID();
  departmentId = (
    await db.department.create({
      data: { tenantId: TENANT, name: name, sortOrder: 1 },
    })
  ).id;
  otherTenant = (await db.tenant.create({ data: { name: name } })).id;
  hr = await signIn(TENANT, ['hr']);
  payroll = await signIn(TENANT, ['payroll']);
  other = await signIn(otherTenant, ['hr']);
});
afterAll(async () => {
  // Other files of this run count employees and companies.
  const mine = { employee: { departmentId } };
  await db.employeeFile.deleteMany({ where: mine });
  await db.employee.deleteMany({ where: { departmentId } });
  await db.department.delete({ where: { id: departmentId } });
  await db.documentSettings.deleteMany({});
  const users = await db.user.findMany({
    where: { displayName: 'Documents' },
    select: { id: true },
  });
  const ids = { in: users.map(({ id }) => id) };
  await db.audit.deleteMany({ where: { userId: ids } });
  await db.session.deleteMany({ where: { userId: ids } });
  await db.user.deleteMany({ where: { id: ids } });
  await db.tenant.delete({ where: { id: otherTenant } });
  await app?.close();
});

test('a file comes back byte for byte; a newer one takes its place and the old one stays', async () => {
  const { id } = await hire(false);
  await add(id, 'workPermit').expect(201);
  const first = (await docs(id)).files[0];
  expect(first).toMatchObject({
    kind: 'workPermit',
    type: 'image/png',
    size: png.length,
    uploadedBy: 'Documents',
    current: true,
  });
  await add(id, 'workPermit', pdf).expect(201);
  const { files } = await docs(id);
  expect(files.map((f: { type: string; current: boolean }) => [f.type, f.current])).toEqual([
    ['application/pdf', true],
    ['image/png', false],
  ]);
  for (const [file, content] of [
    [files[0], pdf],
    [files[1], png],
  ]) {
    const res = await hr.get(`${people}/${id}/documents/${file.id}`).buffer(true).expect(200);
    expect(res.headers['content-type']).toBe(file.type);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(res.body).equals(content)).toBe(true);
  }
});

test('two uploads of one kind at once leave one current file', async () => {
  const { id } = await hire(false);
  const sent = await Promise.all([add(id, 'idCardFront'), add(id, 'idCardFront', pdf)]);
  expect(sent.map(({ status }) => status)).toEqual([201, 201]);
  const { files } = await docs(id);
  expect(files).toHaveLength(2);
  expect(files.filter((f: { current: boolean }) => f.current)).toHaveLength(1);
});

test('only pictures and PDFs up to 8 MiB, of a known kind', async () => {
  const { id } = await hire(false);
  await add(id, 'workPermit', Buffer.from('<html>')).expect(415);
  await add(id, 'passport').expect(400);
  await hr.post(`${people}/${id}/documents`).field('kind', 'workPermit').expect(400);
  await add(id, 'workPermit', Buffer.concat([png, Buffer.alloc(maxFileBytes)])).expect(413);
  await add(randomUUID(), 'workPermit').expect(404);
  expect((await docs(id)).files).toEqual([]);
});

test('HR of this company only: payroll and another company’s HR get nothing', async () => {
  const { id } = await hire(false);
  await add(id, 'workPermit').expect(201);
  const file = (await docs(id)).files[0].id;
  const path = `${people}/${id}/documents`;
  for (const [agent, status] of [
    [payroll, 403],
    [other, 404],
  ] as const) {
    await agent.get(path).expect(status);
    await agent.get(`${path}/${file}`).expect(status);
    await agent.post(path).field('kind', 'workPermit').attach('file', png, 'x.png').expect(status);
    const date = { kind: 'idCardBack', expiryDate: null };
    await agent
      .put(path + '/expiry')
      .send(date)
      .expect(status);
  }
  await payroll.get(settings).expect(403);
  // A file is found under its own employee only.
  const { id: another } = await hire(false);
  await hr.get(`${people}/${another}/documents/${file}`).expect(404);
});

test.each([
  ['a man', true],
  ['a woman', false],
])(
  '%s is missing docs until every needed one is there; optional ones never count',
  async (_, male) => {
    const { id, code } = await hire(male);
    const needed = neededKinds(male);
    expect(needed.includes('militaryCertificate')).toBe(male);
    expect((await card(code, 'missingDocs')).missing).toEqual(needed);
    await add(id, 'proofOfResidence').expect(201);
    await add(id, 'healthCertificate').expect(201);
    // The card names exactly what the tab lists them for, down to the last paper.
    for (const [i, kind] of needed.entries()) {
      expect((await card(code, 'missingDocs')).missing).toEqual(needed.slice(i));
      await add(id, kind).expect(201);
    }
    expect(await card(code, 'missingDocs')).toBeUndefined();
    expect((await card(code, 'current')).missing).toEqual([]);
  },
);

test('Expiring soon follows the company’s number of days; until it is set, only the expired', async () => {
  const late = await hire(false, inDays(-1));
  const today = await hire(false, inDays(0));
  const soon = await hire(false, inDays(20));
  const next = await hire(false, inDays(21));
  const soldier = await hire(true);
  const expiry = { kind: 'militaryCertificate', expiryDate: inDays(5) };
  await hr.put(`${people}/${soldier.id}/documents/expiry`).send(expiry).expect(200);
  const listed = async () => {
    const all = [late, today, soon, next, soldier];
    const cards = [];
    for (const { code } of all) cards.push(await card(code, 'expiringDocs'));
    return cards.map((c) => Boolean(c));
  };
  expect((await hr.get(settings).expect(200)).body.data).toEqual({ expiringDays: null });
  expect(await listed()).toEqual([true, false, false, false, false]);
  await hr.put(settings).send({ expiringDays: 20 }).expect(200);
  expect(await listed()).toEqual([true, true, true, false, true]);
  expect((await card(late.code, 'expiringDocs')).expiring).toEqual([
    { kind: 'idCardBack', expiryDate: inDays(-1), expired: true },
  ]);
  expect((await card(soldier.code, 'expiringDocs')).expiring).toEqual([
    { kind: 'militaryCertificate', expiryDate: inDays(5), expired: false },
  ]);
  // A renewed card leaves the list, and so does whoever is archived, from both tabs.
  const renewed = { kind: 'idCardBack', expiryDate: inDays(900) };
  await hr.put(`${people}/${late.id}/documents/expiry`).send(renewed).expect(200);
  await hr
    .put(`${people}/${soon.id}/end-date`)
    .send({ endDate: inDays(1) })
    .expect(200);
  expect(await listed()).toEqual([false, true, false, false, true]);
  expect(await card(soon.code, 'missingDocs')).toBeUndefined();
  // Another company has its own number.
  expect((await other.get(settings).expect(200)).body.data).toEqual({ expiringDays: null });
  for (const expiringDays of [0, -1, 1.5, '30', 3651])
    await hr.put(settings).send({ expiringDays }).expect(400);
  const wrong = { kind: 'workPermit', expiryDate: inDays(5) };
  await hr.put(`${people}/${late.id}/documents/expiry`).send(wrong).expect(400);
});
