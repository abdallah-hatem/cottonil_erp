import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { chooseDepartment, departmentId } from './support/departments';
import { choose } from './support/directory';
import { createEmployee, letters, type Created } from './support/employees';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

const directory = '/en/hr/employees';
const searches = '**/api/v1/hr/employees/search';
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const box = (page: Page) => page.getByLabel('Search employees');
const value = (page: Page) => page.getByLabel('Value', { exact: true });
const names = (page: Page) => page.locator('article.card h3');
const loaded = (page: Page) =>
  expect(page.locator('section.results[aria-busy="false"]')).toBeVisible();

async function signIn(page: Page, path = directory) {
  const ar = path.startsWith('/ar/');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill('hr@cottonil.example');
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await loaded(page);
}
/** Presses Search (or another control that loads results) and waits until they are in. */
async function search(page: Page, control = 'Search') {
  await press(page, control);
  await apiQuiet(page);
  await loaded(page);
}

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
  await choose(page, 'Column', 'National ID');
  await choose(page, 'Condition', 'Starts with');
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
  await choose(page, 'Column', 'Hire date');
  await choose(page, 'Condition', 'Between');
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

// §1 the search box, the address and the tab. One sign-in serves them all (the login limit is 10 a
// minute); each test gets its own page. Synthetic names, IDs and dates only.
test.describe('directory search', () => {
  const tag = letters();
  const group = `Paged ${tag}`;
  let context: BrowserContext, page: Page, ahmed: Created, presser: Created;
  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext();
    const first = await context.newPage();
    await signIn(first);
    ahmed = await createEmployee(first.request, `أحمد فؤاد ${tag}`);
    await createEmployee(first.request, `محمود فؤاد ${tag}`);
    presser = await createEmployee(first.request, `Twin Salma ${tag}`, {
      jobTitle: 'Presser ' + tag,
    });
    await createEmployee(first.request, `Twin Salma ${tag}`, { jobTitle: 'Folder ' + tag });
    for (let i = 1; i <= 13; i++)
      await createEmployee(first.request, `${group} ${String(i).padStart(2, '0')}`);
    await first.close();
  });
  test.afterAll(() => context.close());
  test.beforeEach(async () => {
    page = await context.newPage();
    watchApi(page);
  });
  test.afterEach(() => page.close());
  async function open(address = '') {
    await page.goto(directory + address);
    await loaded(page);
  }

  test('احمد finds أحمد in the box and in the Name filter', async () => {
    await open();
    await box(page).fill('احمد ' + tag);
    await box(page).press('Enter');
    await expect(names(page)).toHaveText([ahmed.fullName]);
    await box(page).fill('');
    // The first filter is on the employee's name already.
    await value(page).fill('احمد فواد ' + tag);
    await search(page);
    await expect(names(page)).toHaveText([ahmed.fullName]);
  });

  test('code search', async () => {
    await open();
    const arabicDigits = ahmed.code.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
    for (const typed of [ahmed.code, ahmed.code.toLowerCase(), arabicDigits]) {
      await box(page).fill(`${typed} ${tag}`);
      await search(page);
      await expect(names(page)).toHaveText([ahmed.fullName]);
    }
  });

  test('box AND filter together', async () => {
    await open();
    await box(page).fill('salma ' + tag);
    await search(page);
    await expect(names(page)).toHaveCount(2);
    await choose(page, 'Column', 'Job title');
    await value(page).fill('presser ' + tag);
    await search(page);
    await expect(names(page)).toHaveCount(1);
    await expect(page.locator('article.card')).toContainText(presser.code);
  });

  test('open a record, Back → same results, page and filters', async () => {
    await open();
    await box(page).fill(group);
    await choose(page, 'Column', 'Job title');
    await choose(page, 'Condition', 'Contains');
    await value(page).fill('machine');
    await search(page);
    await expect(names(page)).toHaveCount(12);
    await search(page, 'Next page');
    await expect(names(page)).toHaveText([group + ' 13']);
    const address = page.url();
    await page.getByRole('link', { name: 'View ' + group + ' 13' }).click();
    await expect(page.getByRole('heading', { name: group + ' 13', level: 1 })).toBeVisible();
    await page.goBack();
    await expect(names(page)).toHaveText([group + ' 13']);
    await expect(page).toHaveURL(address);
    await expect(box(page)).toHaveValue(group);
    await expect(value(page)).toHaveValue('machine');
    // Back again: the first page of the same search.
    await page.goBack();
    await expect(names(page)).toHaveCount(12);
  });

  test('reload keeps them', async () => {
    await open();
    await box(page).fill(group);
    await search(page);
    await search(page, 'Next page');
    await page.reload();
    await loaded(page);
    await expect(names(page)).toHaveText([group + ' 13']);
    await expect(box(page)).toHaveValue(group);
  });

  test('national ID and birth date never in the URL', async () => {
    const sent: string[] = [];
    page.on('framenavigated', (frame) => sent.push(frame.url()));
    page.on('request', (r) => sent.push(r.url(), r.headers().referer ?? ''));
    await open();
    await choose(page, 'Column', 'National ID');
    await value(page).fill(ahmed.nationalId);
    await press(page, 'Add filter');
    await choose(page, 'Column', 'Date of birth');
    await value(page).last().fill(ahmed.birthDate);
    await search(page);
    await expect(names(page)).toHaveText([ahmed.fullName]);
    // The tab still restores them: on reload, and coming back from the record.
    await page.reload();
    await loaded(page);
    await expect(names(page)).toHaveText([ahmed.fullName]);
    await page.getByRole('link', { name: 'View ' + ahmed.fullName }).click();
    await expect(page.getByRole('heading', { name: ahmed.fullName, level: 1 })).toBeVisible();
    await page.goBack();
    await expect(value(page).first()).toHaveValue(ahmed.nationalId);
    await expect(value(page).last()).toHaveValue(ahmed.birthDate);
    // Typed into the search box by mistake, it stays out as well.
    await box(page).fill(ahmed.nationalId);
    await search(page);
    await expect(page.getByText('No matching employees')).toBeVisible();
    expect(sent.length).toBeGreaterThan(5);
    for (const url of sent.map(decodeURIComponent)) {
      expect(url).not.toContain(ahmed.nationalId);
      expect(url).not.toContain(ahmed.birthDate);
    }
  });

  test('tampered URL', async () => {
    const bad = ['f=garbage', 'f=fullName', 'f=nationalId.equals.29801010112345', 'match=none'];
    await open('?' + [...bad, 'page=-4', 'tab=nope', 'q=' + 'x'.repeat(101)].join('&'));
    await expect(page).toHaveURL(directory);
    await expect(names(page).first()).toBeVisible();
    await expect(page.locator('main [role=alert]')).toHaveCount(0);
  });

  test('blank filter with a real one', async () => {
    await open();
    await press(page, 'Add filter');
    await choose(page, 'Column', 'Job title');
    await value(page)
      .last()
      .fill('Presser ' + tag);
    const request = page.waitForRequest(searches);
    await search(page);
    expect((await request).postDataJSON().rules).toEqual([
      { field: 'jobTitle', condition: 'equals', values: ['Presser ' + tag] },
    ]);
    await expect(names(page)).toHaveText([presser.fullName]);
    // A half-filled range is not blank: it is named, marked, and nothing is sent.
    await choose(page, 'Column', 'Hire date');
    await choose(page, 'Condition', 'Between');
    await page.getByLabel('From', { exact: true }).fill('2025-01-01');
    let requests = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/employees/search')) requests++;
    });
    await press(page, 'Search');
    await expect(page.locator('#filters [role=alert]')).toHaveText(
      'Check the values and range in filter 2',
    );
    await expect(page.getByLabel('To', { exact: true })).toBeFocused();
    await apiQuiet(page);
    expect(requests).toBe(0);
  });

  test('hidden department filter finds its employees', async () => {
    const name = 'Dyeing ' + tag;
    const id = await departmentId(page.request, name, 'الصباغة ' + tag);
    const dyer = await createEmployee(page.request, 'Dyer ' + tag, { department: id });
    const hidden = await page.request.patch('/api/v1/hr/departments/' + id, {
      data: { isActive: false },
    });
    expect(hidden.status()).toBe(200);
    await open();
    await choose(page, 'Column', 'Department');
    await page.getByRole('button', { name: /^Department:/ }).click();
    await page.getByRole('combobox', { name: 'Department', exact: true }).fill(name);
    const option = page.getByRole('option', { name });
    await expect(option).toContainText('Hidden');
    await option.click();
    const chosen = page.getByRole('button', { name: `Department: ${name} (Hidden)` });
    await expect(chosen).toBeVisible();
    await search(page);
    await expect(names(page)).toHaveText([dyer.fullName]);
    // The address holds the department's id; its name comes back from the list.
    await page.reload();
    await loaded(page);
    await expect(chosen).toBeVisible();
    await expect(names(page)).toHaveText([dyer.fullName]);
  });

  test('?page=99 goes to the last page', async () => {
    await open(`?q=${encodeURIComponent(group)}&page=99`);
    await expect(names(page)).toHaveText([group + ' 13']);
    await expect(page).toHaveURL(/[?&]page=2$/);
    await expect(page.getByText('Showing 13–13 of 13')).toBeVisible();
  });

  test('failed page change then Retry', async () => {
    await open('?q=' + encodeURIComponent(group));
    await page.route(searches, (r) => r.fulfill({ status: 503, json: { success: false } }), {
      times: 1,
    });
    await press(page, 'Next page');
    await expect(page.locator('main [role=alert]')).toContainText('Could not load employee data.');
    await expect(names(page)).toHaveCount(0);
    // The pager is usable again, and so is Retry.
    await expect(page.getByRole('button', { name: 'Previous page' })).toBeEnabled();
    await search(page, 'Retry');
    await expect(names(page)).toHaveText([group + ' 13']);
    await expect(page.locator('main [role=alert]')).toHaveCount(0);
  });

  test('no employees yet and no match are different states', async () => {
    await page.route(searches, (r) =>
      r.fulfill({ json: { success: true, data: [], meta: { total: 0, page: 1, limit: 12 } } }),
    );
    await open();
    const results = page.locator('section.results');
    await expect(results.getByRole('heading', { name: 'No employees yet' })).toBeVisible();
    await expect(results.getByRole('link', { name: 'New hire' })).toBeVisible();
    await box(page).fill('nobody');
    await search(page);
    await expect(results.getByRole('heading', { name: 'No matching employees' })).toBeVisible();
    await search(page, 'Clear search and filters');
    await expect(results.getByRole('heading', { name: 'No employees yet' })).toBeVisible();
    await expect(page).toHaveURL(directory);
    await expect(box(page)).toHaveValue('');
  });

  test('the after-hire banner survives a reload without a hydration error and opens the record', async () => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && /hydrat|#418/i.test(m.text())) errors.push(m.text());
    });
    await open();
    const me = (await (await page.request.get('/api/v1/auth/me')).json()).data;
    const hired = async (owner: string) => {
      const value = { id: ahmed.id, code: ahmed.code, fullName: ahmed.fullName };
      await page.evaluate(
        (entry) => sessionStorage.setItem('cottonil-tab:created-employee', JSON.stringify(entry)),
        { owner, value },
      );
      await page.reload();
      await loaded(page);
    };
    const banner = page.locator('main .bannerOk[role="status"]');
    // Hired while they worked in another company: never named in this one.
    await hired(`${me.userId}:another-company`);
    await expect(banner).toHaveCount(0);
    await hired(`${me.userId}:${me.tenantId}`);
    await expect(banner).toContainText(ahmed.code);
    expect(errors).toEqual([]);
    await banner.getByRole('link', { name: 'Open record' }).click();
    await expect(page).toHaveURL(`${directory}/${ahmed.id}`);
    await expect(page.getByRole('heading', { name: ahmed.fullName, level: 1 })).toBeVisible();
    // Said once: it is gone on the way back.
    await page.goBack();
    await loaded(page);
    await expect(banner).toHaveCount(0);
  });
});

