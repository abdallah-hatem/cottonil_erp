import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { createEmployee } from './support/employees';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

/*
 * The fields many screens share: the money field, the month picker and the employee picker, each on
 * a screen that uses it. Nothing here saves a record; the employees hired are synthetic.
 */
async function signIn(page: Page, path: string) {
  watchApi(page);
  await page.goto(path);
  await page.getByLabel('Email').fill('hr@cottonil.example');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await expect(page.getByLabel('Email')).toHaveCount(0);
  await apiQuiet(page);
}

/** The default amount of a new addition or deduction type. */
async function moneyField(page: Page) {
  await signIn(page, '/en/payroll/item-types');
  await page.getByRole('button', { name: 'Add type' }).click();
  return page.getByRole('dialog').getByLabel('Default amount (optional)');
}

test('Money: typed Arabic-Indic digits group live, and Backspace after the second comma of 1,000,000 leaves 100,000', async ({
  page,
}) => {
  const amount = await moneyField(page);
  await amount.pressSequentially('١٠٠٠٠٠٠');
  await expect(amount).toHaveValue('1,000,000');
  await amount.press('End');
  for (let i = 0; i < 3; i++) await amount.press('ArrowLeft');
  await amount.press('Backspace');
  await expect(amount).toHaveValue('100,000');
  // Persian digits, `٬` grouping and `٫` as the decimal point read as Western; blur completes.
  await amount.fill('');
  await amount.pressSequentially('۸٬۰۰۰٫۵');
  await expect(amount).toHaveValue('8,000.5');
  await amount.blur();
  await expect(amount).toHaveValue('8,000.50');
});

test('Money: a comma typed as a decimal mark is refused and explained, never regrouped', async ({
  page,
}) => {
  const amount = await moneyField(page);
  const notice = page.getByRole('status').filter({ hasText: 'use a dot for decimals' });
  // The comma is refused as typed; the 5 that follows is just the next digit, grouped as usual.
  await amount.pressSequentially('125,5');
  await expect(amount).toHaveValue('1,255');
  await expect(notice).toBeVisible();
  await amount.blur();
  await expect(notice).toHaveCount(0);
  await expect(amount).toHaveValue('1,255.00');
  // Pasted whole, a decimal comma is refused and the field keeps what it had.
  for (const pasted of ['8.000,00', '1,50']) {
    await amount.fill(pasted);
    await expect(amount).toHaveValue('1,255.00');
  }
});

test('Money: dropped text holding a minus, letters or a comma out of place is refused, like a paste', async ({
  page,
}) => {
  const amount = await moneyField(page);
  const drop = (text: string) =>
    amount.evaluate((el, value) => {
      const data = new DataTransfer();
      data.setData('text/plain', value);
      const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    }, text);
  expect(await drop('1,250.00')).toBe(false);
  for (const text of ['-5', '12abc', '125,5', '1,50', '8.000,00', '١٢٥،٥'])
    expect(await drop(text), text).toBe(true);
  await expect(amount).toHaveValue('');
});

test('Month picker: steps cross a year end and stop at 1940-01 and 2100-12', async ({ page }) => {
  // Its 160 steps through the years take a while.
  test.setTimeout(90_000);
  await signIn(page, '/en/hr/attendance/month');
  const trigger = page.locator('.mpTrigger');
  const step = (name: 'Previous month' | 'Next month') => page.getByRole('button', { name });
  const choose = async (year: number, month: string) => {
    await trigger.click();
    const shown = page.locator('.mpPop .mpYear');
    for (let now = Number(await shown.textContent()); now !== year; now += now > year ? -1 : 1) {
      const name = now > year ? 'Previous year' : 'Next year';
      await page.locator('.mpPop').getByRole('button', { name, exact: true }).click();
      await expect(shown).not.toHaveText(String(now));
    }
    await page.locator(`.mpPop [data-month="${year}-${month}"]`).click();
    await expect(trigger).toHaveAttribute('data-value', `${year}-${month}`);
  };
  await choose(2026, '12');
  await step('Next month').click();
  await expect(trigger).toHaveAttribute('data-value', '2027-01');
  await step('Previous month').click();
  await expect(trigger).toHaveAttribute('data-value', '2026-12');

  await choose(1940, '01');
  await expect(step('Previous month')).toBeDisabled();
  await step('Next month').click();
  await expect(trigger).toHaveAttribute('data-value', '1940-02');

  await choose(2100, '12');
  await expect(step('Next month')).toBeDisabled();
  await step('Previous month').click();
  await expect(trigger).toHaveAttribute('data-value', '2100-11');
});

const LOOKUP = '/api/v1/hr/employees/options';
async function openPicker(page: Page) {
  await page.goto('/en/hr/penalties');
  await page.getByRole('button', { name: 'Record penalty' }).click();
  await page.locator('#pn-employee').click();
  return page.locator('.epPop');
}

test('Employee picker: searches the server as you type, Arabic letter variants, marks and joined words included', async ({
  page,
}) => {
  await signIn(page, '/en/hr/employees');
  const tag = randomUUID().slice(0, 6);
  const name = `فاطمة عبد الرحمن ${tag}`;
  await createEmployee(page.request, name);
  const panel = await openPicker(page);
  const option = panel.getByRole('option').filter({ hasText: name });
  for (const typed of [`فاطمه ${tag}`, `فَاطِمَة ${tag}`, `عبدالرحمن ${tag}`, `${tag} فاطمة`]) {
    await panel.getByRole('combobox').fill(typed);
    await expect(option).toBeVisible();
    await expect(option).toContainText('الخياطة');
  }
  await panel.getByRole('combobox').fill(`No such person ${randomUUID()}`);
  await expect(panel.getByText('No employees found')).toBeVisible();
});

test('Employee picker: a company with nobody yet is told apart from a search with no match', async ({
  page,
}) => {
  await signIn(page, '/en/hr/employees');
  await page.route(
    (url) => url.pathname.endsWith(LOOKUP),
    (route) => route.fulfill({ json: { success: true, data: [], meta: { total: 0 } } }),
  );
  const panel = await openPicker(page);
  await expect(panel.getByText('No employees yet')).toBeVisible();
  await expect(panel.getByText('No employees found')).toHaveCount(0);
  await panel.getByRole('combobox').fill('mona');
  await expect(panel.getByText('No employees found')).toBeVisible();
  await expect(panel.getByText('No employees yet')).toHaveCount(0);
});

test('Employee picker: a row of the previous search cannot be picked while the next one loads', async ({
  page,
}) => {
  await signIn(page, '/en/hr/employees');
  const who = await createEmployee(page.request, `Picker Click ${randomUUID().slice(0, 6)}`);
  const panel = await openPicker(page);
  const list = panel.getByRole('listbox');
  await panel.getByRole('combobox').fill(who.fullName);
  const option = panel.getByRole('option').filter({ hasText: who.fullName });
  await expect(option).toBeVisible();
  await expect(list).not.toHaveAttribute('aria-busy', 'true');

  // Hold the next search so the old row stays on screen, dimmed, while it loads.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const next = `No such person ${randomUUID().slice(0, 8)}`;
  await page.route(
    (url) => url.pathname.endsWith(LOOKUP) && url.searchParams.get('q') === next,
    async (route) => {
      await held;
      await route.continue();
    },
  );
  await panel.getByRole('combobox').fill(next);
  await expect(list).toHaveAttribute('aria-busy', 'true');
  await option.click();
  await expect(panel).toBeVisible();
  await expect(page.locator('#pn-employee')).not.toContainText(who.fullName);
  release();
  await expect(panel.getByText('No employees found')).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
});
