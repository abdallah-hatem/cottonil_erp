import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { letters } from './support/employees';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

// §5 Companies: the super admin's switcher, companies and users. Seeded by apps/api/prisma/seed.ts:
// `admin@` (super admin, home Cottonil) and a second company with a Knitting department.
const ADMIN = 'admin@cottonil.example';
const TWO = 'Cottonil Two';

async function signIn(
  page: Page,
  path: string,
  email = ADMIN,
  password = process.env.DEMO_PASSWORD!,
) {
  const ar = path.startsWith('/ar');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill(email);
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(password);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email')).toHaveCount(0);
}
const switcher = (page: Page) => page.locator('.top').getByRole('button', { name: /^Company:/ });
async function moveTo(page: Page, name: string) {
  await switcher(page).click();
  const list = page.getByRole('listbox', { name: 'Company' });
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('combobox', { name: 'Company' }).fill(name);
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await list.getByRole('option', { name, exact: true }).click();
  await expect(switcher(page)).toHaveAccessibleName('Company: ' + name);
}
async function addCompany(page: Page, name: string) {
  await page.goto('/en/admin/companies');
  await page.getByRole('button', { name: 'Add company' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add company' });
  await dialog.getByLabel('English name').fill(name);
  await dialog.getByLabel('Arabic name').fill(name);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('switching company from a record lands on its section’s list and shows the other company’s data', async ({
  page,
}, info) => {
  await signIn(page, '/en/hr/departments');
  await expect(switcher(page)).toHaveAccessibleName('Company: Cottonil');
  await expect(page.locator('tbody')).toContainText('Sewing');
  await page.goto('/en/hr/employees/new');
  await moveTo(page, TWO);
  await expect(page).toHaveURL('/en/hr/employees');
  await page.locator('aside').getByRole('link', { name: 'Departments' }).click();
  await expect(page.locator('tbody')).toContainText('Knitting');
  await expect(page.locator('tbody')).not.toContainText('Sewing');
  await page.screenshot({ path: info.outputPath('company-switched.jpg') });
  await page.reload();
  await expect(switcher(page)).toHaveAccessibleName('Company: ' + TWO);
});

test('another tab follows a switch and says so', async ({ page, context }) => {
  await signIn(page, '/en/hr/departments');
  const other = await context.newPage();
  await other.goto('/en/hr/departments');
  await expect(other.locator('tbody')).toContainText('Sewing');
  await moveTo(page, TWO);
  await expect(
    other.getByRole('status').filter({ hasText: 'You are now in ' + TWO }),
  ).toBeVisible();
  await expect(other.locator('tbody')).toContainText('Knitting');
  await other.getByRole('button', { name: 'Dismiss' }).click();
  await expect(other.getByText('You are now in')).toHaveCount(0);
});

test('a save from a page still showing the old company is refused and nothing is written', async ({
  page,
}) => {
  const name = 'Stale ' + letters(6);
  await signIn(page, '/en/hr/departments');
  await page.getByRole('button', { name: 'Add department' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add department' });
  await dialog.getByLabel('English name').fill(name);
  await dialog.getByLabel('Arabic name').fill(name);
  // The session moves without this tab hearing of it.
  const companies = await page.request.get('/api/v1/admin/companies?page=1&limit=20&q=' + TWO);
  const two = ((await companies.json()).data as { id: string; nameEn: string }[]).find(
    (c) => c.nameEn === TWO,
  )!;
  expect(
    (await page.request.post('/api/v1/auth/company', { data: { companyId: two.id } })).ok(),
  ).toBe(true);
  const refused = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/hr/departments'),
  );
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  expect((await refused).status()).toBe(409);
  await expect(page.getByRole('status').filter({ hasText: 'was not saved' })).toBeVisible();
  await expect(switcher(page)).toHaveAccessibleName('Company: ' + TWO);
  const written = await page.request.get('/api/v1/hr/departments?includeHidden=true&q=' + name);
  expect((await written.json()).meta.total).toBe(0);
});

test('a save sent again after the session is renewed still names the company it was typed in', async ({
  page,
}) => {
  const name = 'Renewed ' + letters(6);
  await signIn(page, '/en/hr/departments');
  const home = (await (await page.request.get('/api/v1/auth/me')).json()).data.tenantId;
  const found = await page.request.get('/api/v1/admin/companies?page=1&limit=20&q=' + TWO);
  const two = ((await found.json()).data as { id: string; nameEn: string }[]).find(
    (c) => c.nameEn === TWO,
  )!;
  const sent: (string | undefined)[] = [];
  await page.route('**/api/v1/hr/departments', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    sent.push(route.request().headers()['x-company']);
    if (sent.length > 1) return route.fallback();
    await route.fulfill({ status: 401, json: { success: false, error: 'SESSION_REQUIRED' } });
  });
  // While it renews, the session moves and this tab hears of it.
  await page.route('**/api/v1/auth/refresh', async (route) => {
    await page.request.post('/api/v1/auth/company', { data: { companyId: two.id } });
    await page.evaluate(() => window.dispatchEvent(new Event('company-changed')));
    await expect(switcher(page)).toHaveAccessibleName('Company: ' + TWO);
    await route.fulfill({ status: 200, json: { success: true } });
  });
  await page.getByRole('button', { name: 'Add department' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add department' });
  await dialog.getByLabel('English name').fill(name);
  await dialog.getByLabel('Arabic name').fill(name);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.poll(() => sent).toEqual([home, home]);
  await apiQuiet(page);
  const written = await page.request.get('/api/v1/hr/departments?includeHidden=true&q=' + name);
  expect((await written.json()).meta.total).toBe(0);
});

test('a company’s users: opened from its row, access edited, a temporary password set', async ({
  page,
}) => {
  await signIn(page, '/en/admin/companies');
  const tag = letters(6);
  const found = await page.request.get('/api/v1/admin/companies?page=1&limit=20&q=' + TWO);
  const two = ((await found.json()).data as { id: string; nameEn: string }[]).find(
    (c) => c.nameEn === TWO,
  )!;
  const email = `edit-${tag.toLowerCase()}@cottonil.example`;
  const created = await page.request.post('/api/v1/admin/users', {
    data: {
      companyId: two.id,
      email,
      displayName: 'Editing ' + tag,
      permissions: ['hr'],
      superAdmin: false,
      password: randomUUID(),
    },
  });
  expect(created.status()).toBe(201);
  await page.getByRole('button', { name: 'Actions for ' + TWO, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Users' }).click();
  await expect(page).toHaveURL(/\/en\/admin\/users\?company=/);
  await expect(page.getByRole('button', { name: 'Filter by company: ' + TWO })).toBeVisible();
  await expect(page.locator('tbody')).not.toContainText(ADMIN);
  await page.getByLabel('Search users').fill(email);
  const row = page.locator('tbody tr', { hasText: email });
  await row.getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Editing ' + tag });
  await edit.getByRole('checkbox', { name: /^Payroll/ }).click();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('HR, Payroll');

  await row.getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Set temporary password' }).click();
  const reset = page.getByRole('dialog', { name: 'Temporary password for Editing ' + tag });
  const password = reset.getByLabel('Temporary password');
  await password.fill(' '.repeat(12));
  await reset.getByRole('button', { name: 'Set password' }).click();
  await expect(reset.getByText('not only spaces')).toBeVisible();
  await expect(password).toBeFocused();
  await password.fill(randomUUID());
  await reset.getByRole('button', { name: 'Set password' }).click();
  await expect(reset).toBeHidden();
  await expect(page.getByText('Set a temporary password for Editing ' + tag)).toBeVisible();
});

test('an HR operator sees their company’s name, no switcher and no Group menu', async ({
  page,
}) => {
  await signIn(page, '/en/hr/employees', 'hr@cottonil.example');
  await expect(page.locator('.top .company')).toContainText('Cottonil');
  await expect(switcher(page)).toHaveCount(0);
  await expect(page.locator('aside')).not.toContainText('Group');
  await page.goto('/en/admin/users');
  await expect(page.locator('main [role="alert"]')).toHaveText('Super admin access required.');
});

test('a new company’s first user must choose a password, then works in that company only', async ({
  page,
  browser,
}, info) => {
  const tag = letters(6);
  const company = `Company ${tag}`;
  const email = `first-${tag.toLowerCase()}@cottonil.example`;
  const temporary = randomUUID();
  await signIn(page, '/en/admin/companies');
  await addCompany(page, company);
  await page.goto('/en/admin/users');
  await page.getByRole('button', { name: 'Add user' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add user' });
  await dialog.getByRole('button', { name: /^Company:/ }).click();
  // A row pressed while the list is loading is ignored.
  const companies = page.getByRole('listbox', { name: 'Company' });
  await expect(companies).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('combobox', { name: 'Company' }).fill(company);
  await expect(companies).not.toHaveAttribute('aria-busy', 'true');
  await companies.getByRole('option', { name: company, exact: true }).click();
  await dialog
    .getByLabel('Name', { exact: false })
    .first()
    .fill('First ' + tag);
  await dialog.getByLabel('Email').fill('HR@cottonil.example');
  await dialog.getByLabel(/^HR:/).click();
  await dialog.getByLabel('Temporary password').fill(temporary);

  // Taken, whatever its case: said under the field, and what was typed stays.
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByText('Another user already has this email.')).toBeVisible();
  await expect(dialog.getByLabel('Email')).toBeFocused();
  await expect(dialog.getByLabel('Temporary password')).toHaveValue(temporary);
  await page.screenshot({ path: info.outputPath('user-email-taken.jpg') });

  // Two presses, one user.
  await dialog.getByLabel('Email').fill(email);
  let posts = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/admin/users')) posts++;
  });
  await dialog.getByRole('button', { name: 'Add', exact: true }).dblclick();
  await expect(dialog).toBeHidden();
  await apiQuiet(page);
  expect(posts).toBe(1);

  const context = await browser.newContext();
  const theirs = await context.newPage();
  await signIn(theirs, '/en', email, temporary);
  await expect(theirs.getByRole('heading', { name: 'Choose your password' })).toBeVisible();
  await expect(theirs.getByRole('link')).toHaveCount(0);
  await theirs.getByLabel('Temporary password').fill('not-' + temporary);
  const own = randomUUID();
  await theirs.getByLabel('New password', { exact: false }).first().fill(own);
  await theirs.getByLabel('New password again').fill(own + 'x');
  const save = theirs.getByRole('button', { name: 'Save and continue' });
  await save.click();
  await expect(theirs.getByText('The two passwords differ.')).toBeVisible();
  await theirs.getByLabel('New password again').fill(own);
  await save.click();
  await expect(theirs.getByText('This is not your password.')).toBeVisible();
  await theirs.getByLabel('Temporary password').fill(temporary);
  await save.click();
  await expect(theirs).toHaveURL('/en/hr/employees');
  await expect(theirs.locator('.top .company')).toContainText(company);
  await context.close();
});

test('a taken company name is said under its field; a failed save keeps what was typed', async ({
  page,
}) => {
  await signIn(page, '/en/admin/companies');
  await expect(page.locator('tbody')).toContainText(TWO);
  await page.getByRole('button', { name: 'Add company' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add company' });
  const name = 'Kept ' + letters(6);
  await dialog.getByLabel('English name').fill(TWO.toUpperCase());
  await dialog.getByLabel('Arabic name').fill(name);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByText('Another company already has this name.')).toBeVisible();
  await dialog.getByLabel('English name').fill(name);
  await page.route('**/api/v1/admin/companies', (route) => route.abort());
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByText('Could not save. Please retry.')).toBeVisible();
  await expect(dialog.getByLabel('English name')).toHaveValue(name);
});

test('nobody ends or resets their own account; someone else’s can be ended and given back', async ({
  page,
}) => {
  const tag = letters(6);
  await signIn(page, '/en/admin/users');
  await page.getByLabel('Search users').fill(ADMIN);
  await page.locator('tbody tr', { hasText: ADMIN }).getByRole('button').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Edit']);
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByRole('checkbox', { name: /Super admin/ })).toBeDisabled();
  await page.keyboard.press('Escape');

  const companyId = (await (await page.request.get('/api/v1/auth/me')).json()).data.tenantId;
  const email = `end-${tag.toLowerCase()}@cottonil.example`;
  const created = await page.request.post('/api/v1/admin/users', {
    data: {
      companyId,
      email,
      displayName: 'Ending ' + tag,
      permissions: ['hr'],
      superAdmin: false,
      password: randomUUID(),
    },
  });
  expect(created.status()).toBe(201);
  await page.getByLabel('Search users').fill(email);
  const row = page.locator('tbody tr', { hasText: email });
  for (const [action, status] of [
    ['Deactivate', 'Deactivated'],
    ['Reactivate', 'Temporary password'],
  ] as const) {
    await row.getByRole('button').click();
    await page.getByRole('menuitem', { name: action }).click();
    const confirm = page.getByRole('dialog', { name: `${action} Ending ${tag}?` });
    await confirm.getByRole('button', { name: action }).click();
    await expect(confirm).toBeHidden();
    await expect(row).toContainText(status);
  }
});

test('Arabic phone: the company, companies and users fit 320 px and a finger', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, '/ar/admin/users');
  await expect(page.locator('.top .company')).toContainText('قطونيل');
  for (const path of ['/ar/admin/users', '/ar/admin/companies']) {
    await page.goto(path);
    await expect(page.locator('section[aria-busy=false]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
      false,
    );
    await page.screenshot({
      path: info.outputPath(path.split('/').pop() + '-ar-320.jpg'),
      fullPage: true,
    });
  }
  const box = (await page.locator('.top .company button').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
});
