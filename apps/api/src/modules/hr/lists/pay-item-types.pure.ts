import { HttpException } from '@nestjs/common';
import type { Adjustment, PayItemKind, PayItemType, PreviewLine } from '@cottonil/shared';
import { assertSelectable } from './list-names.pure';

/** Error-code prefix of the pay item types list: `PAY_ITEM_TYPE_NAME_EN_TAKEN`, `…_HIDDEN`. */
export const PAY_ITEM_TYPE = 'PAY_ITEM_TYPE';

/** A row as Prisma reads it: the default amount is a BigInt (piastres up to 2^53 − 1). */
export function payItemTypeFromRow(row: Record<string, unknown>): PayItemType {
  const amount = row.defaultAmount as bigint | number | null | undefined;
  return {
    ...(row as unknown as PayItemType),
    defaultAmount: amount == null ? null : Number(amount),
  };
}

/** Fields as the database stores them: a default amount in piastres becomes a BigInt. */
export function payItemTypeToData(data: Record<string, unknown>): Record<string, unknown> {
  const amount = data.defaultAmount;
  return typeof amount === 'number' ? { ...data, defaultAmount: BigInt(amount) } : data;
}

/** 400 when a `PATCH` tries to change a type's kind (§4: fixed when the type is created). */
export function refuseKindChange(input: { kind?: unknown }): void {
  if (input.kind !== undefined) throw new HttpException(`${PAY_ITEM_TYPE}_KIND_FIXED`, 400);
}

/**
 * The preview's lines of one kind, each checked against its type (§4) and echoed with the type's
 * names: the type must exist (400 `PAY_ITEM_TYPE_NOT_FOUND`), be shown (`PAY_ITEM_TYPE_HIDDEN`)
 * and be of the line's kind (`PAY_ITEM_TYPE_WRONG_KIND`). A type may be on several lines.
 */
export function typedLines(
  kind: PayItemKind,
  lines: readonly Adjustment[],
  types: ReadonlyMap<string, PayItemType>,
): PreviewLine[] {
  return lines.map(({ typeId, amount }) => {
    const type = types.get(typeId) ?? null;
    assertSelectable(PAY_ITEM_TYPE, type);
    if (type!.kind !== kind) throw new HttpException(`${PAY_ITEM_TYPE}_WRONG_KIND`, 400);
    return { typeId, nameEn: type!.nameEn, nameAr: type!.nameAr, amount };
  });
}
