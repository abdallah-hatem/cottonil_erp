import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { submitSignIn } from './support/sign-in';
import { chooseDepartment, departmentId } from './support/departments';
import { choose } from './support/directory';

const employees = '/api/v1/hr/employees';
const nationalId = (group: string, index: number) => group + String(1234567810 + index);
const name = (group: string, index: number) => `Weaver ${group} ${10 + index}`;
const button = (page: Page, label: string) =>
  page.getByRole('button', { name: label, exact: true });
const names = (page: Page) => page.locator('article.card h3');

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Email').fill('hr@cottonil.example');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, button(page, 'Sign in'));
  await expect(page.locator('[aria-busy="false"] .pgBar')).toBeVisible();
}

async function seed(page: Page, group: string, count: number) {
  // Hires point at departments (§4): this group's own, and the seeded Packing.
  const spinning = await departmentId(page.request, 'Spinning ' + group, 'الغزل ' + group);
  const packing = await departmentId(page.request, 'Packing');
  for (let i = 0; i < count; i++) {
    const result = await page.request.post(employees, {
      headers: { 'Idempotency-Key': randomUUID() },
      data: {
        fullName: name(group, i),
        nationalId: nationalId(group, i),
        departmentId: i < 2 ? spinning : packing,
        jobTitle: i === 1 ? 'Supervisor' : 'Spinner ' + group,
        birthDate: '1990-05-15',
        startDate: '2025-06-01',
        confirmed: true,
        scanIds: [],
      },
    });
    expect(result.status()).toBe(201);
  }
}

async function search(page: Page, action: string) {
  const pending = page.waitForResponse((r) => new URL(r.url()).pathname === employees + '/search');
  await button(page, action).click();
  const response = await pending;
  expect(response.status()).toBe(200);
  expect(response.request().method()).toBe('POST');
  expect(response.url()).toBe(new URL(employees + '/search', page.url()).href);
  expect(await response.text()).not.toMatch(/nationalId|777\d{11}/);
  await expect(page.locator('[aria-busy="false"] .pgBar')).toBeVisible();
  return response.request().postDataJSON();
}

for (const ar of [false, true]) {
  const layout = ar ? 'Arabic phone' : 'English desktop';
  test.describe(layout, () => {
    test.use({
      viewport: ar ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: ar,
      hasTouch: ar,
    });

    test('explicit All and Any searches, retry, profile privacy and clear', async ({
      page,
    }, info) => {
      const group = ar ? '7772' : '7771';
      const people = [0, 1, 2].map((i) => name(group, i));
      const apply = ar ? 'بحث' : 'Search';
      const value = page.getByLabel(ar ? 'القيمة' : 'Value', { exact: true });
      const column = ar ? 'العمود' : 'Column';
      await signIn(page);
      await seed(page, group, 3);
      if (ar) await button(page, 'ع').click();
      await expect(page.locator('html')).toHaveAttribute('dir', ar ? 'rtl' : 'ltr');
      await expect(page.getByRole('img', { name: 'Cottonil' })).toBeVisible();

      let requests = 0;
      page.on('request', (r) => {
        if (r.url().includes(employees + '/search')) requests++;
      });
      await choose(page, column, ar ? 'القسم' : 'Department');
      await chooseDepartment(page, (ar ? 'الغزل ' : 'Spinning ') + group, ar);
      await search(page, apply);
      await expect(names(page)).toHaveText(people.slice(0, 2));
      await button(page, ar ? 'إضافة شرط' : 'Add filter').click();
      await choose(page, column, ar ? 'المسمى الوظيفي' : 'Job title');
      await value.fill('Spinner ' + group);
      await expect(names(page)).toHaveText(people.slice(0, 2));
      expect(requests).toBe(1);
      await search(page, apply);
      await expect(names(page)).toHaveText([people[0]]);
      await choose(page, ar ? 'دمج الشروط' : 'Combine conditions', ar ? 'أي شرط' : 'Match any');
      await expect(names(page)).toHaveText([people[0]]);
      expect(requests).toBe(2);
      for (let attempt = 0; attempt < 2; attempt++) {
        await search(page, apply);
        await expect(names(page)).toHaveText(people);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: info.outputPath(ar ? 'rtl-any.jpg' : 'desktop-any.jpg'),
        fullPage: true,
      });

      const card = page.getByRole('article', { name: people[1] });
      await expect(card).toContainText('•••• 7811');
      await expect(card).toContainText(/EMP-\d+/);
      await expect(card).not.toContainText(nationalId(group, 1));
      await expect(page).toHaveURL((url) => url.pathname === `/${ar ? 'ar' : 'en'}/hr/employees`);
      // The full profile opens on its own page (employee-details.spec.ts), in the page's language.
      await expect(
        card.getByRole('link', { name: (ar ? 'عرض ' : 'View ') + people[1] }),
      ).toHaveAttribute('href', new RegExp(`^/${ar ? 'ar' : 'en'}/hr/employees/[a-f0-9-]{36}$`));
      await button(page, ar ? 'مسح الكل' : 'Clear all').click();
      await expect(names(page)).toHaveText(people);
      expect(requests).toBe(4);
      expect((await search(page, apply)).rules).toEqual([]);
    });
  });
}

