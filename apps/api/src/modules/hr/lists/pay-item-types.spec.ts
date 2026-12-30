import { HttpException } from '@nestjs/common';
import type { PayItemType } from '@cottonil/shared';
import { payItemTypeFromRow, payItemTypeToData, refuseKindChange } from './pay-item-types.pure';
import { PayItemTypesService } from './pay-item-types.service';
import type { PayItemTypesRepository } from './pay-item-types.repository';

const refused = (work: () => unknown) => {
  try {
    work();
  } catch (err) {
    return err instanceof HttpException ? [err.getStatus(), err.getResponse()] : err;
  }
  return null;
};

const type = (id: string, kind: PayItemType['kind'], extra: Partial<PayItemType> = {}) => ({
  id,
  kind,
  nameEn: id,
  nameAr: 'ب' + id,
  sortOrder: 1,
  isActive: true,
  defaultAmount: null,
  ...extra,
});
describe('§4 pay item types', () => {
  test('a default amount reads as a number of piastres and is stored as a BigInt', () => {
    expect(payItemTypeFromRow({ id: 'a', defaultAmount: 9007199254740991n }).defaultAmount).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(payItemTypeFromRow({ id: 'a', defaultAmount: null }).defaultAmount).toBeNull();
    expect(payItemTypeToData({ nameEn: 'X', defaultAmount: 12550 })).toEqual({
      nameEn: 'X',
      defaultAmount: 12550n,
    });
    // null clears the default; leaving it out leaves it as it is.
    expect(payItemTypeToData({ defaultAmount: null })).toEqual({ defaultAmount: null });
    expect(payItemTypeToData({ nameEn: 'X' })).toEqual({ nameEn: 'X' });
  });

  test('a PATCH carrying a kind is refused with its own code', () => {
    expect(refused(() => refuseKindChange({ kind: 'DEDUCTION' }))).toEqual([
      400,
      'PAY_ITEM_TYPE_KIND_FIXED',
    ]);
    expect(refused(() => refuseKindChange({}))).toBeNull();
  });
});

describe('§4 pay item types service', () => {
  const make = (rows: PayItemType[] = []) => {
    const repo = {
      all: jest.fn().mockResolvedValue([]),
      page: jest.fn().mockResolvedValue({ data: [], total: 0 }),
      update: jest.fn().mockResolvedValue({}),
      byIds: jest.fn().mockResolvedValue(rows),
    };
    return { repo, service: new PayItemTypesService(repo as unknown as PayItemTypesRepository) };
  };

  test('?kind= narrows the whole list and a page', async () => {
    const { repo, service } = make();
    await service.list('t1', { kind: 'DEDUCTION' });
    await service.list('t1', {});
    await service.list('t1', { kind: 'ADDITION', q: 'trans' });
    expect(repo.all.mock.calls).toEqual([
      ['t1', false, { kind: 'DEDUCTION' }],
      ['t1', false, {}],
    ]);
    expect(repo.page.mock.calls[0][0]).toMatchObject({
      tenantId: 't1',
      q: 'trans',
      where: { kind: 'ADDITION' },
    });
  });

  test('a kind change never reaches the repository', async () => {
    const { repo, service } = make();
    const actor = { tenantId: 't1', userId: 'u' };
    expect(() => service.change(actor, 'id', { kind: 'ADDITION' })).toThrow(
      'PAY_ITEM_TYPE_KIND_FIXED',
    );
    await service.change(actor, 'id', { defaultAmount: null });
    expect(repo.update.mock.calls).toEqual([[actor, 'id', { defaultAmount: null }]]);
  });

  test('a one-off line needs a known, shown type', async () => {
    const chosen = (rows: PayItemType[]) => make(rows).service.requireSelectable('t1', 'x');
    const shown = type('x', 'ADDITION');
    await expect(chosen([shown])).resolves.toEqual(shown);
    await expect(chosen([])).rejects.toThrow('PAY_ITEM_TYPE_NOT_FOUND');
    await expect(chosen([{ ...shown, isActive: false }])).rejects.toThrow('PAY_ITEM_TYPE_HIDDEN');
  });
});
