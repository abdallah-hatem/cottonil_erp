import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomInt, randomUUID } from 'node:crypto';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';
import { departmentId } from './support/departments';

// Seeded by apps/api/prisma/seed.ts with the same DEMO_PASSWORD (set by `pnpm smoke`).
const HR = 'hr@cottonil.example',
  PAYROLL_ONLY = 'payroll@cottonil.example',
  NO_GRANT = 'nogrant@cottonil.example';

async function signIn(page: Page, email: string, path: string) {
  const ar = path.startsWith('/ar/');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill(email);
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.locator('main')).toBeVisible();
}

/** A synthetic Egyptian national ID for `birthDate` (century, date, governorate 01, check digit). */
function syntheticId(birthDate: string) {
  const [year, month, day] = birthDate.split('-');
  const first13 =
    (Number(year) < 2000 ? '2' : '3') +
    year.slice(2) +
    month +
    day +
    '01' +
    String(randomInt(0, 10_000)).padStart(4, '0');
  const weights = [2, 7, 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, w, i) => total + w * Number(first13[i]), 0);
  return first13 + String((11 - (sum % 11)) % 10);
}

interface Created {
  id: string;
  code: string;
  fullName: string;
  nationalId: string;
  birthDate: string;
}

/** Registers a synthetic employee in Sewing through the API; the request must be signed in. */
async function createEmployee(request: APIRequestContext, fullName: string): Promise<Created> {
  const birthDate = `19${randomInt(70, 99)}-${String(randomInt(1, 13)).padStart(2, '0')}-${String(
    randomInt(1, 29),
  ).padStart(2, '0')}`;
  const nationalId = syntheticId(birthDate);
  const response = await request.post('/api/v1/hr/employees', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: {
      fullName,
      departmentId: await departmentId(request, 'Sewing', 'الخياطة'),
      jobTitle: 'Machine Operator',
      startDate: '2025-01-01',
      birthDate,
      nationalId,
      confirmed: true,
      scanIds: [],
    },
  });
  expect(response.status()).toBe(201);
  const { id, code } = (await response.json()).data as { id: string; code: string };
  return { id, code, fullName, nationalId, birthDate };
}

const tag = () => randomUUID().slice(0, 8);
const value = (page: Page, label: string) =>
  page
    .locator('main dl > div')
    .filter({ has: page.locator('dt', { hasText: label }) })
    .locator('dd');

async function findCard(page: Page, person: Created) {
  await page.getByLabel('Value', { exact: true }).fill(person.nationalId);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const card = page.getByRole('article', { name: person.fullName });
  await expect(card).toBeVisible();
  return card;
}

test('View opens the details page: full profile on the page, masked ID on the card', async ({
  page,
}, info) => {
  await signIn(page, HR, '/en/hr/employees');
  const person = await createEmployee(page.request, `Details Sample ${tag()}`);
  const card = await findCard(page, person);
  await expect(card).not.toContainText(person.nationalId);
  await expect(card).toContainText('•••• ' + person.nationalId.slice(-4));

  await card.getByRole('link', { name: 'View ' + person.fullName }).click();
  await expect(page).toHaveURL('/en/hr/employees/' + person.id);
  await expect(page.getByRole('heading', { name: person.fullName, level: 1 })).toBeVisible();
  await expect(page.locator('.edLine')).toHaveText(
    new RegExp(`${person.code}\\s*·\\s*Machine Operator\\s*·\\s*Sewing`),
  );
  await expect(page.locator('.edHead .status')).toHaveText('Started');
  await expect(value(page, 'Full name')).toHaveText(person.fullName);
  await expect(value(page, 'National ID')).toHaveText(person.nationalId);
  const birth = new Date(person.birthDate).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  await expect(value(page, 'Date of birth')).toHaveText(birth);
  await expect(value(page, 'Age')).toHaveText(/^\d{2}$/);
  await expect(value(page, 'Employee code')).toHaveText(person.code);
  await expect(value(page, 'Department')).toHaveText('Sewing');
  await expect(value(page, 'Job title')).toHaveText('Machine Operator');
  await expect(value(page, 'Hire date')).toHaveText('1 Jan 2025');
  await expect(value(page, 'Status')).toHaveText('Started');
  await expect(value(page, 'Created by')).toHaveText('HR Demo');
  await expect(value(page, 'Created at')).toHaveText(/\d{4}, \d{2}:\d{2}$/);
  await expect(page.locator('main')).not.toContainText('Not set');
  // Breadcrumb: Human resources › Employees › name; Employees goes back to the directory.
  const crumb = page.locator('.crumb');
  await expect(crumb).toContainText(person.fullName);
  await apiQuiet(page);
  await page.screenshot({ path: info.outputPath('details-desktop.jpg'), fullPage: true });
  await crumb.getByRole('link', { name: 'Employees' }).click();
  await expect(
    page.getByRole('heading', { name: 'Employees', exact: true, level: 1 }),
  ).toBeVisible();
});

test('the name on a card links to the same details page', async ({ page }) => {
  await signIn(page, HR, '/en/hr/employees');
  const person = await createEmployee(page.request, `Name Link Sample ${tag()}`);
  const card = await findCard(page, person);
  await card.getByRole('link', { name: person.fullName, exact: true }).click();
  await expect(page).toHaveURL('/en/hr/employees/' + person.id);
  await expect(value(page, 'National ID')).toHaveText(person.nationalId);
});

test('an unknown or malformed employee id shows not found with a way back', async ({ page }) => {
  await signIn(page, HR, '/en/hr/employees/' + randomUUID());
  await expect(page.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible();
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
  await page.goto('/en/hr/employees/not-an-id');
  await expect(page.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Back to employees' }).click();
  await expect(page).toHaveURL('/en/hr/employees');
});

test('payroll-only and no-grant operators get not found for a real employee', async ({ page }) => {
  await signIn(page, HR, '/en/hr/employees');
  const person = await createEmployee(page.request, `Hidden Sample ${tag()}`);
  for (const email of [PAYROLL_ONLY, NO_GRANT]) {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Email')).toBeVisible();
    await page.goto('/en/hr/employees/' + person.id);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
    await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
    await expect(page.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible();
    await apiQuiet(page);
    await expect(page.locator('main')).not.toContainText(person.fullName);
    await expect(page.locator('main')).not.toContainText(person.nationalId);
    await expect(page.locator('main')).not.toContainText('HR access required.');
  }
});

test('Arabic phone: details page reads right to left and fits 320 px', async ({ page }, info) => {
  await signIn(page, HR, '/ar/hr/employees');
  const person = await createEmployee(page.request, `منى عادل ${tag()}`);
  await page.goto('/ar/hr/employees/' + person.id);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: person.fullName, level: 1 })).toBeVisible();
  await expect(value(page, 'الرقم القومي')).toHaveText(person.nationalId);
  await expect(value(page, 'القسم')).toHaveText('الخياطة');
  await expect(value(page, 'أنشأه')).toHaveText('HR Demo');
  // Dates and figures keep Western digits in Arabic, as everywhere else.
  expect(await page.locator('main').innerText()).not.toMatch(/[٠-٩۰-۹]/);
  const back = page.getByRole('link', { name: 'العودة للموظفين' });
  await expect(back).toBeVisible();
  await apiQuiet(page);
  await page.screenshot({ path: info.outputPath('details-ar-phone.jpg'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(value(page, 'الرقم القومي')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'التبديل إلى الوضع الداكن' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.screenshot({ path: info.outputPath('details-ar-320-dark.jpg'), fullPage: true });
  await back.click();
  await expect(page).toHaveURL('/ar/hr/employees');
});
