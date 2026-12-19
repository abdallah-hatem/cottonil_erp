import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** A pay addition or deduction type as the preview's picker shows it (§4). */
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

/** The types the payroll specs use, without defaults: the lines' amounts are typed. */
export async function payTypes(request: APIRequestContext) {
  const add = (en: string, ar: string) => payType(request, 'ADDITION', en, ar);
  const take = (en: string, ar: string) => payType(request, 'DEDUCTION', en, ar);
  return {
    overtime: await add('Overtime', 'عمل إضافي'),
    night: await add('Night shift', 'وردية ليلية'),
    bonus: await add('Bonus', 'مكافأة'),
    uniform: await take('Uniform', 'زي العمل'),
    advance: await take('Advance', 'سلفة'),
    rounding: await take('Rounding', 'تقريب'),
    fine: await take('Fine', 'غرامة'),
    meal: await take('Meal', 'وجبة'),
  };
}
export type PayTypes = Awaited<ReturnType<typeof payTypes>>;

/**
 * Chooses `name` in the type picker labelled `label` (e.g. "Addition 1 type"). Waits for each
 * server search to settle first: a row from the previous search can't be picked while the next
 * one loads.
 */
export async function chooseType(page: Page, label: string, name: string): Promise<void> {
  await page.getByRole('button', { name: new RegExp('^' + label + ':') }).click();
  const list = page.getByRole('listbox', { name: label });
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('combobox', { name: label }).fill(name);
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await list.getByRole('option', { name, exact: true }).click();
  const trigger = page.getByRole('button', { name: label + ': ' + name });
  await expect(trigger).toBeVisible();
  // The picker hands focus back to its button as it closes; let that land before anyone types
  // into the next field, or the first keystroke is lost (as with the month picker).
  await expect(trigger).toBeFocused();
}
