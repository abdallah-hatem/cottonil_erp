import { matchesSearch, searchKey, searchTerms } from '@cottonil/shared';
import { SEARCH_FIXTURE } from '../../../../test/search-fixture';
import { textSearch } from './employee-search';

// The fold ported from the school ERP (§3 payroll lookup). The SQL twin is checked in hr.e2e.ts.
describe('searchKey', () => {
  test.each(SEARCH_FIXTURE.same.map(([a, b]) => [a, b]))('%j folds like %j', (a, b) => {
    expect(searchKey(a)).toBe(searchKey(b));
  });

  test('empty and blank text leave no search', () => {
    expect(searchTerms('')).toBeNull();
    expect(searchTerms('  ​ ')).toBeNull();
  });
});

describe('matchesSearch', () => {
  test.each(SEARCH_FIXTURE.matches.map(([name, q]) => [name, q]))(
    '%j is found by %j',
    (name, q) => {
      expect(matchesSearch(q, [name])).toBe(true);
    },
  );

  test.each(SEARCH_FIXTURE.misses.map(([name, q]) => [name, q]))(
    '%j is not found by %j',
    (name, q) => {
      expect(matchesSearch(q, [name])).toBe(false);
    },
  );
});

describe('textSearch', () => {
  test('no search for an empty, blank or missing query', () => {
    expect(textSearch(undefined)).toBeUndefined();
    expect(textSearch('')).toBeUndefined();
    expect(textSearch('  \t ')).toBeUndefined();
  });

  test('one word checks the compact column only', () => {
    expect(textSearch('  أحمد ')).toEqual({ searchCompact: { contains: 'احمد' } });
  });

  test('several words need every word in the text, or the whole without spaces in the compact column', () => {
    expect(textSearch('Abdel  RAHMAN')).toEqual({
      OR: [
        { AND: [{ searchText: { contains: 'abdel' } }, { searchText: { contains: 'rahman' } }] },
        { searchCompact: { contains: 'abdelrahman' } },
      ],
    });
  });

  test('Arabic-Indic digits are tried as typed and as Western digits', () => {
    expect(textSearch('emp-١٠٠١')).toEqual({
      OR: [
        { searchCompact: { contains: 'emp-١٠٠١' } },
        { searchCompact: { contains: 'emp-1001' } },
      ],
    });
  });

  test('text with no Arabic-Indic digits is searched once', () => {
    expect(textSearch('emp-1001')).toEqual({ searchCompact: { contains: 'emp-1001' } });
  });

  test('%, _ and backslash stay literal', () => {
    expect(textSearch('50%_\\')).toEqual({ searchCompact: { contains: '50\\%\\_\\\\' } });
  });
});
