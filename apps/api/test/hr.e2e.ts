import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { hash } from 'bcryptjs';
import sharp from 'sharp';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { searchKey, type Suggestion } from '@cottonil/shared';
import { SEARCH_FIXTURE } from './search-fixture';
import { setup } from '../src/app.setup';
import { DatabaseService } from '../src/database/database.service';
import * as ocr from '../src/modules/hr/scans/ocr';
import { ScansRepository } from '../src/modules/hr/scans/scans.repository';
import { TENANT } from './tenant';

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
  // Set in beforeAll to the "QA" department (§4: a hire points at a shown department).
  departmentId: '',
  jobTitle: 'Inspector',
  startDate: '2026-12-01',
  nationalId: '00000000000001',
  scanIds: [] as string[],
};
// Synthetic pay item types written straight to the table (§4), set in beforeAll: the §3 worked
// example's transport allowance and overtime, and its lateness deduction.
const payTypes = { transport: '', overtime: '', lateness: '' };
const payType = async (kind: 'ADDITION' | 'DEDUCTION', nameEn: string, nameAr: string) =>
  (
    await db.payItemType.create({
      data: { tenantId: TENANT, kind, nameEn, nameAr, sortOrder: 1 },
      select: { id: true },
    })
  ).id;
const line = (amount: number, typeId = payTypes.overtime) => ({ typeId, amount });
const deduction = (amount: number) => line(amount, payTypes.lateness);
const pay = () => ({
  employeeId,
  month: '2026-12',
  base: 800000,
  additions: [line(30000, payTypes.transport), line(20000)],
  deductions: [deduction(12550)],
});
// Synthetic departments written straight to the table (§4), by English name.
const departments: Record<string, { id: string; nameEn: string; nameAr: string }> = {};
const department = async (nameEn: string, nameAr: string = nameEn) =>
  (departments[nameEn] = await db.department.create({
    data: { tenantId: TENANT, nameEn, nameAr, sortOrder: Object.keys(departments).length + 1 },
    select: { id: true, nameEn: true, nameAr: true },
  }));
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
        tenantId: TENANT,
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
  await department('QA', 'الجودة');
  await department('Embroidery', 'التطريز');
  await department('Sewing', 'الخياطة');
  await department('خط ٢');
  hire.departmentId = departments.QA.id;
  payTypes.transport = await payType('ADDITION', 'Fixture transport', 'انتقال تجريبي');
  payTypes.overtime = await payType('ADDITION', 'Fixture overtime', 'إضافي تجريبي');
  payTypes.lateness = await payType('DEDUCTION', 'Fixture lateness', 'تأخير تجريبي');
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
  // A hire is not an account. Counted around it: other suites share this database.
  const accounts = await db.user.count();
  const created = await post(hire).expect(201);
  expect(created.body.data.code).toMatch(/^EMP-\d+$/);
  expect(await db.user.count()).toBe(accounts);
});
test('S3 reject foreign and expired scans', async () => {
  for (const [userId, offset] of [
    [other, 60000],
    [operator, -60000],
  ] as const) {
    const scan = await db.scan.create({
      data: {
        tenantId: TENANT,
        userId,
        kind: 'nationalId',
        expiresAt: new Date(Date.now() + offset),
      },
    });
    await post({ ...hire, nationalId: '00000000000002', scanIds: [scan.id] }).expect(404);
  }
});
test('S4 replay after real scan consumption', async () => {
  const documents = [
    {
      kind: 'nationalId',
      lines: ['Name: Sara Adel', 'National ID: 29806170104513', 'DOB: 1998-06-17'],
    },
    {
      kind: 'birthCertificate',
      lines: [
        'Father ID: 27001010100015',
        'Child ID: 29806170104513',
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
          value: '29806170104513',
          needsReview: true,
        }),
      );
      return body.data.scanId as string;
    }),
  );
  const data = { ...hire, nationalId: '29806170104513', scanIds: ids },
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
  // The optional fields count too, and empty ones are the same hire as none.
  for (const extra of [{ motherName: 'هالة منير' }, { idExpiryDate: '2031-08-24' }])
    expect((await post({ ...data, ...extra }, key).expect(409)).body.error).toBe('KEY_REUSED');
  await post({ ...data, motherName: '', idExpiryDate: null }, key).expect(201);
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
        .send({
          ...pay(),
          base: 10000,
          additions: [],
          deductions: [deduction(10000), deduction(1)],
        })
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
// ID card back (§2, amended 2026-12-17). Synthetic IDs only, built with the 14th-digit check.
// The reader is the other half of this feature: these tests pin the endpoint, retention and hire
// rules, so a back scan's reading is stubbed with the contract (national ID only, name and date null).
describe('ID card back scans', () => {
  let card: Buffer;
  const backFields = (nationalId: string | null): Suggestion[] => [
    { field: 'fullName', value: null, needsReview: true },
    { field: 'nationalId', value: nationalId, needsReview: true },
    { field: 'birthDate', value: null, needsReview: true },
  ];
  async function scanBack(agent: typeof api, nationalId: string) {
    const read = jest.spyOn(ocr, 'recognizeImage').mockResolvedValueOnce(backFields(nationalId));
    try {
      const { body } = await agent
        .post(scans)
        .field('kind', 'nationalIdBack')
        .attach('image', card, 'back.png')
        .expect(201);
      expect(read).toHaveBeenCalledWith(expect.any(Buffer), 'image/png', 'nationalIdBack');
      return body.data as { scanId: string; kind: string; expiresAt: string; fields: Suggestion[] };
    } finally {
      read.mockRestore();
    }
  }
  const scanRow = (userId: string, kind: string) =>
    db.scan.create({
      data: { tenantId: TENANT, userId, kind, expiresAt: new Date(Date.now() + 60000) },
    });
  beforeAll(async () => {
    // A blank card-sized image: nothing on it can be read.
    card = await sharp({
      create: { width: 856, height: 540, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
  });

  test('POST /hr/scans with kind=nationalIdBack: 201, ID only, name and date null', async () => {
    const result = await scanBack(api, '29806170104513');
    expect(Object.keys(result).sort()).toEqual(['expiresAt', 'fields', 'kind', 'scanId']);
    expect(result.kind).toBe('nationalIdBack');
    expect(result.fields).toEqual(backFields('29806170104513'));
    await api.delete(scans + '/' + result.scanId).expect(200);
  });

  test('unknown kind: 400', async () => {
    for (const kind of ['nationalIdFront', 'passport', '']) {
      const res = await api
        .post(scans)
        .field('kind', kind)
        .attach('image', card, 'card.png')
        .expect(400);
      expect(res.body.error).toBe('INVALID_INPUT');
    }
  });

  test('hire with 3 scan ids: accepted, and all three are consumed', async () => {
    const rows = await Promise.all(
      ['nationalId', 'nationalIdBack', 'birthCertificate'].map((kind) => scanRow(operator, kind)),
    );
    const ids = rows.map((row) => row.id);
    await post({ ...hire, nationalId: '29806170104548', scanIds: ids }).expect(201);
    expect(await db.scan.count({ where: { id: { in: ids } } })).toBe(0);
  });

  test('hire with 4 scan ids: 400, and none is consumed', async () => {
    const rows = await Promise.all(
      ['nationalId', 'nationalIdBack', 'birthCertificate', 'nationalId'].map((kind) =>
        scanRow(operator, kind),
      ),
    );
    const ids = rows.map((row) => row.id);
    const res = await post({ ...hire, nationalId: '29806170104572', scanIds: ids }).expect(400);
    expect(res.body.error).toBe('INVALID_INPUT');
    expect(await db.scan.count({ where: { id: { in: ids } } })).toBe(4);
    await db.scan.deleteMany({ where: { id: { in: ids } } });
  });

  test('back scan discarded on confirm and on cancel: gone', async () => {
    const confirmed = await scanBack(api, '29806170104581');
    const created = await post({
      ...hire,
      nationalId: '29806170104581',
      scanIds: [confirmed.scanId],
    }).expect(201);
    expect(await db.scan.count({ where: { id: confirmed.scanId } })).toBe(0);
    expect(
      await db.audit.count({
        where: { recordId: created.body.data.id, action: 'hr.employee.created' },
      }),
    ).toBe(1);

    const cancelled = await scanBack(api, '29806170104513');
    const removed = await api.delete(scans + '/' + cancelled.scanId).expect(200);
    expect(removed.body.data).toEqual({ removed: true });
    expect(await db.scan.count({ where: { id: cancelled.scanId } })).toBe(0);
    expect(
      await db.audit.count({ where: { recordId: cancelled.scanId, action: 'hr.scan.removed' } }),
    ).toBe(1);
  });

  test('back scan after 15 minutes: expired; hire referencing it → 404', async () => {
    const before = Date.now();
    const scan = await scanBack(api, '29806170104572');
    const expiresAt = new Date(scan.expiresAt).getTime();
    expect(expiresAt).toBeGreaterThanOrEqual(before + 15 * 60_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 15 * 60_000);
    // Fifteen minutes pass.
    await db.scan.update({ where: { id: scan.scanId }, data: { expiresAt: new Date(before) } });
    const res = await post({
      ...hire,
      nationalId: '29806170104572',
      scanIds: [scan.scanId],
    }).expect(404);
    expect(res.body.error).toBe('NOT_FOUND');
    expect(await db.employee.count({ where: { nationalId: '29806170104572' } })).toBe(0);
    await app.get(ScansRepository).purgeExpired();
    expect(await db.scan.count({ where: { id: scan.scanId } })).toBe(0);
  });

  test("hire referencing another operator's back scan: 404", async () => {
    const theirs = await scanBack(hr, '29806170104572');
    const res = await post({
      ...hire,
      nationalId: '29806170104572',
      scanIds: [theirs.scanId],
    }).expect(404);
    expect(res.body.error).toBe('NOT_FOUND');
    await api.delete(scans + '/' + theirs.scanId).expect(404);
    expect(await db.scan.count({ where: { id: theirs.scanId } })).toBe(1);
    await hr.delete(scans + '/' + theirs.scanId).expect(200);
  });

  test('back image: never stored or logged; only the opaque reference row exists', async () => {
    // An ID no other test hires, so the employee count below proves nothing was created.
    const nationalId = '29806170104602';
    const printed: string[] = [];
    const out = jest.spyOn(process.stdout, 'write');
    const err = jest.spyOn(process.stderr, 'write');
    const scan = await scanBack(api, nationalId).finally(() => {
      for (const [chunk] of [...out.mock.calls, ...err.mock.calls]) printed.push(String(chunk));
      out.mockRestore();
      err.mockRestore();
    });
    expect(printed.filter((line) => line.includes(nationalId))).toEqual([]);
    const row = await db.scan.findUniqueOrThrow({ where: { id: scan.scanId } });
    expect(Object.keys(row).sort()).toEqual(['expiresAt', 'id', 'kind', 'tenantId', 'userId']);
    expect(row).toMatchObject({ userId: operator, kind: 'nationalIdBack' });
    expect(JSON.stringify(row)).not.toContain(nationalId);
    const audits = await db.audit.findMany({ where: { recordId: scan.scanId } });
    expect(audits.map((a) => a.action)).toEqual(['hr.scan.created']);
    expect(JSON.stringify(audits)).not.toContain(nationalId);
    expect(await db.employee.count({ where: { nationalId } })).toBe(0);
    await api.delete(scans + '/' + scan.scanId).expect(200);
  });

  test('ID failing the check digit typed by HR: accepted (manual entry checks 14 digits only)', async () => {
    // 29806170104548 is valid; changing its last digit breaks the check, not the 14-digit rule.
    const created = await post({ ...hire, nationalId: '29806170104549' }).expect(201);
    expect(created.body.data.nationalId).toBe('29806170104549');
    await post({ ...hire, nationalId: '2980617010454' }).expect(400);
  });

  test('back scan 422, HR types everything: hire created', async () => {
    const before = await db.scan.count();
    const failed = await api
      .post(scans)
      .field('kind', 'nationalIdBack')
      .attach('image', card, 'blank-back.png')
      .expect(422);
    expect(failed.body.error).toBe('UNREADABLE_IMAGE');
    expect(failed.body.data).toBeUndefined();
    expect(await db.scan.count()).toBe(before);
    const created = await post({ ...hire, nationalId: '29806170104556', scanIds: [] }).expect(201);
    expect(created.body.data).toMatchObject({
      nationalId: '29806170104556',
      code: expect.stringMatching(/^EMP-\d+$/),
    });
  });

  test("back-scan ID equal to an existing employee's: 409 as today, no profile disclosed", async () => {
    const existing = await db.employee.create({
      data: {
        tenantId: TENANT,
        fullName: 'Hana Duplicate Fixture',
        nationalId: '29806170104564',
        birthDate: new Date('1998-06-17'),
        departmentId: departments.Embroidery.id,
        jobTitle: 'Supervisor',
        startDate: new Date('2025-03-01'),
        createdBy: other,
        requestKey: randomUUID(),
        fingerprint: 'fixture',
      },
    });
    const scan = await scanBack(api, '29806170104564');
    const res = await post({
      ...hire,
      nationalId: scan.fields.find((f) => f.field === 'nationalId')!.value!,
      scanIds: [scan.scanId],
    }).expect(409);
    expect(res.body.error).toBe('DUPLICATE_ID');
    expect(res.body.data).toBeUndefined();
    const text = JSON.stringify(res.body);
    for (const leak of [existing.id, existing.code, existing.fullName, 'Embroidery', 'Supervisor'])
      expect(text).not.toContain(leak);
    expect(await db.employee.count({ where: { nationalId: '29806170104564' } })).toBe(1);
    await api.delete(scans + '/' + scan.scanId).expect(200);
  });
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
test('employee details: the full profile names who created the record and when, for HR only', async () => {
  const before = Date.now();
  const created = await hr
    .post(people)
    .set('Idempotency-Key', randomUUID())
    .send({ ...hire, fullName: 'Details Sample', nationalId: '00000000007301' })
    .expect(201);
  const id = created.body.data.id;
  const profile = (await hr.get(people + '/' + id).expect(200)).body.data;
  expect(profile).toMatchObject({
    id,
    code: created.body.data.code,
    fullName: 'Details Sample',
    nationalId: '00000000007301',
    department: { id: departments.QA.id, nameEn: 'QA', nameAr: 'الجودة' },
    createdBy: 'hr',
  });
  const at = Date.parse(profile.createdAt);
  expect(at).toBeGreaterThanOrEqual(before - 1000);
  expect(at).toBeLessThanOrEqual(Date.now() + 1000);
  expect(profile).not.toHaveProperty('creator');
  expect(profile).not.toHaveProperty('fingerprint');
  // Another operator reads the same creator; payroll-only and anonymous never see the profile.
  // (The shared demo agent signed out in an earlier test, so sign the demo operator in afresh.)
  const demo = request.agent(app.getHttpServer());
  await demo
    .post(route + '/auth/login')
    .send({ email: 'demo@cottonil.example', password })
    .expect(200);
  expect((await demo.get(people + '/' + id).expect(200)).body.data.createdBy).toBe('hr');
  await payroll.get(people + '/' + id).expect(403);
  await request(app.getHttpServer())
    .get(people + '/' + id)
    .expect(401);
  await hr.get(people + '/' + randomUUID()).expect(404);
  await hr.get(people + '/not-a-uuid').expect(400);
  // A record with no creation audit still opens; its creation time is simply unknown.
  await db.audit.deleteMany({ where: { recordId: id } });
  const unaudited = (await hr.get(people + '/' + id).expect(200)).body.data;
  expect(unaudited.createdAt).toBeNull();
  expect(unaudited.createdBy).toBe('hr');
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
    .send({
      ...hire,
      fullName: fields.fullName,
      jobTitle: fields.jobTitle,
      departmentId: departments['خط ٢'].id,
      nationalId: '00000000009013',
    })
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

describe('payroll employee lookup', () => {
  const lookup = route + '/hr/payroll/employees';
  type Option = {
    id: string;
    code: string;
    fullName: string;
    department: { id: string; nameEn: string; nameAr: string };
  };
  let none: typeof api, mona: Option, arabic: Option, future: Option;
  const ahmeds: Option[] = [];
  // Synthetic fixtures written straight to the table so each one's code is the next in sequence.
  const fixture = (
    fullName: string,
    nationalId: string,
    extra: { department?: string; jobTitle?: string; startDate?: string } = {},
  ) =>
    db.employee.create({
      data: {
        tenantId: TENANT,
        fullName,
        nationalId,
        birthDate: new Date('1990-01-01'),
        departmentId: departments[extra.department ?? 'Sewing'].id,
        jobTitle: extra.jobTitle ?? 'Machinist',
        startDate: new Date(extra.startDate ?? '2026-11-01'),
        createdBy: operator,
        requestKey: randomUUID(),
        fingerprint: 'fixture',
      },
      select: {
        id: true,
        code: true,
        fullName: true,
        department: { select: { id: true, nameEn: true, nameAr: true } },
      },
    });
  const find = (query: string) => payroll.get(lookup + query);
  const number = (code: string) => Number(code.slice(4));
  const refusedQuietly = (body: Record<string, unknown>) => {
    expect(body.data).toBeUndefined();
    expect(body.meta).toBeUndefined();
    const text = JSON.stringify(body);
    for (const leak of [mona.fullName, mona.code, mona.id, 'total'])
      expect(text).not.toContain(leak);
  };
  beforeAll(async () => {
    mona = await fixture('Mona Adel Farouk', '29001011234567');
    arabic = await fixture('منى عادل فاروق', '29105051111111', { department: 'Embroidery' });
    future = await fixture('Future Starter Lookup', '29202021111111', { startDate: '2027-03-01' });
    for (let i = 1; i <= 23; i++)
      ahmeds.push(await fixture(`Ahmed Lookup ${i}`, '300000000000' + String(i).padStart(2, '0')));
    const email = 'none@cottonil.example';
    await db.user.create({
      data: {
        tenantId: TENANT,
        email,
        passwordHash: await hash(password, 4),
        displayName: 'none',
        permissions: [],
      },
    });
    none = request.agent(app.getHttpServer());
    await none
      .post(route + '/auth/login')
      .send({ email, password })
      .expect(200);
  });

  test('P1 payroll lookup returns only id, code, name and department in the envelope', async () => {
    for (const q of ['mona', encodeURIComponent(mona.code)]) {
      const { body } = await find('?q=' + q).expect(200);
      expect(Object.keys(body).sort()).toEqual([
        'data',
        'message',
        'meta',
        'statusCode',
        'success',
        'timestamp',
      ]);
      expect(body.meta).toEqual({
        total: 1,
        page: 1,
        limit: 20,
        hasNextPage: false,
        hasPreviousPage: false,
      });
      expect(body.data).toHaveLength(1);
      expect(Object.keys(body.data[0]).sort()).toEqual(['code', 'department', 'fullName', 'id']);
      expect(body.data[0]).toEqual({
        ...mona,
        fullName: 'Mona Adel Farouk',
        department: { id: departments.Sewing.id, nameEn: 'Sewing', nameAr: 'الخياطة' },
      });
      const text = JSON.stringify(body);
      for (const leak of [
        '29001011234567',
        '1990-01-01',
        '2026-11-01',
        'Machinist',
        ...['nationalId', 'idSuffix', 'birthDate', 'startDate', 'jobTitle', 'age', 'status'].map(
          (key) => `"${key}":`,
        ),
      ])
        expect(text).not.toContain(leak);
    }
  });

  test('P2 lookup refuses anonymous, HR-only and no-grant operators without naming employees', async () => {
    const anon = await request(app.getHttpServer()).get(lookup).expect(401);
    expect(anon.body.error).toBe('SESSION_REQUIRED');
    refusedQuietly(anon.body);
    for (const agent of [hr, none]) {
      const res = await agent.get(lookup + '?q=mona').expect(403);
      expect(res.body.error).toBe('FORBIDDEN');
      refusedQuietly(res.body);
    }
  });

  test('P2 lookup refuses out-of-range q, limit and page with 400 and never clamps', async () => {
    for (const query of [
      '?q=' + 'm'.repeat(101),
      '?q=mona&limit=21',
      '?limit=0',
      '?page=0',
      '?limit=abc',
    ]) {
      const res = await find(query).expect(400);
      expect(res.body.error).toBe('INVALID_INPUT');
      refusedQuietly(res.body);
    }
    expect((await find('?q=' + 'm'.repeat(100)).expect(200)).body.meta.total).toBe(0);
    expect((await find('?q=ahmed&limit=20').expect(200)).body.data).toHaveLength(20);
  });

  test('P3 national ID, birth date, job title, department and ID suffix never find an employee', async () => {
    for (const q of [
      '29001011234567',
      '٢٩٠٠١٠١١٢٣٤٥٦٧',
      '1234567',
      '4567',
      '1990-01-01',
      hire.birthDate,
      'Machinist',
      hire.jobTitle,
      'Sewing',
      'التطريز',
    ]) {
      const { body } = await find('?q=' + encodeURIComponent(q)).expect(200);
      expect({ q, data: body.data, total: body.meta.total }).toEqual({ q, data: [], total: 0 });
    }
  });

  test('P4 lookup pages 23 matches in code order', async () => {
    const codes = ahmeds.map((a) => a.code);
    expect(codes.map(number)).toEqual([...codes.map(number)].sort((a, b) => a - b));
    const one = (await find('?q=ahmed&page=1').expect(200)).body;
    expect(one.data).toEqual(ahmeds.slice(0, 20));
    expect(one.meta).toMatchObject({ total: 23, page: 1, limit: 20, hasNextPage: true });
    const two = (await find('?q=ahmed&page=2').expect(200)).body;
    expect(two.data).toEqual(ahmeds.slice(20));
    expect(two.meta).toMatchObject({ total: 23, page: 2, hasNextPage: false });
  });

  test('P1 lookup matches code digits in either digit set, trimmed text and names in any case or language', async () => {
    const digits = mona.code.slice(4);
    const arabicDigits = digits.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
    for (const q of [digits, arabicDigits, ' mona ', 'ADEL far', 'mOnA aDeL'])
      expect((await find('?q=' + encodeURIComponent(q)).expect(200)).body.data).toEqual([mona]);
    const partial = await find('?q=' + encodeURIComponent('عادل')).expect(200);
    expect(partial.body.data).toEqual([arabic]);
  });

  test('lookup ignores Arabic letter variants, marks, spaces inside names and word order', async () => {
    const fatma = await fixture('فاطمة أحمد الزهراء', '29303031111111');
    const abdo = await fixture('عبد الرحمن مؤمن', '29404041111111');
    const found = async (q: string) =>
      (await find('?q=' + encodeURIComponent(q)).expect(200)).body.data.map((o: Option) => o.id);
    for (const q of ['فاطمه', 'احمد الزهراء', 'الزهراء فاطمة', 'فَاطِمَة', 'فاطـمة'])
      expect({ q, ids: await found(q) }).toEqual({ q, ids: [fatma.id] });
    for (const q of ['عبدالرحمن', 'عبد الرحمن', 'مومن'])
      expect({ q, ids: await found(q) }).toEqual({ q, ids: [abdo.id] });
    expect(await found('مني')).toEqual([arabic.id]);
    expect(await found('فاطمة سالم')).toEqual([]);
    await db.employee.deleteMany({ where: { id: { in: [fatma.id, abdo.id] } } });
  });

  test('the directory search uses the same rule: folded names in any order and codes', async () => {
    const ids = async (q: string) =>
      (await hr.get(people + '?q=' + encodeURIComponent(q)).expect(200)).body.data.map(
        (e: { id: string }) => e.id,
      );
    expect(await ids('مني عادل')).toEqual([arabic.id]);
    expect(await ids('فاروق منى')).toEqual([arabic.id]);
    expect(await ids(arabic.code.toLowerCase())).toEqual([arabic.id]);
  });

  test('a name holding Arabic-Indic digits is found by typing them in either digit set, and by no other number', async () => {
    // A name word no other fixture contains (ريم is inside مريم) and five digits, so no
    // four-digit employee code can match however many employees the suite has hired.
    const reem = await fixture('زمردة ٠٧٣٩١', '29606061111111');
    const found = async (q: string) =>
      (await find('?q=' + encodeURIComponent(q)).expect(200)).body.data.map((o: Option) => o.id);
    expect(await found('زمردة ٠٧٣٩١')).toEqual([reem.id]);
    expect(await found('زمردة 07391')).toEqual([reem.id]);
    expect(await found('زمردة ٠٧٣٩٢')).toEqual([]);
    // A code typed in Arabic-Indic digits finds that one employee, never every code.
    expect(
      await found('emp-' + mona.code.slice(4).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)])),
    ).toEqual([mona.id]);
    await db.employee.delete({ where: { id: reem.id } });
  });

  test('lookup with no q lists the first page of every employee in code order', async () => {
    const { body } = await find('').expect(200);
    expect(body.meta).toMatchObject({
      page: 1,
      limit: 20,
      total: await db.employee.count({ where: { tenantId: TENANT } }),
    });
    expect(body.data).toHaveLength(20);
    const codes = body.data.map((o: Option) => number(o.code));
    expect(codes).toEqual([...codes].sort((a, b) => a - b));
    const first = await db.employee.findMany({ select: { code: true } });
    expect(codes[0]).toBe(Math.min(...first.map((e) => number(e.code))));
    const blank = await find('?q=%20%20').expect(200);
    expect(blank.body.data).toEqual(body.data);
  });

  test('lookup finds an employee who starts after the chosen month; preview refuses that month and accepts the start month', async () => {
    const found = await find('?q=future').expect(200);
    expect(found.body.data).toEqual([future]);
    const run = (month: string) =>
      payroll.post(preview).send({ ...pay(), employeeId: future.id, month });
    const refused = await run('2026-12').expect(400);
    expect(refused.body.error).toBe('MONTH_BEFORE_START');
    expect(refused.body.data).toBeUndefined();
    const res = await run('2027-03').expect(200);
    expect(res.body.data).toMatchObject({ employeeId: future.id, net: 837450 });
  });

  test('P11 P12 preview validates types, amounts, base and row limits on the server', async () => {
    const send = (data: object) =>
      payroll.post(preview).send({ ...pay(), employeeId: mona.id, ...data });
    const rows = (count: number, make = line) => Array.from({ length: count }, () => make(100));
    for (const data of [
      // A typed label is no longer a line (§4): every line names a type.
      { additions: [{ label: 'Overtime', amount: 5000 }] },
      { additions: [{ ...line(5000), label: 'Overtime' }] },
      { additions: [{ amount: 5000 }] },
      { additions: [{ typeId: '', amount: 5000 }] },
      { deductions: [{ typeId: 'not-a-uuid', amount: 5000 }] },
      { additions: rows(101) },
      { deductions: rows(101, deduction) },
      { base: -1 },
      { base: 0 },
      { additions: [line(-1)] },
      { deductions: [deduction(0.5)] },
    ]) {
      const res = await send(data).expect(400);
      expect(res.body.error).toBe('INVALID_INPUT');
      expect(res.body.data).toBeUndefined();
    }
    const full = await send({ additions: rows(100), deductions: rows(100, deduction) }).expect(200);
    expect(full.body.data).toMatchObject({ totalAdditions: 10000, totalDeductions: 10000 });
    // The base must be above zero (§3), but deductions may still take the net to zero.
    const zero = await send({ base: 100, additions: [], deductions: [deduction(100)] }).expect(200);
    expect(zero.body.data.net).toBe(0);
    const unchanged = await send({ additions: [line(0)], deductions: [] }).expect(200);
    expect(unchanged.body.data.net).toBe(800000);
  });

  test('P14 preview refuses an unknown employee and malformed months without figures', async () => {
    const missing = await payroll
      .post(preview)
      .send({ ...pay(), employeeId: randomUUID() })
      .expect(404);
    expect(missing.body.error).toBe('NOT_FOUND');
    expect(missing.body.data).toBeUndefined();
    for (const month of ['2026-12-15', '2026-13', '2026-1']) {
      const res = await payroll
        .post(preview)
        .send({ ...pay(), employeeId: mona.id, month })
        .expect(400);
      expect(res.body.error).toBe('INVALID_INPUT');
      expect(res.body.data).toBeUndefined();
    }
  });

  test('a lookup and two previews keep nothing', async () => {
    const counts = () =>
      Promise.all([
        db.user.count(),
        db.session.count(),
        db.scan.count(),
        db.employee.count(),
        db.audit.count(),
      ]);
    const before = await counts();
    await find('?q=mona').expect(200);
    for (let i = 0; i < 2; i++)
      await payroll
        .post(preview)
        .send({ ...pay(), employeeId: mona.id })
        .expect(200);
    expect(await counts()).toEqual(before);
  });
});

// The two folds must agree: search_fold (SQL, fills the generated columns) and searchKey (JS, folds
// the typed query). Ported from the school ERP's search-fold e2e.
describe('search_fold (SQL) equals searchKey (JS)', () => {
  const strings = [
    ...new Set<string>([
      ...SEARCH_FIXTURE.strings,
      ...SEARCH_FIXTURE.same.flat(),
      ...SEARCH_FIXTURE.matches.flat(),
      ...SEARCH_FIXTURE.misses.flat(),
    ]),
  ];
  test.each(strings.map((s) => [JSON.stringify(s), s]))('%s', async (_label, s) => {
    const [row] = await db.$queryRaw<{ folded: string }[]>`SELECT search_fold(${s}) AS folded`;
    expect(row.folded).toBe(searchKey(s));
  });

  test('the generated columns follow inserts and updates, and the client never returns them', async () => {
    const row = await db.employee.create({
      data: {
        tenantId: TENANT,
        fullName: '  Abdel  Rahman عَبْد الرَّحمٰن ',
        nationalId: '29505051111119',
        birthDate: new Date('1995-05-05'),
        departmentId: departments.Sewing.id,
        jobTitle: 'Machinist',
        startDate: new Date('2026-11-01'),
        createdBy: operator,
        requestKey: randomUUID(),
        fingerprint: 'fixture',
      },
    });
    expect(row).not.toHaveProperty('searchText');
    expect(row).not.toHaveProperty('searchCompact');
    const read = async () =>
      (
        await db.$queryRaw<{ text: string; compact: string }[]>`
          SELECT search_text AS text, search_compact AS compact FROM "Employee" WHERE id = ${row.id}::uuid`
      )[0];
    const code = row.code.toLowerCase();
    expect(await read()).toEqual({
      text: code + ' abdel rahman عبد الرحمن',
      compact: code + 'abdelrahmanعبدالرحمن',
    });
    await db.employee.update({ where: { id: row.id }, data: { fullName: 'أبو بكر' } });
    expect(await read()).toEqual({ text: code + ' ابو بكر', compact: code + 'ابوبكر' });
    await db.employee.delete({ where: { id: row.id } });
  });

  test('search_fold is IMMUTABLE (generated columns and indexes need it)', async () => {
    const [row] = await db.$queryRaw<{ volatility: string }[]>`
      SELECT provolatile AS volatility FROM pg_proc WHERE proname = 'search_fold'`;
    expect(row.volatility).toBe('i');
  });
});

// §4 Departments: HR's list. Synthetic names only.
describe('departments list', () => {
  const list = route + '/hr/departments';
  const audits = (recordId: string, action: string) =>
    db.audit.count({ where: { recordId, action } });
  const hireInto = (departmentId: string, nationalId: string, key: string = randomUUID()) =>
    hr
      .post(people)
      .set('Idempotency-Key', key)
      .send({ ...hire, fullName: 'Department Fixture ' + nationalId, departmentId, nationalId });

  test('D1 HR adds a department: both names trimmed, shown, last in order, audited', async () => {
    const before = (await hr.get(list + '?includeHidden=true').expect(200)).body.data as {
      sortOrder: number;
    }[];
    const res = await hr.post(list).send({ nameEn: '  Cutting ', nameAr: ' القص ' }).expect(201);
    const item = res.body.data;
    expect(Object.keys(item).sort()).toEqual(['id', 'isActive', 'nameAr', 'nameEn', 'sortOrder']);
    expect(item).toMatchObject({ nameEn: 'Cutting', nameAr: 'القص', isActive: true });
    expect(item.sortOrder).toBe(Math.max(0, ...before.map((d) => d.sortOrder)) + 1);
    expect(await audits(item.id, 'hr.department.created')).toBe(1);
    const all = (await hr.get(list).expect(200)).body;
    expect(all.meta).toBeUndefined();
    expect(all.data.at(-1)).toEqual(item);
    const page = (await hr.get(list + '?q=' + encodeURIComponent('cutt')).expect(200)).body;
    expect(page.meta).toMatchObject({ total: 1, page: 1, limit: 20 });
    expect(page.data).toEqual([item]);
    const arabicPage = await hr.get(list + '?q=' + encodeURIComponent('الْقَص') + '&limit=5');
    expect(arabicPage.body.data).toEqual([item]);
  });

  test('D2 names are unique per language after the fold, across shown and hidden departments', async () => {
    const taken = (await hr.post(list).send({ nameEn: 'Finishing', nameAr: 'التشطيب' }).expect(201))
      .body.data;
    const clash = async (body: object, code: string) =>
      expect((await hr.post(list).send(body).expect(409)).body.error).toBe(code);
    await clash({ nameEn: '  FINISHING ', nameAr: 'جديد' }, 'DEPARTMENT_NAME_EN_TAKEN');
    await clash({ nameEn: 'Brand new', nameAr: 'التَّشْطِيب' }, 'DEPARTMENT_NAME_AR_TAKEN');
    // Same text in the other language is no clash: each language is compared on its own.
    await hr.post(list).send({ nameEn: 'التشطيب', nameAr: 'Finishing' }).expect(201);
    await hr
      .patch(list + '/' + taken.id)
      .send({ isActive: false })
      .expect(200);
    await clash({ nameEn: 'finishing', nameAr: 'جديد ٢' }, 'DEPARTMENT_NAME_EN_TAKEN');
    const other = (await hr.post(list).send({ nameEn: 'Dyeing', nameAr: 'الصباغة' }).expect(201))
      .body.data;
    const rename = await hr
      .patch(list + '/' + other.id)
      .send({ nameAr: 'التشطيب' })
      .expect(409);
    expect(rename.body.error).toBe('DEPARTMENT_NAME_AR_TAKEN');
    // Renaming to its own name in another case is no clash.
    await hr
      .patch(list + '/' + other.id)
      .send({ nameEn: 'DYEING' })
      .expect(200);
    expect(
      await db.department.count({
        where: { nameEn: { equals: 'finishing', mode: 'insensitive' } },
      }),
    ).toBe(1);
  });

  test('D2 names are required, trimmed and at most 100 characters', async () => {
    for (const body of [
      { nameEn: '   ', nameAr: 'اسم' },
      { nameEn: 'Name' },
      { nameEn: 'Name', nameAr: '' },
      { nameEn: 'a'.repeat(101), nameAr: 'اسم' },
      { nameEn: 'Name', nameAr: null },
      { nameEn: '\u200b', nameAr: 'اسم صفري' },
      { nameEn: 'Name', nameAr: 'اسم', isActive: false },
      { nameEn: 'Name', nameAr: 'اسم', sortOrder: -1 },
    ])
      expect((await hr.post(list).send(body).expect(400)).body.error).toBe('INVALID_INPUT');
    const longest = await hr
      .post(list)
      .send({ nameEn: 'L'.repeat(100), nameAr: 'ل'.repeat(100) })
      .expect(201);
    for (const body of [{ nameEn: '' }, { nameAr: null }, { isActive: 'no' }, { id: randomUUID() }])
      await hr
        .patch(list + '/' + longest.body.data.id)
        .send(body)
        .expect(400);
  });

  test('D3 a rename shows on every employee at once; a save that changes nothing is not audited', async () => {
    const dept = (await hr.post(list).send({ nameEn: 'Ironing', nameAr: 'الكي' }).expect(201)).body
      .data;
    const created = (await hireInto(dept.id, '00000000007001').expect(201)).body.data;
    expect(created.department).toEqual({ id: dept.id, nameEn: 'Ironing', nameAr: 'الكي' });
    await hr
      .patch(list + '/' + dept.id)
      .send({ nameEn: 'Pressing', nameAr: 'الكَيّ والتغليف' })
      .expect(200);
    const renamed = { id: dept.id, nameEn: 'Pressing', nameAr: 'الكَيّ والتغليف' };
    expect((await hr.get(people + '/' + created.id).expect(200)).body.data.department).toEqual(
      renamed,
    );
    const card = await hr
      .post(people + '/search')
      .send({
        match: 'all',
        rules: [{ field: 'nationalId', condition: 'equals', values: ['00000000007001'] }],
      })
      .expect(200);
    expect(card.body.data[0].department).toEqual(renamed);
    const option = await payroll
      .get(route + '/hr/payroll/employees?q=' + encodeURIComponent(created.code))
      .expect(200);
    expect(option.body.data).toEqual([
      { id: created.id, code: created.code, fullName: created.fullName, department: renamed },
    ]);
    expect(await audits(dept.id, 'hr.department.updated')).toBe(1);
    await hr
      .patch(list + '/' + dept.id)
      .send({ nameEn: 'Pressing', isActive: true })
      .expect(200);
    expect(await audits(dept.id, 'hr.department.updated')).toBe(1);
    // The directory's department filter matches either name, folded.
    for (const value of ['pressing', 'الكي والتغليف'])
      expect(
        (
          await hr
            .post(people + '/search')
            .send({
              match: 'all',
              rules: [
                { field: 'department', condition: 'equals', values: [value] },
                { field: 'nationalId', condition: 'equals', values: ['00000000007001'] },
              ],
            })
            .expect(200)
        ).body.meta.total,
      ).toBe(1);
  });

  test('D4 a hidden department cannot be chosen for a hire; employees who have it keep it', async () => {
    const dept = (await hr.post(list).send({ nameEn: 'Knitting', nameAr: 'التريكو' }).expect(201))
      .body.data;
    const key = randomUUID();
    const kept = (await hireInto(dept.id, '00000000007002', key).expect(201)).body.data;
    const hidden = await hr
      .patch(list + '/' + dept.id)
      .send({ isActive: false })
      .expect(200);
    expect(hidden.body.data).toMatchObject({ id: dept.id, isActive: false });
    const refused = await hireInto(dept.id, '00000000007003').expect(400);
    expect(refused.body.error).toBe('DEPARTMENT_HIDDEN');
    expect(await db.employee.count({ where: { nationalId: '00000000007003' } })).toBe(0);
    // A retry of the hire made before the department was hidden still replays.
    expect((await hireInto(dept.id, '00000000007002', key).expect(201)).body.data.id).toBe(kept.id);
    expect((await hr.get(people + '/' + kept.id).expect(200)).body.data.department).toEqual({
      id: dept.id,
      nameEn: 'Knitting',
      nameAr: 'التريكو',
    });
    const shown = (await hr.get(list).expect(200)).body.data as { id: string }[];
    expect(shown.map((d) => d.id)).not.toContain(dept.id);
    const all = (await hr.get(list + '?includeHidden=true').expect(200)).body.data as {
      id: string;
    }[];
    expect(all.map((d) => d.id)).toContain(dept.id);
    const missing = await hireInto(randomUUID(), '00000000007004').expect(400);
    expect(missing.body.error).toBe('DEPARTMENT_NOT_FOUND');
    await hireInto('not-a-uuid', '00000000007004').expect(400);
    await hr
      .patch(list + '/' + dept.id)
      .send({ isActive: true })
      .expect(200);
    await hireInto(dept.id, '00000000007003').expect(201);
  });

  test('D5 a department is never deleted, and an unknown one is 404', async () => {
    const dept = (await hr.post(list).send({ nameEn: 'Laundry', nameAr: 'الغسيل' }).expect(201))
      .body.data;
    await hr.delete(list + '/' + dept.id).expect(404);
    await api.delete(list + '/' + dept.id).expect(404);
    expect(await db.department.count({ where: { id: dept.id } })).toBe(1);
    await hr
      .patch(list + '/' + randomUUID())
      .send({ nameEn: 'Ghost' })
      .expect(404);
    await hr
      .patch(list + '/not-a-uuid')
      .send({ nameEn: 'Ghost' })
      .expect(400);
    // An employee holds its department: the database refuses deleting one in use.
    await expect(db.department.delete({ where: { id: departments.QA.id } })).rejects.toThrow();
  });

  test('D6 only HR access manages departments; payroll-only and anonymous are refused', async () => {
    const dept = (await hr.post(list).send({ nameEn: 'Printing', nameAr: 'الطباعة' }).expect(201))
      .body.data;
    const anon = request(app.getHttpServer());
    for (const res of [
      await anon.get(list).expect(401),
      await anon.post(list).send({ nameEn: 'X', nameAr: 'س' }).expect(401),
    ])
      expect(res.body.error).toBe('SESSION_REQUIRED');
    for (const res of [
      await payroll.get(list).expect(403),
      await payroll.get(list + '?includeHidden=true&page=1').expect(403),
      await payroll.post(list).send({ nameEn: 'Payroll dept', nameAr: 'قسم الرواتب' }).expect(403),
      await payroll
        .patch(list + '/' + dept.id)
        .send({ isActive: false })
        .expect(403),
    ]) {
      expect(res.body.error).toBe('FORBIDDEN');
      expect(JSON.stringify(res.body)).not.toContain('Printing');
    }
    expect(await db.department.count({ where: { nameEn: 'Payroll dept' } })).toBe(0);
    expect((await db.department.findUnique({ where: { id: dept.id } }))?.isActive).toBe(true);
  });

  test('D7 page mode pages in order and refuses out-of-range values', async () => {
    const first = (await hr.get(list + '?includeHidden=true&page=1&limit=2').expect(200)).body;
    const second = (await hr.get(list + '?includeHidden=true&page=2&limit=2').expect(200)).body;
    expect(first.meta).toMatchObject({ page: 1, limit: 2, hasNextPage: true });
    expect(second.meta.total).toBe(first.meta.total);
    const whole = (await hr.get(list + '?includeHidden=true').expect(200)).body.data;
    // The pages are the whole list's first four, in its order (position, then English name).
    expect([...first.data, ...second.data]).toEqual(whole.slice(0, 4));
    const positions = whole.map((d: { sortOrder: number }) => d.sortOrder);
    expect(positions).toEqual([...positions].sort((a: number, b: number) => a - b));
    for (const query of [
      '?page=0',
      '?limit=101',
      '?limit=abc',
      '?includeHidden=yes',
      '?q=' + 'q'.repeat(101),
    ])
      await hr.get(list + query).expect(400);
  });
});

describe('pay item types list', () => {
  const list = route + '/hr/payroll/item-types';
  type Type = {
    id: string;
    kind: 'ADDITION' | 'DEDUCTION';
    nameEn: string;
    nameAr: string;
    defaultAmount: number | null;
    sortOrder: number;
    isActive: boolean;
  };
  const audits = (recordId: string, action: string) =>
    db.audit.count({ where: { recordId, action } });
  const add = async (body: object) =>
    (await payroll.post(list).send(body).expect(201)).body.data as Type;
  const run = (additions: object[], deductions: object[] = []) =>
    payroll.post(preview).send({ ...pay(), additions, deductions });

  test('T1 payroll adds both kinds: names trimmed, default kept, last in order, audited', async () => {
    const before = (await payroll.get(list + '?includeHidden=true').expect(200)).body
      .data as Type[];
    const bonus = await add({ kind: 'ADDITION', nameEn: '  Bonus ', nameAr: ' مكافأة ' });
    expect(Object.keys(bonus).sort()).toEqual([
      'defaultAmount',
      'id',
      'isActive',
      'kind',
      'nameAr',
      'nameEn',
      'sortOrder',
    ]);
    expect(bonus).toMatchObject({
      kind: 'ADDITION',
      nameEn: 'Bonus',
      nameAr: 'مكافأة',
      defaultAmount: null,
      isActive: true,
    });
    expect(bonus.sortOrder).toBe(Math.max(0, ...before.map((t) => t.sortOrder)) + 1);
    const absence = await add({
      kind: 'DEDUCTION',
      nameEn: 'Absence',
      nameAr: 'غياب',
      defaultAmount: 40000,
    });
    expect(absence).toMatchObject({ kind: 'DEDUCTION', defaultAmount: 40000 });
    expect(await audits(bonus.id, 'payroll.item_type.created')).toBe(1);
    const all = (await payroll.get(list).expect(200)).body;
    expect(all.meta).toBeUndefined();
    expect(all.data.slice(-2)).toEqual([bonus, absence]);
    // ?kind= gives one kind only, in order; a page searches either name.
    const deductions = (await payroll.get(list + '?kind=DEDUCTION').expect(200)).body
      .data as Type[];
    expect(deductions.every((t) => t.kind === 'DEDUCTION')).toBe(true);
    expect(deductions.map((t) => t.id)).toContain(absence.id);
    expect(deductions.map((t) => t.id)).not.toContain(bonus.id);
    const page = (
      await payroll.get(list + '?kind=ADDITION&q=' + encodeURIComponent('مكافاه')).expect(200)
    ).body;
    expect(page.meta).toMatchObject({ total: 1, page: 1, limit: 20 });
    expect(page.data).toEqual([bonus]);
    for (const query of ['?kind=OTHER', '?kind=addition', '?page=0', '?limit=101'])
      await payroll.get(list + query).expect(400);
  });

  test('T2 names are unique per language within a kind after the fold, hidden ones included; the other kind may share them', async () => {
    const taken = await add({ kind: 'ADDITION', nameEn: 'Night shift', nameAr: 'وردية ليلية' });
    const clash = async (body: object, code: string) =>
      expect((await payroll.post(list).send(body).expect(409)).body.error).toBe(code);
    await clash(
      { kind: 'ADDITION', nameEn: ' NIGHT   shift', nameAr: 'جديد' },
      'PAY_ITEM_TYPE_NAME_EN_TAKEN',
    );
    await clash(
      { kind: 'ADDITION', nameEn: 'Fresh', nameAr: 'وَرْدِيَّة ليليه' },
      'PAY_ITEM_TYPE_NAME_AR_TAKEN',
    );
    // The same names as a deduction are no clash.
    const other = await add({ kind: 'DEDUCTION', nameEn: 'Night shift', nameAr: 'وردية ليلية' });
    expect(other.kind).toBe('DEDUCTION');
    await payroll
      .patch(list + '/' + taken.id)
      .send({ isActive: false })
      .expect(200);
    await clash(
      { kind: 'ADDITION', nameEn: 'night shift', nameAr: 'جديد ٢' },
      'PAY_ITEM_TYPE_NAME_EN_TAKEN',
    );
    const rename = await add({ kind: 'ADDITION', nameEn: 'Holiday', nameAr: 'عطلة' });
    expect(
      (
        await payroll
          .patch(list + '/' + rename.id)
          .send({ nameEn: 'Night Shift' })
          .expect(409)
      ).body.error,
    ).toBe('PAY_ITEM_TYPE_NAME_EN_TAKEN');
    // Renaming to its own name in another case is no clash.
    await payroll
      .patch(list + '/' + rename.id)
      .send({ nameEn: 'HOLIDAY' })
      .expect(200);
  });

  test('T3 the kind never changes, and a save that changes nothing is not audited', async () => {
    const type = await add({ kind: 'ADDITION', nameEn: 'Meal allowance', nameAr: 'بدل وجبة' });
    for (const kind of ['DEDUCTION', 'ADDITION']) {
      const res = await payroll
        .patch(list + '/' + type.id)
        .send({ kind })
        .expect(400);
      expect(res.body.error).toBe('PAY_ITEM_TYPE_KIND_FIXED');
    }
    await payroll
      .patch(list + '/' + type.id)
      .send({ kind: 'OTHER' })
      .expect(400);
    expect((await db.payItemType.findUnique({ where: { id: type.id } }))?.kind).toBe('ADDITION');
    await payroll
      .patch(list + '/' + type.id)
      .send({ nameEn: 'Meal allowance', defaultAmount: null })
      .expect(200);
    expect(await audits(type.id, 'payroll.item_type.updated')).toBe(0);
    await payroll
      .patch(list + '/' + type.id)
      .send({ defaultAmount: 5000 })
      .expect(200);
    expect(await audits(type.id, 'payroll.item_type.updated')).toBe(1);
  });

  test('T4 a default amount is 0 to the line limit in whole piastres, and null clears it', async () => {
    for (const defaultAmount of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '300.00', true])
      expect(
        (
          await payroll
            .post(list)
            .send({
              kind: 'ADDITION',
              nameEn: 'Bad default',
              nameAr: 'افتراضي خاطئ',
              defaultAmount,
            })
            .expect(400)
        ).body.error,
      ).toBe('INVALID_INPUT');
    for (const body of [
      { nameEn: 'No kind', nameAr: 'بلا نوع' },
      { kind: 'OTHER', nameEn: 'Odd kind', nameAr: 'نوع غريب' },
      { kind: 'ADDITION', nameEn: '   ', nameAr: 'اسم' },
      { kind: 'ADDITION', nameEn: 'L'.repeat(101), nameAr: 'اسم' },
      { kind: 'ADDITION', nameEn: 'Shown', nameAr: 'ظاهر', isActive: false },
    ])
      await payroll.post(list).send(body).expect(400);
    const zero = await add({
      kind: 'ADDITION',
      nameEn: 'Zero default',
      nameAr: 'صفر',
      defaultAmount: 0,
    });
    expect(zero.defaultAmount).toBe(0);
    const max = await add({
      kind: 'DEDUCTION',
      nameEn: 'Largest default',
      nameAr: 'أكبر افتراضي',
      defaultAmount: Number.MAX_SAFE_INTEGER,
    });
    expect(max.defaultAmount).toBe(Number.MAX_SAFE_INTEGER);
    const cleared = await payroll
      .patch(list + '/' + max.id)
      .send({ defaultAmount: null })
      .expect(200);
    expect(cleared.body.data.defaultAmount).toBeNull();
    // Leaving it out of a PATCH keeps it.
    const kept = await payroll
      .patch(list + '/' + zero.id)
      .send({ nameAr: 'صفر جنيه' })
      .expect(200);
    expect(kept.body.data.defaultAmount).toBe(0);
    for (const defaultAmount of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1])
      await payroll
        .patch(list + '/' + zero.id)
        .send({ defaultAmount })
        .expect(400);
  });

  test('T5 the preview refuses a hidden, unknown or wrong-kind type and accepts one type on several lines', async () => {
    const tip = await add({ kind: 'ADDITION', nameEn: 'Tip', nameAr: 'إكرامية' });
    const ok = await run([line(100, tip.id), line(200, tip.id)]).expect(200);
    expect(ok.body.data.totalAdditions).toBe(300);
    await payroll
      .patch(list + '/' + tip.id)
      .send({ isActive: false })
      .expect(200);
    const refused = async (res: request.Test, code: string) => {
      const { body } = await res.expect(400);
      expect(body.error).toBe(code);
      expect(body.data).toBeUndefined();
    };
    await refused(run([line(100, tip.id)]), 'PAY_ITEM_TYPE_HIDDEN');
    await refused(run([], [line(100, randomUUID())]), 'PAY_ITEM_TYPE_NOT_FOUND');
    await refused(run([line(100, payTypes.lateness)]), 'PAY_ITEM_TYPE_WRONG_KIND');
    await refused(run([], [line(100, payTypes.transport)]), 'PAY_ITEM_TYPE_WRONG_KIND');
    // Shown again, it can be chosen again.
    await payroll
      .patch(list + '/' + tip.id)
      .send({ isActive: true })
      .expect(200);
    await run([line(100, tip.id)]).expect(200);
  });

  test('T6 §3 worked example through types: 8,000.00 + 300.00 + 200.00 − 125.50 = 8,374.50, echoed with names', async () => {
    const counts = () =>
      Promise.all([db.payItemType.count(), db.audit.count(), db.employee.count()]);
    const before = await counts();
    const { body } = await payroll.post(preview).send(pay()).expect(200);
    expect(body.data).toMatchObject({
      base: 800000,
      totalAdditions: 50000,
      totalDeductions: 12550,
      net: 837450,
    });
    expect(body.data.additions).toEqual([
      {
        typeId: payTypes.transport,
        nameEn: 'Fixture transport',
        nameAr: 'انتقال تجريبي',
        amount: 30000,
      },
      {
        typeId: payTypes.overtime,
        nameEn: 'Fixture overtime',
        nameAr: 'إضافي تجريبي',
        amount: 20000,
      },
    ]);
    expect(body.data.deductions).toEqual([
      {
        typeId: payTypes.lateness,
        nameEn: 'Fixture lateness',
        nameAr: 'تأخير تجريبي',
        amount: 12550,
      },
    ]);
    // The preview keeps nothing (§3).
    expect(await counts()).toEqual(before);
  });

  test('T7 a type is never deleted, and an unknown one is 404', async () => {
    const type = await add({ kind: 'DEDUCTION', nameEn: 'Damage', nameAr: 'تلفيات' });
    await payroll.delete(list + '/' + type.id).expect(404);
    await api.delete(list + '/' + type.id).expect(404);
    expect(await db.payItemType.count({ where: { id: type.id } })).toBe(1);
    await payroll
      .patch(list + '/' + randomUUID())
      .send({ nameEn: 'Ghost' })
      .expect(404);
    await payroll
      .patch(list + '/not-a-uuid')
      .send({ nameEn: 'Ghost' })
      .expect(400);
  });

  test('T8 only payroll access manages types; HR-only and anonymous are refused', async () => {
    const type = await add({ kind: 'ADDITION', nameEn: 'Attendance bonus', nameAr: 'حافز انتظام' });
    const anon = request(app.getHttpServer());
    for (const res of [
      await anon.get(list).expect(401),
      await anon.post(list).send({ kind: 'ADDITION', nameEn: 'X', nameAr: 'س' }).expect(401),
      await anon
        .patch(list + '/' + type.id)
        .send({ isActive: false })
        .expect(401),
    ])
      expect(res.body.error).toBe('SESSION_REQUIRED');
    for (const res of [
      await hr.get(list).expect(403),
      await hr.get(list + '?kind=ADDITION&page=1').expect(403),
      await hr
        .post(list)
        .send({ kind: 'ADDITION', nameEn: 'HR type', nameAr: 'نوع الموارد' })
        .expect(403),
      await hr
        .patch(list + '/' + type.id)
        .send({ isActive: false })
        .expect(403),
    ]) {
      expect(res.body.error).toBe('FORBIDDEN');
      expect(JSON.stringify(res.body)).not.toContain('Attendance bonus');
    }
    expect(await db.payItemType.count({ where: { nameEn: 'HR type' } })).toBe(0);
    expect((await db.payItemType.findUnique({ where: { id: type.id } }))?.isActive).toBe(true);
    // Both grants together work, as payroll does. (The shared demo agent signed out in an
    // earlier session test, so sign the demo operator in afresh.)
    const demo = request.agent(app.getHttpServer());
    await demo
      .post(route + '/auth/login')
      .send({ email: 'demo@cottonil.example', password })
      .expect(200);
    await demo.get(list).expect(200);
  });
});

describe('departments list: ordering and the migration', () => {
  test('D8 departments at the same position are ordered by English name', async () => {
    const tag = randomUUID().slice(0, 6);
    const names = [`Zeta ${tag}`, `Alpha ${tag}`, `Mid ${tag}`];
    for (const nameEn of names)
      await hr
        .post(route + '/hr/departments')
        .send({ nameEn, nameAr: `${nameEn} ع`, sortOrder: 9000 })
        .expect(201);
    const whole = (await hr.get(route + '/hr/departments?includeHidden=true').expect(200)).body
      .data as { nameEn: string; sortOrder: number }[];
    const mine = whole.filter((d) => d.nameEn.endsWith(tag)).map((d) => d.nameEn);
    expect(mine).toEqual([`Alpha ${tag}`, `Mid ${tag}`, `Zeta ${tag}`]);
  });

  test('D9 the migration turns typed departments into one department per fold, trimmed, first spelling wins, every employee linked', async () => {
    // A fresh schema at the migration before departments, with typed departments, then the
    // departments migration on top (§4: typed departments became list entries).
    const schema = 'mig_' + randomUUID().replaceAll('-', '');
    const url = new URL(process.env.DATABASE_URL!);
    url.searchParams.set('schema', schema);
    const source = join(__dirname, '../prisma');
    const dir = mkdtempSync(join(tmpdir(), 'dept-migration-'));
    mkdirSync(join(dir, 'migrations'));
    copyFileSync(join(source, 'schema.prisma'), join(dir, 'schema.prisma'));
    copyFileSync(
      join(source, 'migrations/migration_lock.toml'),
      join(dir, 'migrations/migration_lock.toml'),
    );
    const steps = readdirSync(join(source, 'migrations'))
      .filter((n) => /^\d{12}_/.test(n))
      .sort();
    const target = steps.indexOf('202612190001_departments');
    expect(target).toBeGreaterThan(0);
    const deploy = (names: string[]) => {
      for (const name of names)
        cpSync(join(source, 'migrations', name), join(dir, 'migrations', name), {
          recursive: true,
        });
      execFileSync('prisma', ['migrate', 'deploy', '--schema', join(dir, 'schema.prisma')], {
        env: { ...process.env, DATABASE_URL: url.href },
        stdio: 'pipe',
      });
    };
    const old = new PrismaClient({ datasources: { db: { url: url.href } } });
    try {
      deploy(steps.slice(0, target));
      const user = randomUUID();
      await old.$executeRawUnsafe(
        `INSERT INTO "User" ("id", "email", "passwordHash", "displayName", "permissions") VALUES ($1::uuid, $2, 'x', 'Migration', ARRAY['hr'])`,
        user,
        `migration-${user}@example.test`,
      );
      const sewing = ['Sewing', '  sewing ', 'SEWING'];
      const quality = ['الجودة', 'الجوده'];
      const typed = [...sewing, ...quality, 'Cutting'];
      for (const [i, department] of typed.entries())
        await old.$executeRawUnsafe(
          `INSERT INTO "Employee" ("id", "fullName", "nationalId", "birthDate", "department", "jobTitle", "startDate", "createdBy", "requestKey", "fingerprint")
           VALUES ($1::uuid, $2, $3, DATE '1990-01-01', $4, 'Operator', DATE '2026-01-01', $5::uuid, $6::uuid, 'f')`,
          randomUUID(),
          `Migration ${i}`,
          String(29001010100000 + i),
          department,
          user,
          randomUUID(),
        );
      // "First spelling in text order" is the database's own order, so ask it rather than assume a collation.
      const first = async (spellings: string[]) =>
        (
          await old.$queryRawUnsafe<{ v: string }[]>(
            `SELECT min(btrim(v)) AS v FROM unnest($1::text[]) AS v`,
            spellings,
          )
        )[0].v;
      const [sewingName, qualityName] = [await first(sewing), await first(quality)];
      expect(sewing.map((v) => v.trim())).toContain(sewingName);
      deploy([steps[target]]);
      const made = await old.$queryRawUnsafe<{ nameEn: string; nameAr: string }[]>(
        `SELECT "nameEn", "nameAr" FROM "Department" ORDER BY "nameEn"`,
      );
      // One department per fold, trimmed, the first spelling, with that text as both names.
      expect(made).toHaveLength(3);
      expect(made).toEqual(
        expect.arrayContaining(
          ['Cutting', sewingName, qualityName].map((name) => ({ nameEn: name, nameAr: name })),
        ),
      );
      const unlinked = await old.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM "Employee" e LEFT JOIN "Department" d ON d."id" = e."departmentId" WHERE d."id" IS NULL`,
      );
      expect(unlinked[0].n).toBe(0);
      const counts = await old.$queryRawUnsafe<{ nameEn: string; n: number }[]>(
        `SELECT d."nameEn", count(*)::int AS n FROM "Employee" e JOIN "Department" d ON d."id" = e."departmentId" GROUP BY d."nameEn"`,
      );
      expect(Object.fromEntries(counts.map((c) => [c.nameEn, c.n]))).toEqual({
        Cutting: 1,
        [sewingName]: 3,
        [qualityName]: 2,
      });
    } finally {
      await old.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await old.$disconnect();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
