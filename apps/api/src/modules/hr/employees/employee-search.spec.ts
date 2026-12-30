import {
  validRule,
  type Condition,
  type EmployeeRule,
  type EmployeeSearch,
} from '@cottonil/shared';
import { ageOn, cairoDay, searchWhere, startState } from './employee-search';
const today = new Date('2026-02-28');
test('leap-day birthdays advance on March 1 in ordinary years', () => {
  const birth = new Date('2000-02-29');
  expect(ageOn(birth, today)).toBe(25);
  expect(ageOn(birth, new Date('2026-03-01'))).toBe(26);
  expect(startState(today, today)).toBe('started');
  expect(startState(new Date('2026-03-01'), today)).toBe('upcoming');
  // The last working day itself is still worked; the day after it, they have left.
  const start = new Date('2020-01-01');
  expect(startState(start, today, today)).toBe('started');
  expect(startState(start, today, new Date(today.getTime() - 86_400_000))).toBe('left');
});
test('age range includes both bounds and excludes the prior birthday', () => {
  expect(
    searchWhere(
      {
        match: 'all',
        page: 1,
        limit: 12,
        rules: [{ field: 'age', condition: 'between', values: ['25', '30'] }],
      },
      today,
    ),
  ).toEqual({ AND: [{ birthDate: { lte: new Date('2001-02-28'), gt: new Date('1995-02-28') } }] });
});

test('age and start state change at Cairo midnight before the UTC day changes', () => {
  const before = cairoDay(new Date('2026-12-15T21:59:59.999Z'));
  const midnight = cairoDay(new Date('2026-12-15T22:00:00.000Z'));
  const birth = new Date('2000-12-16');
  const start = new Date('2026-12-16');
  expect(before).toEqual(new Date('2026-12-15'));
  expect(midnight).toEqual(start);
  expect(ageOn(birth, before)).toBe(25);
  expect(ageOn(birth, midnight)).toBe(26);
  expect(startState(start, before)).toBe('upcoming');
  expect(startState(start, midnight)).toBe('started');
});

test('§4 the department filter matches either name, folded, with wildcards kept literal', () => {
  const where = (condition: 'equals' | 'contains' | 'startsWith', value: string) =>
    searchWhere(
      {
        match: 'all',
        page: 1,
        limit: 12,
        rules: [{ field: 'department', condition, values: [value] }],
      },
      today,
    );
  expect(where('equals', '  SEWING ')).toEqual({
    AND: [{ department: { OR: [{ foldEn: 'sewing' }, { foldAr: 'sewing' }] } }],
  });
  expect(where('contains', 'الجودة')).toEqual({
    AND: [
      {
        department: {
          OR: [{ foldEn: { contains: 'الجوده' } }, { foldAr: { contains: 'الجوده' } }],
        },
      },
    ],
  });
  expect(where('startsWith', '50%_')).toEqual({
    AND: [
      {
        department: {
          OR: [{ foldEn: { startsWith: '50\\%\\_' } }, { foldAr: { startsWith: '50\\%\\_' } }],
        },
      },
    ],
  });
  expect(
    searchWhere(
      {
        match: 'any',
        page: 1,
        limit: 12,
        rules: [{ field: 'department', condition: 'notEquals', values: ['QA'] }],
      },
      today,
    ),
  ).toEqual({ OR: [{ NOT: { department: { OR: [{ foldEn: 'qa' }, { foldAr: 'qa' }] } } }] });
});

const search = (extra: Partial<EmployeeSearch>): EmployeeSearch => ({
  match: 'all',
  page: 1,
  limit: 12,
  rules: [],
  ...extra,
});

test('§1 the name and job title filters compare folded text, with wildcards kept literal', () => {
  const where = (field: 'fullName' | 'jobTitle', condition: Condition, ...values: string[]) =>
    searchWhere(search({ rules: [{ field, condition, values }] }), today);
  expect(where('fullName', 'contains', 'أحمد')).toEqual({
    AND: [{ foldName: { contains: 'احمد' } }],
  });
  expect(where('fullName', 'equals', '  Mona  ADEL ')).toEqual({
    AND: [{ foldName: 'mona adel' }],
  });
  expect(where('jobTitle', 'endsWith', 'فنيّ ٣')).toEqual({
    AND: [{ foldJobTitle: { endsWith: 'فني 3' } }],
  });
  expect(where('jobTitle', 'startsWith', '50%_')).toEqual({
    AND: [{ foldJobTitle: { startsWith: '50\\%\\_' } }],
  });
  expect(where('fullName', 'notEquals', 'منى')).toEqual({ AND: [{ NOT: { foldName: 'مني' } }] });
  expect(where('fullName', 'oneOf', 'منى', 'Sara')).toEqual({
    AND: [{ OR: [{ foldName: 'مني' }, { foldName: 'sara' }] }],
  });
});

test('§1 a chosen department is matched by its id', () => {
  const id = '3f2b8c1a-0000-4000-8000-000000000001';
  const rule = { field: 'departmentId', condition: 'equals', values: [id] } as const;
  expect(searchWhere(search({ rules: [{ ...rule, values: [id] }] }), today)).toEqual({
    AND: [{ departmentId: id }],
  });
  expect(validRule({ ...rule, values: [id] })).toBe(true);
  expect(validRule({ ...rule, values: ['QA'] })).toBe(false);
  expect(validRule({ ...rule, condition: 'contains', values: [id] })).toBe(false);
});

test('§1 the search box and the filters must both match, also when any filter may', () => {
  const box = { searchCompact: { contains: 'mona' } };
  const rules: EmployeeRule[] = [
    { field: 'fullName', condition: 'equals', values: ['Mona'] },
    { field: 'jobTitle', condition: 'equals', values: ['Operator'] },
  ];
  const parts = [{ foldName: 'mona' }, { foldJobTitle: 'operator' }];
  expect(searchWhere(search({ q: 'Mona' }), today)).toEqual(box);
  expect(searchWhere(search({ q: 'Mona', rules }), today)).toEqual({ AND: [box, { AND: parts }] });
  expect(searchWhere(search({ q: 'Mona', match: 'any', rules }), today)).toEqual({
    AND: [box, { OR: parts }],
  });
  // Nothing left to search for: every employee, or the filters alone.
  expect(searchWhere(search({ q: ' ـ ' }), today)).toEqual({});
  expect(searchWhere(search({ q: ' ', rules }), today)).toEqual({ AND: parts });
});
