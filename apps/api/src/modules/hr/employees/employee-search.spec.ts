import { ageOn, cairoDay, searchWhere, startState } from './employee-search';
const today = new Date('2026-02-28');
test('leap-day birthdays advance on March 1 in ordinary years', () => {
  const birth = new Date('2000-02-29');
  expect(ageOn(birth, today)).toBe(25);
  expect(ageOn(birth, new Date('2026-03-01'))).toBe(26);
  expect(startState(today, today)).toBe('started');
  expect(startState(new Date('2026-03-01'), today)).toBe('upcoming');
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
