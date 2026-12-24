import { expect, type Page } from '@playwright/test';

/**
 * Chooses `option` in the last list labelled `label` (a filter's Column or Condition, or how filters
 * combine), and waits for the list to hand focus back before anything is typed.
 */
export async function choose(page: Page, label: string, option: string): Promise<void> {
  const list = page.getByRole('combobox', { name: label, exact: true }).last();
  await list.click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(list).toBeFocused();
}
