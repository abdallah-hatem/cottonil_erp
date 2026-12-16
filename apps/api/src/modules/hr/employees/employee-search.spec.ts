import { ageOn, searchWhere, startState } from './employee-search';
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
