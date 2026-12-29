import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { hash } from 'bcryptjs';
import { randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Session, UserAccount } from '@cottonil/shared';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { AuthRepository } from '../src/core/auth/auth.repository';
import { DatabaseService } from '../src/database/database.service';
import { TENANT } from './tenant';

// Super admins (§5): one login in every company, and the companies and users they keep. The database
// is shared with the other suites: every row here has random names.
const route = '/api/v1';
const people = route + '/hr/employees';
const departments = route + '/hr/departments';
const companies = route + '/admin/companies';
const accounts = route + '/admin/users';
type Agent = ReturnType<typeof request.agent>;
let app: INestApplication, db: DatabaseService;
const password = 'A-password-' + randomUUID();
const temporary = 'Temporary-' + randomUUID();
const tag = randomUUID().slice(0, 8);
const nationalId = () => '0000000' + String(randomInt(1e7)).padStart(7, '0');

interface Person {
  agent: Agent;
  id: string;
  email: string;
}
async function person(
  data: { tenantId?: string; permissions?: string[]; isSuperAdmin?: boolean } = {},
): Promise<Person> {
  const email = `company-${randomUUID()}@cottonil.example`;
  const { id } = await db.user.create({
    data: {
      tenantId: TENANT,
      permissions: ['hr', 'payroll'],
      ...data,
      email,
      passwordHash: await hash(password, 4),
      displayName: `Person ${tag}`,
    },
  });
  return { agent: await signedIn(email), id, email };
}
async function signedIn(email: string, secret = password, status = 200) {
  const agent = request.agent(app.getHttpServer());
  await agent
    .post(route + '/auth/login')
    .send({ email, password: secret })
    .expect(status);
  return agent;
}
const me = async (agent: Agent) =>
  (await agent.get(route + '/auth/me').expect(200)).body.data as Session;
const enter = (agent: Agent, companyId: string) =>
  agent.post(route + '/auth/company').send({ companyId });
const department = async (agent: Agent) => {
  const nameEn = `Dept ${tag} ${randomUUID().slice(0, 6)}`;
  return (await agent.post(departments).send({ nameEn, nameAr: nameEn }).expect(201)).body.data
    .id as string;
};
const hire = (agent: Agent, departmentId: string, extra: object = {}, key = randomUUID()) =>
  agent
    .post(people)
    .set('Idempotency-Key', key)
    .send({
      confirmed: true,
      fullName: `Company Hire ${tag}`,
      birthDate: '1998-06-17',
      departmentId,
      jobTitle: 'Inspector',
      startDate: '2026-12-01',
      nationalId: nationalId(),
      scanIds: [],
      ...extra,
    });
const company = async (agent: Agent) => {
  const name = randomUUID().slice(0, 8);
  const body = { nameEn: `Company ${name}`, nameAr: `شركة ${name}` };
  return (await agent.post(companies).send(body).expect(201)).body.data as {
    id: string;
    nameEn: string;
    nameAr: string;
    users: number;
  };
};
const newUser = (companyId: string, extra: object = {}) => ({
  companyId,
  email: `made-${randomUUID()}@cottonil.example`,
  displayName: `Made ${tag}`,
  permissions: ['hr'],
  superAdmin: false,
  password: temporary,
  ...extra,
});
const errorOf = async (sent: request.Test, status: number) =>
  (await sent.expect(status)).body.error as string;

let admin: Person;
let other: { id: string; nameEn: string; nameAr: string };

beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = setup(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  db = app.get(DatabaseService);
  admin = await person({ isSuperAdmin: true, permissions: [] });
  other = await company(admin.agent);
});
afterAll(async () => {
  await app?.close();
});