test('paging keeps applied rules and invalid lists preserve the last result', async ({
  page,
}, info) => {
  const group = '7773';
  await signIn(page);
  await seed(page, group, 13);
  await seed(page, '7774', 1);
  const people = Array.from({ length: 13 }, (_, i) => name(group, i));
  const value = page.getByLabel('Value', { exact: true });
  await choose(page, 'Column', 'National ID');
  await choose(page, 'Condition', 'Starts with');
  await value.fill(group);
  await search(page, 'Search');
  await expect(names(page)).toHaveText(people.slice(0, 12));
  await expect(button(page, 'Previous page')).toBeDisabled();
  await value.fill('7774');
  await search(page, 'Next page');
  await expect(names(page)).toHaveText([people[12]]);
  await expect(button(page, 'Next page')).toBeDisabled();
  await search(page, 'Previous page');
  await expect(names(page)).toHaveText(people.slice(0, 12));
  await search(page, 'Search');
  await expect(names(page)).toHaveText([name('7774', 0)]);

  await choose(page, 'Condition', 'Is one of');
  const list = page.getByLabel('Values · comma separated');
  const ids = Array.from({ length: 51 }, (_, i) => nationalId(group, i));
  let searches = 0;
  page.on('request', (r) => {
    if (r.url().includes(employees + '/search')) searches++;
  });
  for (const invalid of [',،,', ids.join(',')]) {
    await list.fill(invalid);
    await button(page, 'Search').click();
    await expect(page.locator('#filters [role=alert]')).toHaveText(
      'Check the values and range in filter 1',
    );
    await expect(list).toHaveAttribute('aria-invalid', 'true');
    await expect(list).toBeFocused();
    await expect(names(page)).toHaveText([name('7774', 0)]);
    expect(searches).toBe(0);
  }
  await page.screenshot({ path: info.outputPath('invalid-list.jpg'), fullPage: true });
  await list.fill(ids.slice(0, 50).join('،'));
  const add = button(page, 'Add filter');
  for (let i = 1; i < 12; i++) {
    await add.click();
    await value.last().fill('Weaver');
  }
  await expect(add).toBeDisabled();
  const query = await search(page, 'Search');
  expect(query.rules).toHaveLength(12);
  expect(query.rules[0].values).toEqual(ids.slice(0, 50));
  await expect(names(page)).toHaveText(people.slice(0, 12));
  // Fifty national IDs, and none of them in the address.
  expect(decodeURIComponent(page.url())).not.toMatch(/\d{10}/);
});
