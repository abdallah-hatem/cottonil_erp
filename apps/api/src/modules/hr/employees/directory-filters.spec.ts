import {
  blankRule,
  cleanRule,
  readFilters,
  typedQuery,
  validRule,
  writeFilters,
  type DirectoryFilters,
  type EmployeeRule,
  type KeptFilters,
} from '@cottonil/shared';

// §1: what the directory puts in the page's address, and what it keeps in the browser tab only.
// Synthetic IDs and dates.
const nationalId = '29801010112345';
const plain: DirectoryFilters = { q: '', match: 'all', rules: [] };
const rule = (
  field: EmployeeRule['field'],
  condition: EmployeeRule['condition'],
  ...values: string[]
): EmployeeRule => ({ field, condition, values });
const read = (address: string, kept: KeptFilters | null = null) =>
  readFilters(new URLSearchParams(address), kept);

test('a search survives the address: text, match and filters, with commas, dots and symbols', () => {
  const filters: DirectoryFilters = {
    q: 'أحمد علي',
    match: 'any',
    rules: [
      rule('fullName', 'contains', 'a.b, c & "d" 100%'),
      rule('departmentId', 'notEquals', '3f2b8c1a-0000-4000-8000-000000000001'),
      rule('startDate', 'between', '2025-01-01', '2026-12-31'),
      rule('jobTitle', 'oneOf', 'Cutter', 'خياط'),
      rule('age', 'less', '30'),
      rule('status', 'equals', 'upcoming'),
    ],
  };
  const { params, kept } = writeFilters(filters);
  expect(kept).toBeNull();
  expect(read(params.toString())).toEqual(filters);
});

test('national ID and birth date filters never go in the address; the tab gives them back in place', () => {
  const filters: DirectoryFilters = {
    q: 'Mona',
    match: 'all',
    rules: [
      rule('nationalId', 'startsWith', nationalId),
      rule('fullName', 'contains', 'Mona'),
      rule('birthDate', 'between', '1998-01-01', '1998-12-31'),
    ],
  };
  const { params, kept } = writeFilters(filters);
  const address = decodeURIComponent(params.toString());
  expect(address).toBe('q=Mona&f=fullName.contains.Mona');
  expect(read(params.toString(), kept)).toEqual(filters);
  // Without the tab's part (another tab, or after signing out) only the rest is left.
  expect(read(params.toString()).rules).toEqual([filters.rules[1]]);
});

test('an ID or a date typed into the search box or a text filter stays out of the address too', () => {
  for (const typed of [nationalId, '٢٩٨٠١٠١٠١١٢٣٤٥', '1998-06-17', '17/06/98']) {
    const filters: DirectoryFilters = {
      ...plain,
      q: typed,
      rules: [rule('fullName', 'equals', typed), rule('code', 'contains', typed)],
    };
    const { params, kept } = writeFilters(filters);
    expect(params.toString()).toBe('');
    expect(read('', kept).q).toBe(typed);
  }
  expect(writeFilters({ ...plain, q: 'EMP-10000' }).params.toString()).toBe('q=EMP-10000');
});

test('filters too long for an address stay in the tab', () => {
  const values = Array.from({ length: 50 }, (_, i) => 'س'.repeat(100) + String(i));
  const filters: DirectoryFilters = {
    ...plain,
    rules: [rule('age', 'less', '30'), rule('fullName', 'oneOf', ...values)],
  };
  const { params, kept } = writeFilters(filters);
  expect(params.toString()).toBe('f=age.less.30');
  expect(read(params.toString(), kept)).toEqual(filters);
});

test.each([
  'f=garbage',
  'f=fullName',
  'f=fullName.contains.',
  'f=passwordHash.equals.x',
  'f=constructor.equals.x',
  'f=fullName.greater.x',
  'f=age.oneOf.,,',
  'f=startDate.between.2026-01-01',
  'f=startDate.between.2026-02-01,2026-01-01',
  'f=departmentId.equals.QA',
  'f=department.equals.QA',
  'f=nationalId.equals.' + nationalId,
  'f=birthDate.equals.1998-06-17',
  'q=' + nationalId,
  'q=%00',
  'q=%D9%80',
  'q=' + 'x'.repeat(101),
  'match=none',
  'page=-1&size=x&unknown=1',
])('tampered address %s reads as the plain directory', (address) => {
  expect(read(address)).toEqual(plain);
});

test('a tampered address keeps its valid filters, twelve at most', () => {
  expect(read('f=garbage&q=mona&f=age.less.30')).toEqual({
    ...plain,
    q: 'mona',
    rules: [rule('age', 'less', '30')],
  });
  expect(read(Array(20).fill('f=age.less.30').join('&')).rules).toHaveLength(12);
});

test('a blank filter is ignored; a half-filled range and a list of commas are not', () => {
  expect(blankRule(rule('fullName', 'contains', '  '))).toBe(true);
  expect(blankRule(rule('fullName', 'contains', '\u200F'))).toBe(true);
  expect(blankRule(rule('startDate', 'between', '', ''))).toBe(true);
  for (const typed of [
    rule('startDate', 'between', '2025-01-01', ''),
    rule('nationalId', 'oneOf', ',،,'),
  ]) {
    expect(blankRule(typed)).toBe(false);
    expect(validRule(cleanRule(typed))).toBe(false);
  }
});

test('typed search text is trimmed, and empty when nothing is left or the API would refuse it', () => {
  expect(typedQuery('  منى  ')).toBe('منى');
  expect(typedQuery('x'.repeat(100))).toHaveLength(100);
  for (const none of [null, undefined, '', '  ', 'ـ', 'a\0b', 'x'.repeat(101)])
    expect(typedQuery(none)).toBe('');
});