describe('working in another company', () => {
  test('a super admin starts in their own company and moves to another, which every screen then follows', async () => {
    const { agent, id } = await person({ isSuperAdmin: true, permissions: [] });
    expect(await me(agent)).toMatchObject({
      tenantId: TENANT,
      company: { id: TENANT },
      permissions: ['hr', 'payroll', 'accounting', 'admin'],
      mustChangePassword: false,
    });
    const homeDepartment = await department(agent);
    const home = (await hire(agent, homeDepartment).expect(201)).body.data.id as string;

    const moved = (await enter(agent, other.id).expect(200)).body.data as Session;
    expect(moved.company).toEqual({ id: other.id, nameEn: other.nameEn, nameAr: other.nameAr });
    expect(await me(agent)).toEqual(moved);
    expect(await errorOf(agent.get(`${people}/${home}`), 404)).toBe('NOT_FOUND');
    expect(await errorOf(hire(agent, homeDepartment), 400)).toBe('DEPARTMENT_NOT_FOUND');

    // They may change things there, and that company's history names them.
    const listed = async () =>
      ((await agent.get(departments).expect(200)).body.data as { id: string }[]).map((d) => d.id);
    expect(await listed()).not.toContain(homeDepartment);
    const there = await department(agent);
    expect(await listed()).toContain(there);
    const hired = (await hire(agent, there).expect(201)).body.data.id as string;
    const found = async () =>
      (
        (
          await agent
            .get(`${people}?q=${encodeURIComponent(`Company Hire ${tag}`)}&limit=100`)
            .expect(200)
        ).body.data as { id: string }[]
      ).map((employee) => employee.id);
    expect(await found()).toContain(hired);
    expect(await found()).not.toContain(home);
    const profile = (await agent.get(`${people}/${hired}`).expect(200)).body.data;
    expect(profile.createdBy).toBe(`Person ${tag}`);
    await agent
      .post(route + '/hr/payroll/preview')
      .send({ employeeId: hired, month: '2026-12', base: 800000, additions: [], deductions: [] })
      .expect(200);
    const history = await db.audit.findMany({
      where: { userId: id, recordId: { in: [there, hired] } },
      select: { tenantId: true, action: true },
    });
    expect(history.map((entry) => entry.action).sort()).toEqual([
      'hr.department.created',
      'hr.employee.created',
    ]);
    expect(history.every((entry) => entry.tenantId === other.id)).toBe(true);
    expect(
      await db.audit.count({
        where: { tenantId: other.id, userId: id, action: 'auth.company.entered' },
      }),
    ).toBe(1);
  });

  test('renewing the session stays in the chosen company; signing in again starts at home', async () => {
    const { agent, email } = await person({ isSuperAdmin: true });
    await enter(agent, other.id).expect(200);
    await agent
      .post(route + '/auth/refresh')
      .send({})
      .expect(200);
    expect((await me(agent)).tenantId).toBe(other.id);
    expect((await me(await signedIn(email))).tenantId).toBe(TENANT);
  });

  test('an unknown company is refused and the session stays where it was', async () => {
    const { agent } = await person({ isSuperAdmin: true });
    await enter(agent, other.id).expect(200);
    expect(await errorOf(enter(agent, randomUUID()), 404)).toBe('NOT_FOUND');
    await enter(agent, 'not-an-id').expect(400);
    expect((await me(agent)).tenantId).toBe(other.id);
  });

  test('a page still showing the old company is refused and writes nothing', async () => {
    const { agent } = await person({ isSuperAdmin: true });
    await enter(agent, other.id).expect(200);
    const nameEn = `Stale ${randomUUID()}`;
    const save = (shown?: string) => {
      const sent = agent.post(departments);
      if (shown !== undefined) sent.set('X-Company', shown);
      return sent.send({ nameEn, nameAr: nameEn });
    };
    expect(await errorOf(save(TENANT), 409)).toBe('COMPANY_CHANGED');
    expect(await db.department.count({ where: { nameEn } })).toBe(0);
    await save(other.id).expect(201);
    const [saved] = await db.department.findMany({ where: { nameEn } });
    expect(saved.tenantId).toBe(other.id);
    // Choosing a company works from any page, or a tab left behind could never catch up.
    await enter(agent, TENANT).set('X-Company', TENANT).expect(200);
    // The session's own routes answer whatever the page shows, so it can find out.
    await agent
      .get(route + '/auth/me')
      .set('X-Company', other.id)
      .expect(200);
  });

  test('a scan made in one company cannot be used in another', async () => {
    const { agent, id } = await person({ isSuperAdmin: true });
    const scan = await db.scan.create({
      data: {
        tenantId: TENANT,
        userId: id,
        kind: 'nationalId',
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await enter(agent, other.id).expect(200);
    const there = await department(agent);
    expect(await errorOf(hire(agent, there, { scanIds: [scan.id] }), 404)).toBe('NOT_FOUND');
    expect(await db.scan.count({ where: { id: scan.id } })).toBe(1);
  });

  test('one request key in two companies makes two hires, each replayed in its own', async () => {
    const { agent } = await person({ isSuperAdmin: true });
    const key = randomUUID();
    const first = await department(agent);
    const a = (await hire(agent, first, {}, key).expect(201)).body.data;
    await enter(agent, other.id).expect(200);
    const second = await department(agent);
    const body = { nationalId: nationalId() };
    const b = (await hire(agent, second, body, key).expect(201)).body.data;
    expect(b.id).not.toBe(a.id);
    expect((await hire(agent, second, body, key).expect(201)).body.data.id).toBe(b.id);
  });

  test('someone who stops being a super admin is back in their own company at once', async () => {
    const { agent, id } = await person({ isSuperAdmin: true, permissions: ['payroll'] });
    await enter(agent, other.id).expect(200);
    await admin.agent.patch(`${accounts}/${id}`).send({ superAdmin: false }).expect(200);
    expect(await me(agent)).toMatchObject({ tenantId: TENANT, permissions: ['payroll'] });
    await agent.get(people).expect(403);
    expect(await errorOf(enter(agent, other.id), 403)).toBe('FORBIDDEN');
    // Signing out is theirs too: nothing more is written in the company they left.
    await agent.post(route + '/auth/logout').expect(200);
    const signOuts = await db.audit.findMany({
      where: { userId: id, action: 'auth.session.revoked' },
      select: { tenantId: true },
    });
    expect(signOuts).toEqual([{ tenantId: TENANT }]);
  });

  test('made a super admin again, they start from their own company', async () => {
    const { agent, id } = await person({ isSuperAdmin: true });
    await enter(agent, other.id).expect(200);
    for (const superAdmin of [false, true])
      await admin.agent.patch(`${accounts}/${id}`).send({ superAdmin }).expect(200);
    expect(await me(agent)).toMatchObject({
      tenantId: TENANT,
      permissions: ['hr', 'payroll', 'accounting', 'admin'],
    });
  });

  test('changing one’s own password is recorded in one’s own company', async () => {
    const { agent, id } = await person({ isSuperAdmin: true });
    await enter(agent, other.id).expect(200);
    const body = { currentPassword: password, newPassword: temporary };
    const changed = await agent
      .post(route + '/auth/password')
      .send(body)
      .expect(200);
    expect(changed.body.data.tenantId).toBe(other.id);
    const entries = await db.audit.findMany({
      where: { userId: id, action: 'auth.password.changed' },
      select: { tenantId: true },
    });
    expect(entries).toEqual([{ tenantId: TENANT }]);
  });
});

test('nobody but a super admin reaches companies or users, whatever their stored permissions say', async () => {
  const plain = await person();
  const forged = await person({ permissions: ['hr', 'payroll', 'admin'] });
  for (const { agent, id } of [plain, forged]) {
    expect((await me(agent)).permissions).toEqual(['hr', 'payroll']);
    const refused = [
      enter(agent, other.id),
      agent.get(companies),
      agent.post(companies).send({ nameEn: 'x' + tag, nameAr: 'x' + tag }),
      agent.patch(`${companies}/${other.id}`).send({ nameEn: 'x' + tag }),
      agent.get(accounts),
      agent.post(accounts).send(newUser(TENANT, { superAdmin: true })),
      agent.patch(`${accounts}/${id}`).send({ superAdmin: true }),
      agent.post(`${accounts}/${admin.id}/password`).send({ password: temporary }),
    ];
    for (const sent of refused) expect(await errorOf(sent, 403)).toBe('FORBIDDEN');
  }
  await request(app.getHttpServer()).get(accounts).expect(401);
});

describe('companies', () => {
  test('are listed by page, searched in both languages, and count their active users', async () => {
    const made = await company(admin.agent);
    expect(made.users).toBe(0);
    const { id } = await person({ tenantId: made.id });
    const find = async (q: string) =>
      (await admin.agent.get(`${companies}?q=${encodeURIComponent(q)}`).expect(200)).body;
    expect((await find(made.nameEn.toUpperCase())).data).toEqual([{ ...made, users: 1 }]);
    expect((await find(made.nameAr.replace('ة', 'ه'))).meta.total).toBe(1);
    await admin.agent.patch(`${accounts}/${id}`).send({ isActive: false }).expect(200);
    expect((await find(made.nameEn)).data[0].users).toBe(0);
    const page = (await admin.agent.get(companies + '?limit=1').expect(200)).body;
    expect(page.data).toHaveLength(1);
    expect(page.meta).toMatchObject({ page: 1, limit: 1, hasNextPage: true });
  });

  test('a name another company has, folded, is refused in either language; its own is fine', async () => {
    const a = await company(admin.agent);
    const b = await company(admin.agent);
    const rename = (body: object) => admin.agent.patch(`${companies}/${b.id}`).send(body);
    expect(await errorOf(rename({ nameEn: ` ${a.nameEn.toUpperCase()} ` }), 409)).toBe(
      'COMPANY_NAME_EN_TAKEN',
    );
    expect(await errorOf(rename({ nameAr: a.nameAr.replace('ة', 'ه') }), 409)).toBe(
      'COMPANY_NAME_AR_TAKEN',
    );
    await rename({ nameEn: b.nameEn.toUpperCase() }).expect(200);
    // Saving it again changes nothing, so the history has one entry.
    await rename({ nameEn: b.nameEn.toUpperCase() }).expect(200);
    const changes = await db.audit.findMany({
      where: { recordId: b.id, action: 'admin.company.updated' },
      select: { tenantId: true, userId: true, changes: true },
    });
    expect(changes).toEqual([
      {
        tenantId: b.id,
        userId: admin.id,
        changes: [{ field: 'nameEn', before: b.nameEn, after: b.nameEn.toUpperCase() }],
      },
    ]);
    await rename({ nameEn: ' ' }).expect(400);
    await rename({ nameEn: null }).expect(400);
    await admin.agent.patch(`${companies}/${randomUUID()}`).send({ nameEn: 'x' }).expect(404);
    await admin.agent.delete(`${companies}/${b.id}`).expect(404);
  });
});

describe('users', () => {
  test('a new user has a temporary password and can do nothing until they choose their own', async () => {
    const made = await company(admin.agent);
    const body = newUser(made.id, { permissions: ['payroll', 'hr'] });
    const sent = await admin.agent
      .post(accounts)
      .send({ ...body, email: body.email.toUpperCase() })
      .expect(201);
    expect(sent.body.data).toEqual({
      id: expect.any(String),
      email: body.email,
      displayName: body.displayName,
      company: { id: made.id, nameEn: made.nameEn, nameAr: made.nameAr },
      permissions: ['hr', 'payroll'],
      superAdmin: false,
      isActive: true,
      mustChangePassword: true,
    });
    const agent = await signedIn(body.email, temporary);
    const second = await signedIn(body.email, temporary);
    expect(await me(agent)).toMatchObject({ tenantId: made.id, mustChangePassword: true });
    for (const path of [people, departments, route + '/hr/payroll/item-types'])
      expect(await errorOf(agent.get(path), 403)).toBe('PASSWORD_CHANGE_REQUIRED');

    const change = (currentPassword: string, newPassword: unknown) =>
      agent.post(route + '/auth/password').send({ currentPassword, newPassword });
    expect(await errorOf(change('wrong', password), 400)).toBe('CURRENT_PASSWORD_WRONG');
    expect(await errorOf(change(temporary, temporary), 400)).toBe('PASSWORD_SAME');
    for (const bad of ['short', ' '.repeat(12), 'ك'.repeat(37), null])
      await change(temporary, bad).expect(400);
    expect((await me(agent)).mustChangePassword).toBe(true);

    expect((await change(temporary, password).expect(200)).body.data.mustChangePassword).toBe(
      false,
    );
    await agent.get(people).expect(200);
    await second.get(route + '/auth/me').expect(401);
    await signedIn(body.email, temporary, 401);
    await signedIn(body.email);
  });

  test('bad or taken details are refused', async () => {
    const send = (extra: object) => admin.agent.post(accounts).send(newUser(TENANT, extra));
    expect(await errorOf(send({ email: admin.email.toUpperCase() }), 409)).toBe('EMAIL_TAKEN');
    expect(await errorOf(send({ companyId: randomUUID() }), 400)).toBe('COMPANY_NOT_FOUND');
    for (const extra of [
      { permissions: ['admin'] },
      { permissions: ['hr', 'hr'] },
      { permissions: null },
      { superAdmin: 'yes' },
      { password: 'short' },
      { displayName: ' ' },
      { email: 'nobody' },
      { isSuperAdmin: true },
    ])
      await send(extra).expect(400);
  });

  test('are searched by name or email and filtered by company, without any password', async () => {
    const made = await company(admin.agent);
    const body = newUser(made.id, { displayName: `أحمد ${randomUUID().slice(0, 8)}` });
    await admin.agent.post(accounts).send(body).expect(201);
    const find = async (query: Record<string, string>) =>
      await admin.agent.get(`${accounts}?${new URLSearchParams(query)}`).expect(200);
    const queries: Record<string, string>[] = [
      { q: body.displayName.replace('أ', 'ا') },
      { q: body.email.slice(0, 20).toUpperCase() },
      { companyId: made.id },
    ];
    for (const query of queries) {
      const { data } = (await find(query)).body as { data: UserAccount[] };
      expect(data.map((user) => user.email)).toEqual([body.email]);
    }
    expect((await find({ q: '%' })).body.meta.total).toBe(0);
    expect((await find({})).text).not.toMatch(/passwordHash|foldName|\$2[aby]\$/);
  });

  test('deactivating signs a user out and keeps them out until they are reactivated', async () => {
    const { agent, id, email } = await person();
    const update = (body: object) => admin.agent.patch(`${accounts}/${id}`).send(body);
    await update({ isActive: false }).expect(200);
    await agent.get(people).expect(401);
    await agent
      .post(route + '/auth/refresh')
      .send({})
      .expect(401);
    const refused = await request(app.getHttpServer())
      .post(route + '/auth/login')
      .send({ email, password })
      .expect(401);
    expect(refused.body.error).toBe('INVALID_CREDENTIALS');
    await update({ isActive: true, permissions: ['payroll'] }).expect(200);
    expect((await me(await signedIn(email))).permissions).toEqual(['payroll']);
    const history = await db.audit.findMany({
      where: { recordId: id, action: 'admin.user.updated' },
      orderBy: { createdAt: 'asc' },
      select: { userId: true, changes: true },
    });
    expect(history).toEqual([
      { userId: admin.id, changes: [{ field: 'isActive', before: true, after: false }] },
      {
        userId: admin.id,
        changes: [
          { field: 'isActive', before: false, after: true },
          { field: 'hr', before: true, after: false },
        ],
      },
    ]);
    // The email and the company are fixed.
    for (const body of [
      { email: 'x@cottonil.example' },
      { companyId: other.id },
      { isActive: null },
    ])
      await update(body).expect(400);
    await admin.agent.patch(`${accounts}/${randomUUID()}`).send({ isActive: false }).expect(404);
  });

  test('a new temporary password signs the user out and has to be changed', async () => {
    const { agent, id, email } = await person();
    const reset = admin.agent.post(`${accounts}/${id}/password`).send({ password: temporary });
    expect((await reset.expect(200)).body.data.mustChangePassword).toBe(true);
    await agent.get(route + '/auth/me').expect(401);
    await signedIn(email, password, 401);
    expect((await me(await signedIn(email, temporary))).mustChangePassword).toBe(true);
  });

  test('no answer about a user or a session holds a password or its hash', async () => {
    const body = newUser(TENANT);
    const made = await admin.agent.post(accounts).send(body).expect(201);
    const one = `${accounts}/${made.body.data.id}`;
    const agent = request.agent(app.getHttpServer());
    const sent = [
      made,
      await agent.post(route + '/auth/login').send({ email: body.email, password: temporary }),
      await agent.get(route + '/auth/me'),
      await agent
        .post(route + '/auth/password')
        .send({ currentPassword: temporary, newPassword: password }),
      await agent.post(route + '/auth/refresh').send({}),
      await admin.agent.patch(one).send({ displayName: 'Renamed ' + tag }),
      await admin.agent.post(one + '/password').send({ password: temporary }),
    ];
    for (const { status, text } of sent) {
      expect([200, 201]).toContain(status);
      expect(text).not.toMatch(/passwordHash|\$2[aby]\$/);
      expect(text).not.toContain(temporary);
      expect(text).not.toContain(password);
    }
  });

  // A sign-in checks the password, then opens the session. Whatever ends the user's sessions in
  // between has to stop that one too.
  test.each([
    ['a changed password', { passwordHash: 'another' }],
    ['a deactivation', { isActive: false }],
  ])('%s stops a sign-in that is already under way', async (_, change) => {
    const { id } = await person();
    const { passwordHash: checked } = await db.user.findUniqueOrThrow({ where: { id } });
    const row = {
      accessHash: randomUUID(),
      refreshHash: randomUUID(),
      accessExpiresAt: new Date(Date.now() + 60_000),
      refreshExpiresAt: new Date(Date.now() + 60_000),
    };
    let signingIn!: Promise<boolean>;
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: change });
      await tx.session.deleteMany({ where: { userId: id } });
      signingIn = app.get(AuthRepository).create({ tenantId: TENANT, userId: id }, row, checked);
      // Time to reach the user's row, which this transaction holds.
      await new Promise((done) => setTimeout(done, 300));
    });
    expect(await signingIn).toBe(false);
    expect(await db.session.count({ where: { userId: id } })).toBe(0);
  });

  test('a demotion stops a switch that is already under way', async () => {
    const { id } = await person({ isSuperAdmin: true });
    const session = await db.session.findFirstOrThrow({ where: { userId: id } });
    let entering!: Promise<unknown>;
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { isSuperAdmin: false } });
      entering = app
        .get(AuthRepository)
        .enterCompany(id, session.id, other.id)
        .catch((error: unknown) => error);
      await new Promise((done) => setTimeout(done, 300));
    });
    expect(await entering).toMatchObject({ status: 403 });
    const after = await db.session.findUniqueOrThrow({ where: { id: session.id } });
    expect(after.tenantId).toBe(TENANT);
  });

  test('nobody ends their own access', async () => {
    const own = `${accounts}/${admin.id}`;
    for (const body of [{ superAdmin: false }, { isActive: false }])
      expect(await errorOf(admin.agent.patch(own).send(body), 409)).toBe('OWN_ACCOUNT');
    expect(
      await errorOf(admin.agent.post(own + '/password').send({ password: temporary }), 409),
    ).toBe('OWN_ACCOUNT');
    expect((await me(admin.agent)).permissions).toContain('admin');
  });

  test('two super admins ending each other’s access at once leave one', async () => {
    const [a, b] = [await person({ isSuperAdmin: true }), await person({ isSuperAdmin: true })];
    const end = (by: Person, whom: Person) =>
      by.agent.patch(`${accounts}/${whom.id}`).send({ superAdmin: false });
    const answers = await Promise.all([end(a, b), end(b, a)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 403]);
    const left = await db.user.count({ where: { id: { in: [a.id, b.id] }, isSuperAdmin: true } });
    expect(left).toBe(1);
  });

  test('guessing the current password is limited like signing in', async () => {
    const { agent } = await person();
    const guess = () =>
      agent
        .post(route + '/auth/password')
        .send({ currentPassword: 'guess', newPassword: password });
    for (let i = 0; i < 10; i++) await guess().expect(400);
    expect(await errorOf(guess(), 429)).toBe('RATE_LIMITED');
    await agent.get(route + '/auth/me').expect(200);
  });
});
