import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomInt, randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setup } from '../src/app.setup';
import { DatabaseService } from '../src/database/database.service';
import { TENANT } from './tenant';

/*
 * §1 the directory's search box and filters, and the payroll lookup's order (§3). Shares its
 * database with hr.e2e.ts: every fixture carries this run's tag, every assertion looks only at them,
 * and all of them are removed at the end. Synthetic names and IDs only.
 */
const route = '/api/v1',
  people = route + '/hr/employees',
  lookup = route + '/hr/payroll/employees';
// Letters only: digits in a tag could match an employee code.
const tag = Array.from({ length: 10 }, () => String.fromCharCode(97 + randomInt(26))).join('');
const password = randomUUID();
let app: INestApplication, db: DatabaseService;
let demo: ReturnType<typeof request.agent>, payrollOnly: typeof demo;
const users: string[] = [];
const departments: string[] = [];

interface Card {
  id: string;
  code: string;
  fullName: string;
}
type Rule = [field: string, condition: string, ...values: string[]];

async function signIn(permissions: string[]) {
  const email = `${permissions.join('-')}-${tag}@cottonil.example`;
  const user = await db.user.create({
    data: {
      tenantId: TENANT,
      email,
      passwordHash: await hash(password, 4),
      displayName: tag,
      permissions,
    },
  });
  users.push(user.id);
  const agent = request.agent(app.getHttpServer());
  await agent
    .post(route + '/auth/login')
    .send({ email, password })
    .expect(200);
  return agent;
}
async function department(name: string, isActive = true) {
  const row = await db.department.create({
    data: {
      tenantId: TENANT,
      name: `${name} ${tag}`,
      sortOrder: 9999,
      isActive,
    },
    select: { id: true, name: true },
  });
  departments.push(row.id);
  return row;
}
let serial = 0;
const employee = (
  fullName: string,
  extra: { jobTitle?: string; code?: string; in?: string } = {},
) =>
  db.employee.create({
    data: {
      tenantId: TENANT,
      fullName: `${fullName} ${tag}`,
      nationalId: '7' + String(randomInt(1e9)).padStart(9, '0') + String(serial++).padStart(4, '0'),
      birthDate: new Date('1990-01-01'),
      departmentId: extra.in ?? departments[0],
      jobTitle: extra.jobTitle ?? 'Machinist',
      startDate: new Date('2026-01-01'),
      createdBy: users[0],
      requestKey: randomUUID(),
      fingerprint: 'fixture',
      ...(extra.code ? { code: extra.code } : {}),
    },
    select: { id: true, code: true, fullName: true },
  });
/** The directory's answer for a typed text and filters. */
const search = (q: string | undefined, rules: Rule[] = [], match = 'all') =>
  demo.post(people + '/search').send({
    ...(q === undefined ? {} : { q }),
    match,
    rules: rules.map(([field, condition, ...values]) => ({ field, condition, values })),
    limit: 100,
  });
const ids = async (...args: Parameters<typeof search>) =>
  (await search(...args).expect(200)).body.data.map((card: Card) => card.id).sort();
const only = (...cards: Card[]) => cards.map((card) => card.id).sort();
/** Narrows a filter to this run's fixtures: every name ends with the tag. */
const mine: Rule = ['fullName', 'endsWith', tag];

