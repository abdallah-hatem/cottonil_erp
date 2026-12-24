import { test, expect, type Page } from '@playwright/test';
import { letters } from './support/employees';
import { apiQuiet, watchApi } from './support/network';
import { payType } from './support/pay-types';
import { submitSignIn } from './support/sign-in';

// §4 Additions & deductions: payroll's list of pay item types. Seeded by apps/api/prisma/seed.ts;
// tests add their own with uniquely tagged synthetic names.
async function signIn(page: Page, path: string, email = 'payroll@cottonil.example') {
  const ar = path.startsWith('/ar/');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill(email);
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email')).toHaveCount(0);
}

test('Payroll adds a deduction type with a default, edits it (kind fixed), clears the default and hides it; the preview stops offering it', async ({
  page,
}, info) => {
  const tag = letters(6);
  const name = `Uniform ${tag}`;
  const renamed = `Work uniform ${tag}`;
  await signIn(page, '/en/payroll/preview');
  const sidebar = page.locator('aside');
  await sidebar.getByRole('link', { name: 'Additions & deductions' }).click();
  await expect(
    page.getByRole('heading', { name: 'Additions & deductions', level: 1 }),
  ).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Additions & deductions' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('.crumb')).toContainText('Additions & deductions');
  await apiQuiet(page);
  // The seeded types, with kind and formatted default; the page bar shows even though all fit.
  const transport = page.locator('tbody tr', { hasText: 'Transport allowance' }).first();
  await expect(transport).toContainText('Addition');
  await expect(transport).toContainText('بدل انتقال');
  await expect(transport.locator('.money')).toHaveText('EGP 300.00');
  await expect(page.locator('tbody tr', { hasText: 'Lateness' }).first()).toContainText(
    'EGP 125.50',
  );
  await expect(page.getByText(/^Showing 1–\d+ of \d+$/)).toBeVisible();

  // Add: Save stays off until a kind and both names are chosen.
  await page.getByRole('button', { name: 'Add type' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add type' });
  const add = dialog.getByRole('button', { name: 'Add', exact: true });
  await dialog.getByLabel('English name').fill(name);
  await dialog.getByLabel('Arabic name').fill(`زي العمل ${tag}`);
  await expect(add).toBeDisabled();
  const kinds = dialog.getByRole('radiogroup', { name: 'Kind' });
  await expect(kinds.getByRole('radio')).toHaveCount(2);
  await kinds.getByRole('radio', { name: /Deduction/ }).click();
  await expect(kinds.getByRole('radio', { name: /Deduction/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await dialog.getByLabel('Default amount (optional)').fill('150');
  // A name another deduction already has (folded) is named under its field.
  await dialog.getByLabel('English name').fill('  LATENESS ');
  await add.click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Another type of this kind already has this name.',
  );
  await expect(dialog.getByLabel('English name')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('English name').fill(name);
  const created = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/hr/payroll/item-types') && r.request().method() === 'POST',
  );
  await add.click();
  const body = (await created).request().postDataJSON();
  expect(body).toEqual({
    nameEn: name,
    nameAr: `زي العمل ${tag}`,
    kind: 'DEDUCTION',
    defaultAmount: 15000,
  });
  await expect(dialog).toBeHidden();
  await apiQuiet(page);
  const row = page.locator('tbody tr', { hasText: name });
  await expect(row).toContainText('Deduction');
  await expect(row.locator('.money')).toHaveText('EGP 150.00');
  await expect(row).toContainText('Shown');

  // Edit: the kind shows but cannot change; Save stays off until something changes; the PATCH
  // never carries the kind. Clearing the default leaves none.
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${name}` });
  await expect(edit.getByRole('radio')).toHaveCount(0);
  await expect(edit).toContainText('The kind cannot change.');
  await expect(edit.getByLabel('Default amount (optional)')).toHaveValue('150.00');
  const save = edit.getByRole('button', { name: 'Save' });
  await expect(save).toBeDisabled();
  await edit.getByLabel('English name').fill(renamed);
  await edit.getByLabel('Default amount (optional)').fill('');
  const patched = page.waitForResponse((r) => r.request().method() === 'PATCH');
  await save.click();
  expect((await patched).request().postDataJSON()).toEqual({
    nameEn: renamed,
    nameAr: `زي العمل ${tag}`,
    defaultAmount: null,
  });
  await expect(edit).toBeHidden();
  const renamedRow = page.locator('tbody tr', { hasText: renamed });
  await expect(renamedRow.locator('.moneyNone')).toHaveCount(1);

  // Hide: it stays in the list as Hidden, and the preview's picker no longer offers it.
  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Hide' }).click();
  await expect(renamedRow).toContainText('Hidden');
  await page.screenshot({ path: info.outputPath('item-types-desktop.jpg'), fullPage: true });

  await page.locator('aside').getByRole('link', { name: 'Pay preview' }).click();
  await page.getByRole('button', { name: 'Add deduction' }).click();
  await page.getByRole('button', { name: /^Deduction 1 type:/ }).click();
  const list = page.getByRole('listbox', { name: 'Deduction 1 type' });
  await page.getByRole('combobox', { name: 'Deduction 1 type' }).fill(renamed);
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await expect(list).toContainText('No deduction types found');
  await page.keyboard.press('Escape');

  // Found by its name, whatever page of the list it is on.
  await page.goto('/en/payroll/item-types?q=' + encodeURIComponent(renamed));
  await apiQuiet(page);
  await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
  await page.getByRole('menuitem', { name: 'Show' }).click();
  await expect(page.locator('tbody tr', { hasText: renamed })).toContainText('Shown');
});

test('HR-only operator on /en/payroll/item-types sees "Payroll access required." and no Additions & deductions link', async ({
  page,
}) => {
  await signIn(page, '/en/payroll/item-types', 'hronly@cottonil.example');
  await expect(page.locator('main [role="alert"]')).toHaveText('Payroll access required.');
  await expect(page.locator('main section')).toHaveCount(0);
  await expect(
    page.locator('aside').getByRole('link', { name: 'Additions & deductions' }),
  ).toHaveCount(0);
});

test('Arabic phone: types read as cards with kind and default, and a new addition is added from the pay preview', async ({
  page,
}, info) => {
  const tag = letters(6);
  await signIn(page, '/ar/payroll/preview');
  // Phones have no sidebar: the pay preview links to the types.
  await page.getByRole('link', { name: 'الإضافات والخصومات' }).click();
  await expect(page.getByRole('heading', { name: 'الإضافات والخصومات', level: 1 })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await apiQuiet(page);
  const transport = page.locator('tbody tr', { hasText: 'بدل انتقال' }).first();
  await expect(transport).toContainText('استحقاق');
  await expect(transport.locator('.money')).toHaveText('300.00 ج.م');

  await page.getByRole('button', { name: 'إضافة نوع' }).click();
  const dialog = page.getByRole('dialog', { name: 'إضافة نوع' });
  await dialog
    .getByRole('radiogroup', { name: 'النوع' })
    .getByRole('radio', { name: /استحقاق/ })
    .click();
  await dialog.getByLabel('الاسم بالإنجليزية').fill(`Night shift ${tag}`);
  await dialog.getByLabel('الاسم بالعربية').fill(`وردية ليلية ${tag}`);
  await dialog.getByLabel('المبلغ الافتراضي (اختياري)').pressSequentially('٢٠٠');
  await dialog.getByRole('button', { name: 'إضافة', exact: true }).click();
  await expect(dialog).toBeHidden();
  await apiQuiet(page);
  const row = page.locator('tbody tr', { hasText: `وردية ليلية ${tag}` });
  await expect(row).toContainText(`Night shift ${tag}`);
  await expect(row.locator('.money')).toHaveText('200.00 ج.م');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  await page.screenshot({ path: info.outputPath('item-types-ar-phone.jpg'), fullPage: true });
});

test('list search in both languages: additions and deductions', async ({ page }) => {
  const tag = letters();
  await signIn(page, '/ar/payroll/item-types');
  await payType(page.request, 'ADDITION', 'Heat ' + tag, 'بدل حرارة ' + tag);
  await payType(page.request, 'DEDUCTION', 'Loan ' + tag, 'قسط سُلفة ' + tag);
  await apiQuiet(page);
  const box = page.getByLabel('البحث في الإضافات والخصومات');
  const rows = page.locator('tbody tr:not([aria-hidden])');
  for (const [typed, found] of [
    ['heat ' + tag, 'بدل حرارة ' + tag],
    ['بدل حراره ' + tag, 'Heat ' + tag],
    ['قسط سلفة ' + tag, 'Loan ' + tag],
  ]) {
    await box.fill(typed);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(found);
  }
  await box.fill('لا شيء ' + tag);
  await expect(page.getByRole('heading', { name: 'لا توجد أنواع مطابقة' })).toBeVisible();
  await page.locator('.empty').getByRole('button', { name: 'مسح البحث' }).click();
  await expect(box).toHaveValue('');
  await expect(rows.first()).toBeVisible();
  await expect(page).toHaveURL('/ar/payroll/item-types');
});
