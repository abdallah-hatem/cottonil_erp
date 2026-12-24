import { test, expect, type Page } from '@playwright/test';
import { departmentId } from './support/departments';
import { letters } from './support/employees';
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
  const tag = letters(6);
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

  // Found by its name, whatever page of the list it is on.
  await page.goto('/en/hr/departments?q=' + encodeURIComponent(renamed));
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
  const tag = letters(6);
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

test('list search in both languages: departments', async ({ page }) => {
  const tag = letters();
  await signIn(page, '/en/hr/departments');
  await departmentId(page.request, 'Ironing ' + tag, 'الكيّ ' + tag);
  await departmentId(page.request, 'Dispatch ' + tag, 'الإرسال ' + tag);
  await apiQuiet(page);
  const box = page.getByLabel('Search departments');
  const rows = page.locator('tbody tr:not([aria-hidden])');
  for (const [typed, found] of [
    ['IRONING ' + tag, 'Ironing ' + tag],
    ['الكي ' + tag, 'Ironing ' + tag],
    ['الارسال ' + tag, 'Dispatch ' + tag],
  ]) {
    await box.fill(typed);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(found);
  }
  // The search is in the address, so a reload keeps it.
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'الارسال ' + tag);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(box).toHaveValue('الارسال ' + tag);
  // Nothing found is not an empty list.
  await box.fill('nothing ' + tag);
  await expect(page.getByRole('heading', { name: 'No matching departments' })).toBeVisible();
  await page.locator('.empty').getByRole('button', { name: 'Clear search' }).click();
  await expect(box).toHaveValue('');
  await expect(rows.first()).toContainText('Sewing');
  await expect(page).toHaveURL('/en/hr/departments');
});

test('list pages: ?page=99 goes to the last page, a failed page change then Retry', async ({
  page,
}) => {
  // Twenty-five synthetic departments from the browser's side: the real list's length is not ours.
  let fail = false;
  const all = Array.from({ length: 25 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    nameEn: `Line ${i + 1}`,
    nameAr: `خط ${i + 1}`,
    isActive: true,
    sortOrder: i + 1,
  }));
  await page.route(/\/api\/v1\/hr\/departments\?/, (route) => {
    if (fail) return route.fulfill({ status: 503, json: { success: false } });
    const query = new URL(route.request().url()).searchParams;
    const at = Number(query.get('page')),
      limit = Number(query.get('limit'));
    return route.fulfill({
      json: {
        success: true,
        data: all.slice((at - 1) * limit, at * limit),
        meta: { total: all.length, page: at, limit },
      },
    });
  });
  await signIn(page, '/en/hr/departments?page=99');
  await expect(page.getByText('Showing 21–25 of 25')).toBeVisible();
  await expect(page).toHaveURL('/en/hr/departments?page=2');

  fail = true;
  await page.getByRole('button', { name: 'Previous page' }).click();
  const alert = page.locator('main [role="alert"]');
  await expect(alert).toContainText('Could not load departments.');
  await expect(page.locator('tbody tr')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled();
  fail = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Showing 1–20 of 25')).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(page.locator('tbody tr').first()).toContainText('Line 1');
});
