import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { submitSignIn } from './support/sign-in';
import { departmentId } from './support/departments';

test('HR signs in, searches explicitly, reviews a masked card and switches to Arabic', async ({
  page,
}, info) => {
  const { DEMO_PASSWORD } = process.env;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByLabel('Email').fill('hr@cottonil.example');
  await page.getByLabel('Password').fill(DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await expect(
    page.getByRole('heading', { name: 'Employees', exact: true, level: 1 }),
  ).toBeVisible();
  const id = '00000000001234';
  const created = await page.request.post('/api/v1/hr/employees', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: {
      fullName: 'Directory Sample',
      departmentId: await departmentId(page.request, 'Sewing'),
      jobTitle: 'Operator',
      startDate: '2025-01-01',
      birthDate: '1996-02-03',
      nationalId: id,
      confirmed: true,
      scanIds: [],
    },
  });
  expect(created.status()).toBe(201);
  await page.reload();
  await page.getByLabel('Value', { exact: true }).fill(id);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const card = page.getByRole('article', { name: 'Directory Sample' });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText(id);
  await page.getByLabel('Value', { exact: true }).fill('99');
  await expect(card).toBeVisible();
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('No matching employees')).toBeVisible();
  await page.getByLabel('Value', { exact: true }).fill('٠٠٠');
  await page.getByRole('button', { name: 'Add filter' }).click();
  await page.getByRole('combobox', { name: 'Column' }).last().click();
  await page.getByRole('option', { name: 'Hire date' }).click();
  await page.getByRole('combobox', { name: 'Condition' }).last().click();
  await page.getByRole('option', { name: 'Between' }).click();
  await page.getByLabel('From', { exact: true }).fill('2025-01-01');
  await page.getByLabel('To', { exact: true }).fill('2026-12-31');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(card).toBeVisible();
  await page.screenshot({ path: info.outputPath('desktop.jpg') });
  // The full ID lives on the details page (employee-details.spec.ts); the card only links there.
  await expect(card.getByRole('link', { name: 'View Directory Sample' })).toHaveAttribute(
    'href',
    /^\/en\/hr\/employees\/[a-f0-9-]{36}$/,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'ع', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(
    page.getByRole('heading', { name: 'الموظفون', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(card).toBeVisible();
  await page.screenshot({ path: info.outputPath('phone.jpg'), fullPage: true });
  // Phones keep sign out in the menu drawer (§1).
  await page.getByRole('button', { name: 'فتح القائمة' }).click();
  await page.getByRole('button', { name: 'خروج' }).click();
  await expect(page.getByLabel('كلمة المرور')).toBeVisible();
});
