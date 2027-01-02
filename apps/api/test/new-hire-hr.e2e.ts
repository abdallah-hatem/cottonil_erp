import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  cairoDay,
  checkDigit,
  isoDay,
  latestStart,
  otherBirthDateInId,
  yearsBefore,
} from '@cottonil/shared';
import { hash } from 'bcryptjs';
import { randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { DatabaseService } from '../src/database/database.service';
import { TENANT } from './tenant';

// §2 rules for a confirmed hire. The database is shared with hr.e2e.ts: every row here is this
// file's own, with random names, and is removed at the end.
const people = '/api/v1/hr/employees';
let app: INestApplication, db: DatabaseService;
let hr: ReturnType<typeof request.agent>;
let userId: string, departmentId: string;

const today = cairoDay();
const daysFrom = (day: Date, days: number) => new Date(day.getTime() + days * 86_400_000);
const digits = (length: number) => Array.from({ length }, () => randomInt(10)).join('');

/** Posts a hire that is right in every way but `changes`. */
const post = (changes: object = {}) =>
  hr
    .post(people)
    .set('Idempotency-Key', randomUUID())
    .send({
      confirmed: true,
      fullName: 'Rule ' + randomUUID(),
      birthDate: '1998-06-17',
      departmentId,
      jobTitle: 'Inspector',
      startDate: isoDay(today),
      nationalId: '9' + digits(13),
      scanIds: [],
      ...changes,
    });

/** Expects a refusal naming `code`, and nothing saved. */
async function refused(code: string, changes: object) {
  const nationalId = '9' + digits(13);
  const { body } = await post({ ...changes, nationalId }).expect(400);
  expect(body.error).toBe(code);
  expect(
    await db.employee.findUnique({
      where: { tenantId_nationalId: { tenantId: TENANT, nationalId } },
    }),
  ).toBeNull();
}

beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = setup(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  db = app.get(DatabaseService);
  const email = `hire-${randomUUID()}@cottonil.example`;
  const password = randomUUID();
  const user = await db.user.create({
    data: {
      tenantId: TENANT,
      email,
      passwordHash: await hash(password, 4),
      displayName: 'Hire rules',
      permissions: ['hr'],
    },
  });
  userId = user.id;
  const name = 'Rules ' + randomUUID();
  departmentId = (
    await db.department.create({
      data: { tenantId: TENANT, name: name, sortOrder: 1 },
    })
  ).id;
  hr = request.agent(app.getHttpServer());
  await hr.post('/api/v1/auth/login').send({ email, password }).expect(200);
});

afterAll(async () => {
  if (userId) {
    await db.audit.deleteMany({ where: { userId } });
    await db.scan.deleteMany({ where: { userId } });
    await db.employee.deleteMany({ where: { createdBy: userId } });
    await db.session.deleteMany({ where: { userId } });
    await db.user.delete({ where: { id: userId } });
  }
  if (departmentId) await db.department.delete({ where: { id: departmentId } });
  await app?.close();
});

test('born tomorrow refused as in the future, born today refused by age', async () => {
  await refused('BIRTH_IN_FUTURE', { birthDate: isoDay(daysFrom(today, 1)) });
  await refused('UNDER_MIN_AGE', { birthDate: isoDay(today) });
  // A start date before the birth is under age too, not an unknown error.
  await refused('UNDER_MIN_AGE', { birthDate: '1998-06-17', startDate: '1998-06-16' });
});

test('15th birthday on the start date accepted, a day short refused', async () => {
  const birthday = yearsBefore(today, 15);
  await post({ birthDate: isoDay(birthday) }).expect(201);
  await refused('UNDER_MIN_AGE', { birthDate: isoDay(daysFrom(birthday, 1)) });
});

test('start in one year accepted, a day more refused', async () => {
  const latest = latestStart(today);
  await post({ startDate: isoDay(latest) }).expect(201);
  await refused('START_TOO_FAR', { startDate: isoDay(daysFrom(latest, 1)) });
});

