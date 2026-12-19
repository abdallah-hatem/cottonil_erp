import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

// §4 Departments: HR's list. Seeded by apps/api/prisma/seed.ts; synthetic names only.
async function signIn(page: Page, path: string, email = 'hr@cottonil.example') {
  const ar = path.startsWith('/ar/');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill(email);
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email')).toHaveCount(0);
}

test('HR adds, renames and hides a department; a hidden one is not offered to a new hire', async ({
  page,
}, info) => {
  const tag = randomUUID().slice(0, 6);
  const name = `Finishing ${tag}`;
  const renamed = `Final Finishing ${tag}`;
  await signIn(page, '/en/hr/employees');
  await page.locator('aside').getByRole('link', { name: 'Departments' }).click();
  await expect(page.getByRole('heading', { name: 'Departments', level: 1 })).toBeVisible();
  await expect(page.locator('aside').getByRole('link', { name: 'Departments' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await apiQuiet(page);
  // The seeded list, in order, with the page bar shown even though everything fits.
  await expect(page.locator('tbody tr', { hasText: 'Sewing' }).first()).toContainText('الخياطة');
  await expect(page.getByText(/^Showing 1–\d+ of \d+$/)).toBeVisible();

  // Add: Save stays off until both names are filled; a taken name is named under its field.
  await page.getByRole('button', { name: 'Add department' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add department' });
  const add = dialog.getByRole('button', { name: 'Add', exact: true });
  await expect(add).toBeDisabled();
  await dialog.getByLabel('English name').fill('  sewing ');
  await dialog.getByLabel('Arabic name').fill(`التشطيب ${tag}`);
  await add.click();
  await expect(dialog.getByRole('alert')).toHaveText('Another department already has this name.');
  await expect(dialog.getByLabel('English name')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('English name').fill(name);
  await add.click();
  await expect(dialog).toBeHidden();
  await apiQuiet(page);
  const row = page.locator('tbody tr', { hasText: name });
  await expect(row).toContainText(`التشطيب ${tag}`);
  await expect(row).toContainText('Shown');

  // Edit: the dialog starts from the department; Save stays off until something changes.
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${name}` });
  await expect(edit.getByLabel('English name')).toHaveValue(name);
  await expect(edit.getByRole('button', { name: 'Save' })).toBeDisabled();
  await edit.getByLabel('English name').fill(renamed);
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  const renamedRow = page.locator('tbody tr', { hasText: renamed });
  await expect(renamedRow).toBeVisible();

  // Hide: it stays in the list as Hidden, and Show brings it back.
  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Hide' }).click();
  await expect(renamedRow).toContainText('Hidden');
  await page.screenshot({ path: info.outputPath('departments-desktop.jpg'), fullPage: true });

  // A new hire cannot choose a hidden department.
  await page.goto('/en/hr/employees/new');
  await page.getByRole('button', { name: /^Department:/ }).click();
  const list = page.getByRole('listbox', { name: 'Department' });
  await page.getByRole('combobox', { name: 'Department' }).fill(renamed);
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await expect(list).toContainText('No departments found');
  await page.keyboard.press('Escape');

  await page.goto('/en/hr/departments');
  await apiQuiet(page);
  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Show' }).click();
  await expect(page.locator('tbody tr', { hasText: renamed })).toContainText('Shown');
});

test('Payroll-only operator on /en/hr/departments sees "HR access required." and no Departments link', async ({
  page,
}) => {
  await signIn(page, '/en/hr/departments', 'payroll@cottonil.example');
  await expect(page.locator('main [role="alert"]')).toHaveText('HR access required.');
  await expect(page.locator('main section')).toHaveCount(0);
  await expect(page.locator('aside').getByRole('link', { name: 'Departments' })).toHaveCount(0);
});

test('Arabic phone: departments read as cards with the Arabic name first, and a new one is added', async ({
  page,
}, info) => {
  const tag = randomUUID().slice(0, 6);
  await signIn(page, '/ar/hr/employees');
  // Phones have no sidebar: the Employees screen links to Departments.
  await page.getByRole('link', { name: 'الأقسام' }).click();
  await expect(page.getByRole('heading', { name: 'الأقسام', level: 1 })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await apiQuiet(page);
  // On phones each row is a card (CSS grid), so rows are found by their text.
  await expect(page.locator('tbody tr', { hasText: 'الخياطة' })).toContainText('ظاهر');

  await page.getByRole('button', { name: 'إضافة قسم' }).click();
  const dialog = page.getByRole('dialog', { name: 'إضافة قسم' });
  await dialog.getByLabel('الاسم بالإنجليزية').fill(`Printing ${tag}`);
  await dialog.getByLabel('الاسم بالعربية').fill(`الطباعة ${tag}`);
  await dialog.getByRole('button', { name: 'إضافة', exact: true }).click();
  await expect(dialog).toBeHidden();
  await apiQuiet(page);
  await expect(page.locator('tbody tr', { hasText: `الطباعة ${tag}` })).toContainText(
    `Printing ${tag}`,
  );
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  await page.screenshot({ path: info.outputPath('departments-ar-phone.jpg'), fullPage: true });
});
