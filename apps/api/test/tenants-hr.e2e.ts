import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { hash } from 'bcryptjs';
import { randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { DatabaseService } from '../src/database/database.service';
import { TENANT } from './tenant';

// Multi-tenancy: two companies share the database and never see or touch each other's rows. The
// database is shared with the other suites: every row here has random names.
const route = '/api/v1';
const people = route + '/hr/employees';
const departments = route + '/hr/departments';
const itemTypes = route + '/hr/payroll/item-types';
let app: INestApplication, db: DatabaseService;
let a: ReturnType<typeof request.agent>, b: ReturnType<typeof request.agent>;
let tenantB: string;
const password = randomUUID();
const tag = randomUUID().slice(0, 8);
const nationalId = () => '0000000' + String(randomInt(1e7)).padStart(7, '0');

/** A signed-in operator with HR and payroll in `tenantId`. */
async function operator(tenantId: string) {
  const email = `tenant-${randomUUID()}@cottonil.example`;
  const user = await db.user.create({
    data: {
      tenantId,
      email,
      passwordHash: await hash(password, 4),
      displayName: 'Tenant ' + tag,
      permissions: ['hr', 'payroll'],
    },
  });
  const agent = request.agent(app.getHttpServer());
  await agent
    .post(route + '/auth/login')
    .send({ email, password })
    .expect(200);
  return { agent, userId: user.id };
}

const department = async (agent: typeof a, nameEn = `Dept ${tag} ${randomUUID().slice(0, 6)}`) =>
  (await agent.post(departments).send({ nameEn, nameAr: nameEn }).expect(201)).body.data as {
    id: string;
    nameEn: string;
  };

const hire = (agent: typeof a, departmentId: string, id = nationalId()) =>
  agent
    .post(people)
    .set('Idempotency-Key', randomUUID())
    .send({
      confirmed: true,
      fullName: `Tenant Hire ${tag}`,
      birthDate: '1998-06-17',
      departmentId,
      jobTitle: 'Inspector',
      startDate: '2026-12-01',
      nationalId: id,
      scanIds: [],
    });

let deptA: { id: string; nameEn: string };
let employeeA: { id: string; code: string; nationalId: string };
let payTypeA: string;

beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = setup(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  db = app.get(DatabaseService);
  tenantB = (
    await db.tenant.create({ data: { name: 'Other ' + tag, slug: 'other-' + tag.toLowerCase() } })
  ).id;
  a = (await operator(TENANT)).agent;
  b = (await operator(tenantB)).agent;
  deptA = await department(a);
  employeeA = (await hire(a, deptA.id).expect(201)).body.data;
  payTypeA = (
    await a
      .post(itemTypes)
      .send({ kind: 'ADDITION', nameEn: `Bonus ${tag}`, nameAr: `مكافأة ${tag}` })
      .expect(201)
  ).body.data.id;
});
afterAll(async () => {
  await app?.close();
});

test('the session names its tenant', async () => {
  expect((await a.get(route + '/auth/me').expect(200)).body.data.tenantId).toBe(TENANT);
  expect((await b.get(route + '/auth/me').expect(200)).body.data.tenantId).toBe(tenantB);
});

test("another tenant's employees are never listed, searched, looked up or opened", async () => {
  const q = encodeURIComponent(`Tenant Hire ${tag}`);
  expect((await a.get(`${people}?q=${q}`).expect(200)).body.meta.total).toBe(1);
  expect((await b.get(`${people}?q=${q}`).expect(200)).body.meta.total).toBe(0);
  const search = { q: employeeA.code, match: 'all', rules: [], page: 1, limit: 20 };
  expect(
    (
      await b
        .post(people + '/search')
        .send(search)
        .expect(200)
    ).body.meta.total,
  ).toBe(0);
  expect(
    (
      await a
        .post(people + '/search')
        .send(search)
        .expect(200)
    ).body.meta.total,
  ).toBe(1);
  const lookup = `${route}/hr/payroll/employees?q=${encodeURIComponent(employeeA.code)}`;
  expect((await b.get(lookup).expect(200)).body.meta.total).toBe(0);
  expect((await b.get(`${people}/${employeeA.id}`).expect(404)).body.error).toBe('NOT_FOUND');
  await a.get(`${people}/${employeeA.id}`).expect(200);
});

test("another tenant's employee and pay types cannot be previewed", async () => {
  const body = (employeeId: string, typeId?: string) => ({
    employeeId,
    month: '2026-12',
    base: 800000,
    additions: typeId ? [{ typeId, amount: 100 }] : [],
    deductions: [],
  });
  await a
    .post(route + '/hr/payroll/preview')
    .send(body(employeeA.id, payTypeA))
    .expect(200);
  expect(
    (
      await b
        .post(route + '/hr/payroll/preview')
        .send(body(employeeA.id))
        .expect(404)
    ).body.error,
  ).toBe('NOT_FOUND');
  const own = (await hire(b, (await department(b)).id).expect(201)).body.data.id as string;
  expect(
    (
      await b
        .post(route + '/hr/payroll/preview')
        .send(body(own, payTypeA))
        .expect(400)
    ).body.error,
  ).toBe('PAY_ITEM_TYPE_NOT_FOUND');
});

test("lists are per tenant: another tenant's items are invisible and cannot be changed or used", async () => {
  const listed = (await b.get(departments + '?includeHidden=true').expect(200)).body.data as {
    id: string;
  }[];
  expect(listed.map((d) => d.id)).not.toContain(deptA.id);
  const types = (await b.get(itemTypes + '?includeHidden=true').expect(200)).body.data as {
    id: string;
  }[];
  expect(types.map((t) => t.id)).not.toContain(payTypeA);
  await b.patch(`${departments}/${deptA.id}`).send({ isActive: false }).expect(404);
  await b.patch(`${itemTypes}/${payTypeA}`).send({ defaultAmount: 1 }).expect(404);
  expect((await hire(b, deptA.id).expect(400)).body.error).toBe('DEPARTMENT_NOT_FOUND');
  const still = await db.department.findUniqueOrThrow({ where: { id: deptA.id } });
  expect(still.isActive).toBe(true);
});

test('names and national IDs are unique within a tenant, not across tenants', async () => {
  const sameName = await department(b, deptA.nameEn);
  expect(sameName.nameEn).toBe(deptA.nameEn);
  expect(
    (
      await a
        .post(departments)
        .send({ nameEn: deptA.nameEn, nameAr: 'x' + tag })
        .expect(409)
    ).body.error,
  ).toBe('DEPARTMENT_NAME_EN_TAKEN');
  await hire(b, sameName.id, employeeA.nationalId).expect(201);
  expect((await hire(a, deptA.id, employeeA.nationalId).expect(409)).body.error).toBe(
    'DUPLICATE_ID',
  );
});

test("the database refuses a row pointing at another tenant's parent", async () => {
  const users = await db.user.findMany({ where: { tenantId: tenantB }, select: { id: true } });
  await expect(
    db.employee.create({
      data: {
        tenantId: tenantB,
        fullName: 'Cross ' + tag,
        nationalId: nationalId(),
        birthDate: new Date('1990-01-01'),
        departmentId: deptA.id,
        jobTitle: 'Machinist',
        startDate: new Date('2026-01-01'),
        createdBy: users[0].id,
        requestKey: randomUUID(),
        fingerprint: 'fixture',
      },
    }),
  ).rejects.toMatchObject({ code: 'P2003' });
});
