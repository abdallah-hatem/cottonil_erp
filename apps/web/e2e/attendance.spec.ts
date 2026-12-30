import { expect, test, type Page } from '@playwright/test';
import { choose } from './support/directory';
import { createEmployee, letters } from './support/employees';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

/* Daily attendance with the employee directory's search and filters. Synthetic employees only. */
async function signIn(page: Page, path: string, ar = false) {
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill('hr@cottonil.example');
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.locator('section[aria-busy=false] .pgBar')).toBeVisible();
}

test('Daily attendance is searched and filtered like the directory, on any day, and cleared', async ({
  page,
}) => {
  await signIn(page, '/en/hr/attendance');
  const tag = letters();
  const cutter = await createEmployee(page.request, `Ali ${tag}`, { jobTitle: 'Cutter ' + tag });
  const sewer = await createEmployee(page.request, `Badr ${tag}`, { jobTitle: 'Sewer ' + tag });
  const names = page.locator('tbody .prName');
  const search = page.getByRole('button', { name: 'Search', exact: true });

  await page.getByLabel('Search employees').fill(tag);
  await search.click();
  await expect(names).toHaveText([cutter.fullName, sewer.fullName]);

  // Nothing is asked until Search; the filter then narrows the name search.
  await choose(page, 'Column', 'Job title');
  await page.getByLabel('Value', { exact: true }).fill('Cutter ' + tag);
  await expect(page.locator('#notice')).toHaveText('Press Search to apply changes');
  await expect(names).toHaveCount(2);
  await search.click();
  await expect(names).toHaveText([cutter.fullName]);

  // Another day keeps the filters.
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/v1/hr/attendance/daily'));
  await page.getByRole('button', { name: 'Previous day' }).click();
  expect((await asked).postDataJSON()).toMatchObject({
    q: tag,
    match: 'all',
    rules: [{ field: 'jobTitle', condition: 'equals', values: ['Cutter ' + tag] }],
    page: 1,
  });
  await expect(names).toHaveText([cutter.fullName]);

  // A national ID finds its employee and never reaches the address.
  await choose(page, 'Column', 'National ID');
  await page.getByLabel('Value', { exact: true }).fill(sewer.nationalId);
  await search.click();
  await expect(names).toHaveText([sewer.fullName]);
  expect(page.url()).not.toContain(sewer.nationalId);

  // The day's own columns are in the same list. Neither employee has a fingerprint ID, so neither
  // is counted absent or late.
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.getByLabel('Search employees').fill(tag);
  await page.getByRole('button', { name: 'Add filter' }).click();
  const columns = page.getByRole('combobox', { name: 'Column', exact: true });
  await columns.click();
  for (const name of [
    'Absent',
    'Late',
    'Late minutes',
    'Missing punch out',
    'Left early',
    'Early leave minutes',
    'On leave',
    'No fingerprint ID',
    'Level',
  ])
    await expect(page.getByRole('option', { name, exact: true })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await choose(page, 'Column', 'Absent');
  await choose(page, 'Value', 'No');
  await page.getByRole('button', { name: 'Add filter' }).click();
  await choose(page, 'Column', 'No fingerprint ID');
  await search.click();
  await expect(names).toHaveText([cutter.fullName, sewer.fullName]);
  await choose(page, 'Column', 'Late minutes');
  await page.getByLabel('Value', { exact: true }).last().fill('0');
  await search.click();
  await expect(page.locator('.fieldError')).toBeVisible();
  await page.getByLabel('Value', { exact: true }).last().fill('15');
  const late = page.waitForRequest((r) => r.url().endsWith('/api/v1/hr/attendance/daily'));
  await search.click();
  expect((await late).postDataJSON()).toMatchObject({
    q: tag,
    rules: [
      { field: 'absent', condition: 'equals', values: ['no'] },
      { field: 'lateMinutes', condition: 'atLeast', values: ['15'] },
    ],
  });
  await expect(page.getByRole('heading', { name: 'No matching employees' })).toBeVisible();

  await page.getByLabel('Search employees').fill('nobody ' + tag);
  await search.click();
  await expect(page.getByRole('heading', { name: 'No matching employees' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(page.getByLabel('Search employees')).toHaveValue('');
  await expect(page.locator('.rule')).toHaveCount(1);
  await expect(columns).toHaveText('Employee name');
  await expect(names.first()).toBeVisible();
});

test('Arabic phone: daily attendance filters fit the screen and work', async ({ page }) => {
  await signIn(page, '/ar/hr/attendance', true);
  const tag = letters();
  const who = await createEmployee(page.request, `Hana ${tag}`);
  await page.getByLabel('القيمة', { exact: true }).fill(tag);
  await page.getByRole('button', { name: 'بحث', exact: true }).click();
  await expect(page.locator('tbody .prName')).toHaveText([who.fullName]);
  await apiQuiet(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});
