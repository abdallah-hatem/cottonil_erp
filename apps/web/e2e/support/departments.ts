import { expect, type APIRequestContext, type Page } from '@playwright/test';

/**
 * The id of the department named `nameEn` (§4), added through the API when the seed does not have
 * it. Hires point at a department rather than typing one. Synthetic names only.
 */
export async function departmentId(
  request: APIRequestContext,
  nameEn: string,
  nameAr: string = nameEn,
): Promise<string> {
  const list = await request.get('/api/v1/hr/departments?includeHidden=true');
  expect(list.status()).toBe(200);
  const found = ((await list.json()).data as { id: string; nameEn: string }[]).find(
    (d) => d.nameEn === nameEn,
  );
  if (found) return found.id;
  const created = await request.post('/api/v1/hr/departments', { data: { nameEn, nameAr } });
  expect(created.status()).toBe(201);
  return (await created.json()).data.id;
}

/**
 * Chooses `name` in the new-hire department picker. Waits for each server search to settle first:
 * a row from the previous search can't be picked while the next one loads.
 */
export async function chooseDepartment(page: Page, name: string, ar = false): Promise<void> {
  const label = ar ? 'القسم' : 'Department';
  await page.getByRole('button', { name: new RegExp('^' + label + ':') }).click();
  const list = page.getByRole('listbox', { name: label });
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('combobox', { name: label }).fill(name);
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await list.getByRole('option', { name, exact: true }).click();
  const trigger = page.getByRole('button', { name: label + ': ' + name });
  await expect(trigger).toBeVisible();
  // The picker hands focus back to its button as it closes: let that land before anyone types on.
  await expect(trigger).toBeFocused();
}
