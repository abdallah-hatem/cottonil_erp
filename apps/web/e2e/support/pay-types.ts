import { expect, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** A pay addition or deduction type as the API answers it (§4). */
export interface PayType {
  id: string;
  nameEn: string;
  nameAr: string;
  defaultAmount: number | null;
}

/**
 * Adds a pay item type through the API (payroll access) with a unique synthetic name, so tests
 * never collide with the seed, each other or a rerun.
 */
export async function payType(
  request: APIRequestContext,
  kind: 'ADDITION' | 'DEDUCTION',
  nameEn: string,
  nameAr: string,
  defaultAmount: number | null = null,
): Promise<PayType> {
  const tag = randomUUID().slice(0, 6);
  const created = await request.post('/api/v1/hr/payroll/item-types', {
    data: { kind, nameEn: `${nameEn} ${tag}`, nameAr: `${nameAr} ${tag}`, defaultAmount },
  });
  expect(created.status()).toBe(201);
  return (await created.json()).data as PayType;
}
