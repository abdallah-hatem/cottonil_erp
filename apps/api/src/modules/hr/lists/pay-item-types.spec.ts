import { HttpException } from '@nestjs/common';
import type { PayItemType } from '@cottonil/shared';
import { preview } from '../payroll/domain/preview';
import {
  payItemTypeFromRow,
  payItemTypeToData,
  refuseKindChange,
  typedLines,
} from './pay-item-types.pure';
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
const types = new Map<string, PayItemType>(
  [
    type('transport', 'ADDITION', { defaultAmount: 30000 }),
    type('overtime', 'ADDITION'),
    type('lateness', 'DEDUCTION', { defaultAmount: 12550 }),
    type('old', 'DEDUCTION', { isActive: false }),
  ].map((t) => [t.id, t]),
);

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

  test('preview lines need a known, shown type of their own kind', () => {
    expect(refused(() => typedLines('ADDITION', [{ typeId: 'nope', amount: 1 }], types))).toEqual([
      400,
      'PAY_ITEM_TYPE_NOT_FOUND',
    ]);
    expect(refused(() => typedLines('DEDUCTION', [{ typeId: 'old', amount: 1 }], types))).toEqual([
      400,
      'PAY_ITEM_TYPE_HIDDEN',
    ]);
    expect(
      refused(() => typedLines('ADDITION', [{ typeId: 'lateness', amount: 1 }], types)),
    ).toEqual([400, 'PAY_ITEM_TYPE_WRONG_KIND']);
    expect(
      refused(() => typedLines('DEDUCTION', [{ typeId: 'transport', amount: 1 }], types)),
    ).toEqual([400, 'PAY_ITEM_TYPE_WRONG_KIND']);
  });

  test('§3 worked example from types: 8,000.00 + 300.00 + 200.00 − 125.50 = 8,374.50', () => {
    // One type on two lines is allowed; the answer echoes each line with its type's names.
    const additions = typedLines(
      'ADDITION',
      [
        { typeId: 'transport', amount: 30000 },
        { typeId: 'overtime', amount: 20000 },
      ],
      types,
    );
    const deductions = typedLines('DEDUCTION', [{ typeId: 'lateness', amount: 12550 }], types);
    expect(additions[0]).toEqual({
      typeId: 'transport',
      nameEn: 'transport',
      nameAr: 'بtransport',
      amount: 30000,
    });
    const result = preview({
      employeeId: 'e',
      month: '2026-12',
      base: 800000,
      additions,
      deductions,
    });
    expect(result).toMatchObject({ totalAdditions: 50000, totalDeductions: 12550, net: 837450 });
    const twice = typedLines(
      'ADDITION',
      [
        { typeId: 'overtime', amount: 100 },
        { typeId: 'overtime', amount: 200 },
      ],
      types,
    );
    expect(twice.map((line) => line.typeId)).toEqual(['overtime', 'overtime']);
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

  test('preview lines read each type once and check both lists', async () => {
    const { repo, service } = make([...types.values()]);
    const lines = await service.lines('t1', {
      additions: [
        { typeId: 'transport', amount: 1 },
        { typeId: 'transport', amount: 2 },
      ],
      deductions: [{ typeId: 'lateness', amount: 3 }],
    });
    expect(repo.byIds.mock.calls).toEqual([['t1', ['transport', 'transport', 'lateness']]]);
    expect(lines.additions.map((l) => l.amount)).toEqual([1, 2]);
    await expect(
      service.lines('t1', { additions: [], deductions: [{ typeId: 'overtime', amount: 1 }] }),
    ).rejects.toThrow('PAY_ITEM_TYPE_WRONG_KIND');
  });
});
