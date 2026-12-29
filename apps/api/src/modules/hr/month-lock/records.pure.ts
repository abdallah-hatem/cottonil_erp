import { HttpException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { IsoDate, Month } from '@cottonil/shared';

/** HR's records shared helpers: dates, months and Prisma decimals. */

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const iso = (date: Date): IsoDate => date.toISOString().slice(0, 10);
export const monthOf = (date: IsoDate): Month => date.slice(0, 7);

/** The first and last day of a month as UTC dates (for `@db.Date` ranges). */
export function monthRange(month: Month): { gte: Date; lte: Date } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { gte: new Date(Date.UTC(y, m - 1, 1)), lte: new Date(Date.UTC(y, m, 0)) };
}

/** Employees who work in a month: started by its last day, and not gone before its first. */
export function employedIn(month: Month): Prisma.EmployeeWhereInput {
  const { gte, lte } = monthRange(month);
  // Under AND, so a search's own OR beside it is kept.
  return {
    startDate: { lte },
    AND: [{ OR: [{ endDate: null }, { endDate: { gte } }] }],
  };
}

export const decimal = (value: Prisma.Decimal | number | null | undefined): number | null =>
  value === null || value === undefined ? null : Number(value.toString());

/** 400 `INVALID_INPUT` for a month that is not `YYYY-MM`. */
export function requireMonth(month: unknown): Month {
  if (typeof month !== 'string' || !MONTH_RE.test(month))
    throw new HttpException('INVALID_INPUT', 400);
  return month;
}

/** A record of a pending penalty or incentive may be decided once: 409 otherwise. */
export function refuseDecided(status: string): void {
  if (status !== 'PENDING') throw new HttpException('ALREADY_DECIDED', 409);
}
