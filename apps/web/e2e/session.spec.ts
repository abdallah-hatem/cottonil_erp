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

/** Records, from the first byte of every page load, whether the sign-in form was ever drawn. */
async function watchForSignIn(page: Page) {
  await page.addInitScript(() => {
    const seen = window as unknown as { sawSignIn: boolean };
    seen.sawSignIn = false;
    new MutationObserver(() => {
      if (document.querySelector('input[type="password"]')) seen.sawSignIn = true;
    }).observe(document, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { sawSignIn: boolean }).sawSignIn);
}

test('expired access with a live refresh never shows the sign-in form', async ({
  page,
  context,
}, info) => {
  await signIn(page);
  const sawSignIn = await watchForSignIn(page);
  for (const [path, home] of [
    ['/en/hr/departments', '/en/hr/departments'],
    ['/', '/en/hr/employees'],
  ]) {
    const pending = gate(),
      release = gate();
    await page.route(
      '**/auth/refresh',
      async (route) => {
        pending.open();
        await release.wait;
        await route.continue();
      },
      { times: 1 },
    );
    await context.clearCookies({ name: 'cottonil_access' });
    await page.goto(path);
    await pending.wait;
    await expect(page.getByRole('status')).toHaveText('Opening…');
    await page.screenshot({ path: info.outputPath('opening.jpg') });
    expect(await sawSignIn()).toBe(false);
    release.open();
    await expect(page.locator('aside')).toContainText('HR Demo');
    await expect(page).toHaveURL(home);
    expect(await sawSignIn()).toBe(false);
  }
  // Once the refresh is refused too, the form is right.
  await context.clearCookies();
  await page.goto('/en/hr/departments');
  await expect(page.getByLabel('Email')).toBeVisible();
});

test('a session check that cannot finish offers Retry instead of the sign-in form', async ({
  page,
  context,
}) => {
  await signIn(page);
  const sawSignIn = await watchForSignIn(page);
  await context.clearCookies({ name: 'cottonil_access' });
  await page.route('**/auth/refresh', (route) => route.abort(), { times: 1 });
  await page.goto('/en/hr/departments');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Request failed. Please retry.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'Departments', level: 1 })).toBeVisible();
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
  expect(await sawSignIn()).toBe(false);
});

for (const { path, email, password, button, message } of [
  {
    path: '/en/hr/employees',
    email: 'Email',
    password: 'Password',
    button: 'Sign in',
    message: 'Too many attempts. Wait a minute, then try again.',
  },
  {
    path: '/ar/hr/employees',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    button: 'تسجيل الدخول',
    message: 'محاولات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.',
  },
])
  test(`a 429 on sign-in says too many attempts and to wait a minute (${path.slice(1, 3)})`, async ({
    page,
  }) => {
    await page.route('**/auth/login', (route) =>
      route.fulfill({ status: 429, json: { success: false, error: 'RATE_LIMITED' } }),
    );
    await page.goto(path);
    await page.getByLabel(email).fill('hr@cottonil.example');
    await page.getByLabel(password).fill('Not-The-Password-1');
    await page.getByRole('button', { name: button }).click();
    // By its text: Next's own route announcer is an alert too.
    await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible();
    await expect(page.getByRole('button', { name: button })).toBeEnabled();
  });

test('signing in reaches a tab that was waiting at the sign-in form', async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto('/en/hr/departments');
  await expect(other.getByLabel('Email')).toBeVisible();
  await signIn(page);
  await expect(other.locator('aside')).toContainText('HR Demo');
  await expect(other.getByRole('heading', { name: 'Departments', level: 1 })).toBeVisible();
});
