import { expect, type APIRequestContext } from '@playwright/test';
import { randomInt, randomUUID } from 'node:crypto';
import { departmentId } from './departments';

/**
 * A run's own word for synthetic names. Letters only: a tag with digits could match an employee
 * code, and six digits read as part of a national ID, which the directory keeps out of its address.
 */
export const letters = (length = 8) =>
  Array.from({ length }, () => String.fromCharCode(97 + randomInt(26))).join('');

/** A synthetic Egyptian national ID for `birthDate` (century, date, governorate 01, check digit). */
export function syntheticId(birthDate: string) {
  const [year, month, day] = birthDate.split('-');
  const first13 =
    (Number(year) < 2000 ? '2' : '3') +
    year.slice(2) +
    month +
    day +
    '01' +
    String(randomInt(0, 10_000)).padStart(4, '0');
  const weights = [2, 7, 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, w, i) => total + w * Number(first13[i]), 0);
  return first13 + String((11 - (sum % 11)) % 10);
}

export interface Created {
  id: string;
  code: string;
  fullName: string;
  nationalId: string;
  birthDate: string;
}

/** Registers a synthetic employee through the API, in the seeded sewing department unless told; the request must be signed in. */
export async function createEmployee(
  request: APIRequestContext,
  fullName: string,
  extra: {
    jobTitle?: string;
    department?: string;
    motherName?: string;
    idExpiryDate?: string;
  } = {},
): Promise<Created> {
  const birthDate = `19${randomInt(70, 99)}-${String(randomInt(1, 13)).padStart(2, '0')}-${String(
    randomInt(1, 29),
  ).padStart(2, '0')}`;
  const nationalId = syntheticId(birthDate);
  const response = await request.post('/api/v1/hr/employees', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: {
      fullName,
      departmentId: extra.department ?? (await departmentId(request, 'الخياطة')),
      jobTitle: extra.jobTitle ?? 'Machine Operator',
      startDate: '2025-01-01',
      birthDate,
      nationalId,
      motherName: extra.motherName ?? null,
      idExpiryDate: extra.idExpiryDate ?? null,
      confirmed: true,
      scanIds: [],
    },
  });
  expect(response.status()).toBe(201);
  const { id, code } = (await response.json()).data as { id: string; code: string };
  return { id, code, fullName, nationalId, birthDate };
}
