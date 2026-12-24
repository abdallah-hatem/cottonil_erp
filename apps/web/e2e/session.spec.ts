import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { submitSignIn } from './support/sign-in';
import { departmentId } from './support/departments';
async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill('hr@cottonil.example');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
}
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}
test('signing out clears a full profile in another tab', async ({ page, context }, info) => {
  await signIn(page);
  const nationalId = '88000000004321';
  const created = await page.request.post('/api/v1/hr/employees', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: {
      fullName: 'Second Tab Sample',
      departmentId: await departmentId(page.request, 'Quality'),
      jobTitle: 'Inspector',
      startDate: '2025-01-01',
      birthDate: '1996-02-03',
      nationalId,
      confirmed: true,
      scanIds: [],
    },
  });
  expect(created.status()).toBe(201);
  const other = await context.newPage();
  await other.goto('/en/hr/employees');
  await other.getByLabel('Search employees').fill('Second Tab Sample');
  await other.getByRole('button', { name: 'Search', exact: true }).click();
  await other.getByRole('link', { name: 'View Second Tab Sample' }).click();
  await expect(other.getByRole('heading', { name: 'Second Tab Sample', level: 1 })).toBeVisible();
  await expect(other.locator('main')).toContainText(nationalId);
  await other.screenshot({ path: info.outputPath('profile.jpg') });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(other.getByLabel('Email')).toBeVisible();
  await expect(other.locator('body')).not.toContainText(nationalId);
  await other.reload();
  await expect(other.getByLabel('Email')).toBeVisible();
});

test('logout waits for a delayed token rotation and stays signed out on reload', async ({
  page,
  context,
}) => {
  await signIn(page);
  const pending = gate(),
    release = gate();
  const order: string[] = [];
  await page.route('**/auth/refresh', async (route) => {
    pending.open();
    await release.wait;
    order.push('refresh');
    await route.continue();
  });
  page.on('request', (request) => {
    if (request.url().endsWith('/auth/logout')) order.push('logout');
  });
  await context.clearCookies({ name: 'cottonil_access' });
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await pending.wait;
  await page.getByRole('button', { name: 'Sign out' }).click();
  release.open();
  await expect(page.getByLabel('Email')).toBeVisible();
  expect(order).toEqual(['refresh', 'logout']);
  await page.reload();
  await expect(page.getByLabel('Email')).toBeVisible();
});

test('directory shows loading, recovers from request failure and clears revoked sessions', async ({
  page,
}, info) => {
  await signIn(page);
  const release = gate();
  await page.route(
    '**/employees/search',
    async (route) => {
      await release.wait;
      await route.fulfill({ status: 503, json: { success: false } });
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('section[aria-busy=true]')).toBeVisible();
  await page.screenshot({ path: info.outputPath('loading.jpg') });
  release.open();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.screenshot({ path: info.outputPath('error.jpg') });
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
  const sibling = await page.context().newPage();
  await sibling.goto('/en/hr/employees');
  await expect(sibling.locator('section[aria-busy=false]')).toBeVisible();
  const result = await page.request.post('/api/v1/auth/logout');
  expect(result.status()).toBe(200);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(sibling.getByLabel('Email')).toBeVisible();
  await page.screenshot({ path: info.outputPath('signin.jpg') });
});