beforeAll(async () => {
  if (
    !/^test_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL!).searchParams.get('schema') ?? '')
  )
    throw Error('Use pnpm test:e2e');
  app = setup(await NestFactory.create(AppModule, { logger: false }));
  await app.init();
  db = app.get(DatabaseService);
  demo = await signIn(['hr', 'payroll']);
  payrollOnly = await signIn(['payroll']);
  await department('Weaving');
});
afterAll(async () => {
  if (db) {
    await db.employee.deleteMany({ where: { createdBy: { in: users } } });
    await db.department.deleteMany({ where: { id: { in: departments } } });
    await db.audit.deleteMany({ where: { userId: { in: users } } });
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await app?.close();
});

test('احمد finds أحمد in the box and in the Name filter', async () => {
  const ahmed = await employee('أحمد فؤاد');
  await employee('محمود فؤاد');
  expect(await ids('احمد ' + tag)).toEqual(only(ahmed));
  for (const [condition, value] of [
    ['contains', 'احمد'],
    ['startsWith', 'أَحْمَد'],
    ['equals', `احمد  فواد ${tag.toUpperCase()}`],
    ['oneOf', `احمد فواد ${tag}`],
  ])
    expect({
      condition,
      ids: await ids(undefined, [mine, ['fullName', condition, value]]),
    }).toEqual({ condition, ids: only(ahmed) });
  expect(await ids(undefined, [mine, ['fullName', 'notEquals', `احمد فواد ${tag}`]])).not.toContain(
    ahmed.id,
  );
});

test('the job title filter ignores letter variants, marks, case and digit script', async () => {
  const cutter = await employee('Job One', { jobTitle: 'فنيّ قصّ أول ٣' });
  const packer = await employee('Job Two', { jobTitle: 'Senior  PACKER 3' });
  for (const value of ['فني قص اول 3', 'فنى قص أول ۳'])
    expect(await ids(undefined, [mine, ['jobTitle', 'equals', value]])).toEqual(only(cutter));
  expect(await ids(undefined, [mine, ['jobTitle', 'equals', 'senior packer ٣']])).toEqual(
    only(packer),
  );
  // Wildcards stay literal.
  expect(await ids(undefined, [mine, ['jobTitle', 'contains', '%']])).toEqual([]);
});

test('code search: the box finds an employee by code, in either digit set', async () => {
  const person = await employee('Code Search');
  const arabic = person.code.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  for (const q of [person.code, person.code.toLowerCase(), arabic])
    expect(await ids(`${q} ${tag}`)).toEqual(only(person));
  expect(await ids(person.code)).toContain(person.id);
});

test('box AND filter together: an employee must match both, also when any filter may', async () => {
  const both = await employee('Twin Salma', { jobTitle: 'Presser' });
  const boxOnly = await employee('Twin Salma', { jobTitle: 'Folder' });
  const filterOnly = await employee('Twin Nadia', { jobTitle: 'Presser' });
  const presser: Rule = ['jobTitle', 'equals', 'presser'];
  expect(await ids('salma ' + tag)).toEqual(only(both, boxOnly));
  expect(await ids(undefined, [mine, presser])).toEqual(only(both, filterOnly));
  expect(await ids('salma ' + tag, [presser])).toEqual(only(both));
  expect(await ids('salma ' + tag, [presser, ['jobTitle', 'equals', 'nobody']], 'any')).toEqual(
    only(both),
  );
  // Words in any order, as the payroll lookup.
  expect(await ids(tag + ' salma twin', [presser])).toEqual(only(both));
});

test('a box with nothing to search for is ignored', async () => {
  const all = await ids(undefined, [mine]);
  for (const q of ['', '   ', 'ـ\u200F']) expect(await ids(q, [mine])).toEqual(all);
});

test('the box refuses text over 100 characters, null and anything that is not text', async () => {
  await search('x'.repeat(100)).expect(200);
  await search('x'.repeat(101)).expect(400);
  for (const q of [null, 5, ['a'], { contains: 'a' }])
    await demo
      .post(people + '/search')
      .send({ q, match: 'all', rules: [] })
      .expect(400);
});

test('the box needs HR access and its cards stay masked', async () => {
  const person = await employee('Masked Card');
  await payrollOnly
    .post(people + '/search')
    .send({ q: person.code, match: 'all', rules: [] })
    .expect(403);
  const { body } = await search('masked card ' + tag).expect(200);
  expect(Object.keys(body.data[0]).sort()).toEqual([
    'code',
    'department',
    'endDate',
    'expiring',
    'fingerprintId',
    'fullName',
    'id',
    'idSuffix',
    'jobTitle',
    'missing',
    'startDate',
    'status',
  ]);
});

test('hidden department filter finds its employees; text conditions on department still work', async () => {
  const hidden = await department('Dyeing', false);
  const inside = await employee('Dyer', { in: hidden.id });
  const outside = await employee('Weaver');
  expect(await ids(undefined, [['departmentId', 'equals', hidden.id]])).toEqual(only(inside));
  const others = await ids(undefined, [mine, ['departmentId', 'notEquals', hidden.id]]);
  expect(others).toContain(outside.id);
  expect(others).not.toContain(inside.id);
  for (const rule of [
    ['department', 'equals', hidden.name.toUpperCase()],
    ['department', 'startsWith', 'dyeing ' + tag],
  ] as Rule[])
    expect(await ids(undefined, [rule])).toEqual(only(inside));
  expect(await ids(undefined, [['departmentId', 'equals', randomUUID()]])).toEqual([]);
});

test('a malformed department or a name filter with nothing to compare is refused', async () => {
  for (const rule of [
    ['departmentId', 'equals', 'QA'],
    ['departmentId', 'contains', randomUUID()],
    ['fullName', 'contains', 'ـ'],
    ['jobTitle', 'equals', ' '],
  ] as Rule[])
    await search(undefined, [rule]).expect(400);
});

test('the folded name, job title and code number follow every change and are never returned', async () => {
  const { id } = await employee('Generated');
  const read = async () =>
    (
      await db.$queryRaw<{ name: string; job: string; number: bigint }[]>`
        SELECT fold_name AS name, fold_job_title AS job, code_number AS number
        FROM "Employee" WHERE id = ${id}::uuid`
    )[0];
  const row = await db.employee.update({
    where: { id },
    data: { fullName: `مُنى ${tag}`, jobTitle: 'Tailor ٢' },
  });
  for (const column of ['foldName', 'foldJobTitle', 'codeNumber'])
    expect(row).not.toHaveProperty(column);
  expect(await read()).toEqual({
    name: `مني ${tag}`,
    job: 'tailor 2',
    number: BigInt(row.code.slice(4)),
  });
});

test('EMP-10000 after EMP-9999 in the payroll lookup', async () => {
  const word = 'Ordered';
  const later = await employee(word, { code: 'EMP-10000' });
  const earlier = await employee(word, { code: 'EMP-9999' });
  const first = await employee(word);
  const { body } = await payrollOnly
    .get(`${lookup}?q=${encodeURIComponent(`${word} ${tag}`)}`)
    .expect(200);
  expect(body.data.map((option: Card) => option.code)).toEqual([
    first.code,
    earlier.code,
    later.code,
  ]);
});
