import { HttpException } from '@nestjs/common';
import { assertSelectable, changes, nameKey, nameSearch, nameTaken } from './list-names.pure';
import { wantsPage } from './list-item.dto';
import { DepartmentsService } from './departments.service';
import type { DepartmentsRepository } from './departments.repository';

const refused = (work: () => unknown) => {
  try {
    work();
  } catch (err) {
    return err instanceof HttpException ? [err.getStatus(), err.getResponse()] : err;
  }
  return null;
};

describe('§4 managed list names', () => {
  test('names fold like the search: case, marks, Arabic letter variants and spaces', () => {
    expect(nameKey('  Quality   CONTROL ')).toBe('quality control');
    expect(nameKey('الْجَوْدَة')).toBe('الجوده');
    expect(nameKey(undefined)).toBeUndefined();
  });

  test('a name that folds to nothing is refused with 400', () => {
    for (const name of ['\u200b', 'ًٌ'])
      expect(refused(() => nameKey(name))).toEqual([400, 'INVALID_INPUT']);
  });

  test('a taken name is a 409', () => {
    const taken = nameTaken('DEPARTMENT');
    expect([taken.getStatus(), taken.message]).toEqual([409, 'DEPARTMENT_NAME_TAKEN']);
  });

  test('a new record may point only at a shown item', () => {
    expect(refused(() => assertSelectable('DEPARTMENT', null))).toEqual([
      400,
      'DEPARTMENT_NOT_FOUND',
    ]);
    expect(refused(() => assertSelectable('DEPARTMENT', { isActive: false }))).toEqual([
      400,
      'DEPARTMENT_HIDDEN',
    ]);
    expect(refused(() => assertSelectable('DEPARTMENT', { isActive: true }))).toBeNull();
  });

  test('a save that changes nothing is recognised (and so not audited)', () => {
    const item = { name: 'Sewing', sortOrder: 1, isActive: true };
    expect(changes(item, {})).toBe(false);
    expect(changes(item, { name: 'Sewing', isActive: true })).toBe(false);
    expect(changes(item, { name: 'Sewing line' })).toBe(true);
    expect(changes(item, { isActive: false })).toBe(true);
    expect(changes(item, { sortOrder: 2 })).toBe(true);
  });
});

describe('§4 searching a list', () => {
  test('every word in the name, or the text without spaces in it', () => {
    expect(nameSearch(' Allowance  TRANSPORT ')).toEqual({
      OR: [
        { AND: [{ fold: { contains: 'allowance' } }, { fold: { contains: 'transport' } }] },
        { compact: { contains: 'allowancetransport' } },
      ],
    });
  });

  test('nothing left to search for is no search, and % is a plain character', () => {
    for (const query of [undefined, '', '  ', '\u200b']) expect(nameSearch(query)).toBeUndefined();
    expect(JSON.stringify(nameSearch('5%'))).toContain(JSON.stringify('5\\%'));
  });
});

describe('§4 reading a list: whole for choices, a page when asked', () => {
  const make = () => {
    const repo = {
      all: jest.fn().mockResolvedValue([]),
      page: jest.fn().mockResolvedValue({ data: [], total: 0 }),
    };
    return { repo, service: new DepartmentsService(repo as unknown as DepartmentsRepository) };
  };

  test('no page, limit or q: the whole ordered list, shown only unless asked', async () => {
    const { repo, service } = make();
    expect(wantsPage({})).toBe(false);
    expect(wantsPage({ includeHidden: true })).toBe(false);
    await service.read('t1', {});
    await service.read('t1', { includeHidden: true });
    expect(repo.all.mock.calls).toEqual([
      ['t1', false, {}],
      ['t1', true, {}],
    ]);
    expect(repo.page).not.toHaveBeenCalled();
  });

  test('page, limit or q: one page with defaults page 1, limit 20', async () => {
    const { repo, service } = make();
    await service.read('t1', { q: 'sew' });
    await service.read('t1', { page: 3, includeHidden: true });
    await service.read('t1', { limit: 5 });
    expect(repo.page.mock.calls).toEqual([
      [{ tenantId: 't1', includeHidden: false, page: 1, limit: 20, q: 'sew', where: {} }],
      [{ tenantId: 't1', includeHidden: true, page: 3, limit: 20, q: undefined, where: {} }],
      [{ tenantId: 't1', includeHidden: false, page: 1, limit: 5, q: undefined, where: {} }],
    ]);
  });
});
