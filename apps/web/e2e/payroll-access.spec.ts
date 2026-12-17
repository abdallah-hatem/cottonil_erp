import { test, expect, type Page } from '@playwright/test';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

// Seeded by apps/api/prisma/seed.ts with the same DEMO_PASSWORD (set by `pnpm smoke`).
const DEMO = 'hr@cottonil.example',
  PAYROLL_ONLY = 'payroll@cottonil.example',
  HR_ONLY = 'hronly@cottonil.example',
  NO_GRANT = 'nogrant@cottonil.example';

async function signIn(page: Page, email: string, path: string) {
  const ar = path.startsWith('/ar/');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill(email);
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.locator('aside')).toBeVisible();
}

test('Payroll-only operator on /en/payroll/preview sees the screen and no Employees link', async ({
  page,
}) => {
  await signIn(page, PAYROLL_ONLY, '/en/payroll/preview');
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Net pay preview', level: 1 })).toBeVisible();
  const sidebar = page.locator('aside');
  await expect(sidebar.getByRole('link', { name: 'Pay preview' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(sidebar.getByRole('link', { name: 'Employees' })).toHaveCount(0);
  await expect(sidebar).not.toContainText('Human resources');
  await expect(page.locator('.crumb')).toContainText('Payroll');
  await expect(page.locator('.crumb')).toContainText('Pay preview');
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
});

test('Payroll-only operator on /en/hr/employees sees "HR access required."', async ({ page }) => {
  await signIn(page, PAYROLL_ONLY, '/en/hr/employees');
  await expect(page.locator('main [role="alert"]')).toHaveText('HR access required.');
  await expect(page.locator('main section')).toHaveCount(0);
  await expect(page.locator('aside').getByRole('link', { name: 'Employees' })).toHaveCount(0);
});

test('HR-only operator on /ar/payroll/preview sees "Payroll access required." in Arabic and no Payroll link', async ({
  page,
}) => {
  await signIn(page, HR_ONLY, '/ar/payroll/preview');
  await expect(page.locator('main [role="alert"]')).toHaveText('يتطلب صلاحيات الرواتب.');
  await expect(page.getByRole('heading', { name: 'معاينة صافي الراتب' })).toHaveCount(0);
  const sidebar = page.locator('aside');
  await expect(sidebar.getByRole('link', { name: 'معاينة الراتب' })).toHaveCount(0);
  await expect(sidebar).not.toContainText('الرواتب');
  await expect(sidebar.getByRole('link', { name: 'الموظفون' })).toBeVisible();
  await expect(page).toHaveURL(/\/ar\/payroll\/preview$/);
  await apiQuiet(page);
  await expect(page).toHaveURL(/\/ar\/payroll\/preview$/);
  await expect(page.locator('main .crumb')).toHaveCount(0);
});

test('Operator with neither grant sees both gates, an empty sidebar and no screen', async ({
  page,
}) => {
  await signIn(page, NO_GRANT, '/en/payroll/preview');
  await expect(page.locator('main [role="alert"]')).toHaveText('Payroll access required.');
  await expect(page.locator('aside a')).toHaveCount(0);
  await expect(page.locator('main section')).toHaveCount(0);
  await page.goto('/en/hr/employees');
  await expect(page.locator('main [role="alert"]')).toHaveText('HR access required.');
  await expect(page.locator('aside a')).toHaveCount(0);
  await expect(page.locator('main section')).toHaveCount(0);
});

test('Demo operator (both) sees both groups and ع on /en/payroll/preview lands on /ar/payroll/preview', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const sidebar = page.locator('aside');
  await expect(sidebar.getByRole('link', { name: 'Employees' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Pay preview' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'Employees' })).not.toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('button', { name: 'ع', exact: true }).click();
  await expect(page).toHaveURL(/\/ar\/payroll\/preview$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'معاينة صافي الراتب', level: 1 })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: 'معاينة الراتب' })).toHaveAttribute(
    'href',
    '/ar/payroll/preview',
  );
  await expect(sidebar.getByRole('link', { name: 'الموظفون' })).toHaveAttribute(
    'href',
    '/ar/hr/employees',
  );
});

test('No sign-in flash on reload of /en/payroll/preview', async ({ page }) => {
  await signIn(page, PAYROLL_ONLY, '/en/payroll/preview');
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
  // Freeze the server's paint: with no scripts, only the SSR HTML is on screen.
  await page.route('**/_next/static/**/*.js', (route) => route.abort());
  await page.reload();
  await expect(page.getByLabel('Email')).toHaveCount(0);
  await expect(page.locator('aside')).toContainText('Payroll Demo');
  await expect(page.locator('aside').getByRole('link', { name: 'Pay preview' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Net pay preview', level: 1 })).toBeVisible();
});
