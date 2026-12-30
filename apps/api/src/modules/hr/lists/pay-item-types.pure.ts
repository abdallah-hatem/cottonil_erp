import { HttpException } from '@nestjs/common';
import type { PayItemType } from '@cottonil/shared';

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