test('a start date that is already past is accepted', async () => {
  await post({ startDate: '2019-02-28' }).expect(201);
});

test('two wrong dates: the birth date is reported first', async () => {
  await refused('BIRTH_IN_FUTURE', {
    birthDate: isoDay(daysFrom(today, 1)),
    startDate: isoDay(daysFrom(latestStart(today), 1)),
  });
});

test('dates that are not ISO days stay invalid input', async () => {
  for (const birthDate of ['1998-02-30', '17/06/1998', '0000-01-01', ''])
    expect((await post({ birthDate }).expect(400)).body.error).toBe('INVALID_INPUT');
});

test('mother’s name and ID expiry are saved and shown; left out or empty means not recorded', async () => {
  const shown = async (id: string) => (await hr.get(`${people}/${id}`).expect(200)).body.data;
  const given = { motherName: 'هالة منير صادق', idExpiryDate: '2031-08-24' };
  const { body } = await post({ ...given, motherName: '  هالة منير صادق ' }).expect(201);
  expect(body.data).toMatchObject(given);
  expect(await shown(body.data.id)).toMatchObject(given);
  for (const changes of [{}, { motherName: ' ', idExpiryDate: '' }, { motherName: null }]) {
    const { body: none } = await post(changes).expect(201);
    expect(await shown(none.data.id)).toMatchObject({ motherName: null, idExpiryDate: null });
  }
  for (const changes of [
    { idExpiryDate: '2031-02-30' },
    { idExpiryDate: '24/08/2031' },
    { idExpiryDate: '0000-01-01' },
    { motherName: 'ه'.repeat(151) },
    { motherName: 5 },
  ])
    expect((await post(changes).expect(400)).body.error).toBe('INVALID_INPUT');
});

test('ID and birth date differ: the hire is still saved', async () => {
  const first13 = '287030901' + digits(4);
  const nationalId = first13 + checkDigit(first13);
  expect(otherBirthDateInId(nationalId, '1998-06-17')).toBe('1987-03-09');
  const { body } = await post({ nationalId, birthDate: '1998-06-17' }).expect(201);
  expect(body.data.code).toMatch(/^EMP-\d+$/);
});

test('duplicate ID refused without saying whose it is', async () => {
  const nationalId = '9' + digits(13);
  const fullName = 'Private ' + randomUUID();
  await post({ nationalId, fullName }).expect(201);
  const { body } = await post({ nationalId }).expect(409);
  expect(body.error).toBe('DUPLICATE_ID');
  expect(JSON.stringify(body)).not.toContain(fullName);
  expect(JSON.stringify(body)).not.toContain(nationalId);
});

test('a last working day archives them at once; their ID is then refused naming Archived', async () => {
  const nationalId = '9' + digits(13);
  const { body: hired } = await post({ nationalId }).expect(201);
  const { id, code } = hired.data;
  const found = async (view?: unknown) =>
    hr
      .post(people + '/search')
      .send({ q: code, match: 'all', rules: [], view })
      .then(({ status, body }) => [status, body.data?.map((p: { id: string }) => p.id)]);
  const end = (endDate: string | null) =>
    hr.put(`${people}/${id}/end-date`).send({ endDate }).expect(200);
  expect(await found('current')).toEqual([200, [id]]);
  expect(await found('archived')).toEqual([200, []]);
  // Still to come, and archived all the same.
  await end(isoDay(daysFrom(today, 30)));
  expect(await found('current')).toEqual([200, []]);
  expect(await found('archived')).toEqual([200, [id]]);
  expect(await found()).toEqual([200, [id]]);
  expect((await found('yes'))[0]).toBe(400);
  expect((await post({ nationalId }).expect(409)).body.error).toBe('DUPLICATE_ID_ARCHIVED');
  await end(null);
  expect(await found('current')).toEqual([200, [id]]);
  expect((await post({ nationalId }).expect(409)).body.error).toBe('DUPLICATE_ID');
});