test('sign-out clears the stored values', async ({ page }) => {
  await signIn(page);
  const person = await createEmployee(page.request, 'Stored Sample ' + letters());
  await choose(page, 'Column', 'National ID');
  await value(page).fill(person.nationalId);
  await search(page);
  await expect(names(page)).toHaveText([person.fullName]);
  const stored = () => page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  expect(await stored()).toContain(person.nationalId);
  await press(page, 'Sign out');
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect.poll(stored).not.toContain(person.nationalId);
  // The next person to sign in here, at the same address, gets the plain directory.
  await page.getByLabel('Email').fill('hr@cottonil.example');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await loaded(page);
  await expect(page).toHaveURL(directory);
  await expect(value(page)).toHaveValue('');
});

test('sign-out from another page, or in another tab, clears the stored values', async ({
  page,
  context,
}) => {
  await signIn(page);
  const person = await createEmployee(page.request, 'Elsewhere Sample ' + letters());
  const stored = () => page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  const searchById = async () => {
    await choose(page, 'Column', 'National ID');
    await value(page).fill(person.nationalId);
    await search(page);
    expect(await stored()).toContain(person.nationalId);
  };
  await searchById();
  // Loaded afresh, so nothing of the directory's own code is on this page.
  await page.goto('/en/hr/departments');
  await expect(page.getByRole('heading', { name: 'Departments', level: 1 })).toBeVisible();
  expect(await stored()).toContain(person.nationalId);
  await press(page, 'Sign out');
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect.poll(stored).not.toContain(person.nationalId);

  await signIn(page);
  await searchById();
  const other = await context.newPage();
  await other.goto('/en/hr/departments');
  await other.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect.poll(stored).not.toContain(person.nationalId);
});

