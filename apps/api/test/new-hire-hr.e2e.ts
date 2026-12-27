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
  expect(await db.employee.findUnique({ where: { nationalId } })).toBeNull();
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
      email,
      passwordHash: await hash(password, 4),
      displayName: 'Hire rules',
      permissions: ['hr'],
    },
  });
  userId = user.id;
  const name = 'Rules ' + randomUUID();
  departmentId = (
    await db.department.create({ data: { nameEn: name, nameAr: name, sortOrder: 1 } })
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

test('mother, address, religion and ID expiry are saved and shown on the profile; each is optional', async () => {
  const { body } = await post({
    motherName: '  فاطمة محمود علي ',
    address: '12 شارع النصر - المعادي',
    religion: 'muslim',
    idExpiryDate: '2030-05-14',
  }).expect(201);
  expect(body.data).toMatchObject({
    motherName: 'فاطمة محمود علي',
    address: '12 شارع النصر - المعادي',
    religion: 'muslim',
    idExpiryDate: '2030-05-14',
  });
  const profile = (await hr.get(`${people}/${body.data.id}`).expect(200)).body.data;
  expect(profile).toMatchObject({ religion: 'muslim', idExpiryDate: '2030-05-14' });
  // Left out, null or empty: saved as not recorded.
  for (const changes of [
    {},
    { motherName: null, religion: null },
    { address: '', idExpiryDate: '' },
  ]) {
    const saved = (await post(changes).expect(201)).body.data;
    expect([saved.motherName, saved.address, saved.religion, saved.idExpiryDate]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  }
});

test('a religion outside the list, a bad expiry date or an overlong address: 400', async () => {
  for (const changes of [
    { religion: 'pagan' },
    { idExpiryDate: '2030-02-30' },
    { address: 'x'.repeat(301) },
    { motherName: 'x'.repeat(151) },
  ])
    expect((await post(changes).expect(400)).body.error).toBe('INVALID_INPUT');
});