test("a restored tab never shows the next operator another's ID filter, and erases it", async ({
  page,
}) => {
  await signIn(page);
  const person = await createEmployee(page.request, 'Restored Sample ' + letters());
  await choose(page, 'Column', 'National ID');
  await value(page).fill(person.nationalId);
  await search(page);
  await expect(names(page)).toHaveText([person.fullName]);
  const address = page.url();
  const storage = await page.evaluate(() => ({ ...sessionStorage }) as Record<string, string>);
  expect(JSON.stringify(storage)).toContain(person.nationalId);
  await press(page, 'Sign out');
  await page.getByLabel('Email').fill('hronly@cottonil.example');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await loaded(page);
  // The browser gives a reopened tab its storage and address back, as they were when it closed.
  await page.evaluate((kept) => {
    for (const [key, text] of Object.entries(kept)) sessionStorage.setItem(key, text);
  }, storage);
  await page.goto(address);
  await loaded(page);
  await expect(page).toHaveURL(directory);
  await expect(value(page)).toHaveValue('');
  const left = await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  expect(left).not.toContain(person.nationalId);
});

test('Arabic phone: the name filter, the department list and the pages work at 320 px', async ({
  page,
}, info) => {
  const tag = letters();
  await signIn(page, '/ar/hr/employees');
  const id = await departmentId(page.request, 'Weaving ' + tag, 'النسيج ' + tag);
  for (let i = 1; i <= 13; i++)
    await createEmployee(page.request, `أحمد ${tag} ${String(i).padStart(2, '0')}`, {
      department: id,
    });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByLabel('القيمة', { exact: true }).fill('احمد ' + tag);
  await press(page, 'إضافة شرط');
  await choose(page, 'العمود', 'القسم');
  await chooseDepartment(page, 'النسيج ' + tag, true);
  await search(page, 'بحث');
  await expect(names(page)).toHaveCount(12);
  await expect(page.getByText('صفحة 1 من 2')).toBeVisible();
  await search(page, 'الصفحة التالية');
  await expect(names(page)).toHaveText([`أحمد ${tag} 13`]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('directory-ar-320.jpg'), fullPage: true });
});
