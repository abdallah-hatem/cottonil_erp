import { test, expect, type Locator, type Page } from '@playwright/test';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

/*
 * Selects, row menus, dialogs and pickers as they open and close: the page stays where it is, the
 * overlay stays on the screen, and the keyboard goes in and comes back. Nothing here saves; the
 * employees the picker finds are synthetic answers.
 *
 * Scrollbars take space here, as they do on Windows. Playwright hides them by default, and a page
 * without them never shows the shift the first tests are about.
 */
test.use({
  launchOptions: {
    ignoreDefaultArgs: ['--hide-scrollbars'],
    args: ['--disable-features=OverlayScrollbar'],
  },
});

const EN = {
  email: 'Email',
  password: 'Password',
  signIn: 'Sign in',
  departments: 'Departments',
  addDepartment: 'Add department',
  englishName: 'English name',
  actions: 'Actions for Sewing',
  edit: 'Edit',
  pageSize: 'Rows per page',
};
const AR: typeof EN = {
  email: 'البريد الإلكتروني',
  password: 'كلمة المرور',
  signIn: 'تسجيل الدخول',
  departments: 'الأقسام',
  addDepartment: 'إضافة قسم',
  englishName: 'الاسم بالإنجليزية',
  actions: 'إجراءات الخياطة',
  edit: 'تعديل',
  pageSize: 'عدد الصفوف في الصفحة',
};

async function signIn(page: Page, path: string) {
  const text = path.startsWith('/ar/') ? AR : EN;
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(text.email).fill('hr@cottonil.example');
  await page.getByLabel(text.password).fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: text.signIn }));
  await expect(page.getByLabel(text.email)).toHaveCount(0);
}

/** Where an element is once it has stopped moving (a panel is placed a frame after it opens). */
async function settled(target: Locator) {
  let last = '';
  await expect
    .poll(async () => {
      const box = JSON.stringify(await target.boundingBox());
      const still = box !== 'null' && box === last;
      last = box;
      return still;
    })
    .toBe(true);
  return JSON.parse(last) as { x: number; y: number; width: number; height: number };
}

const LONG_NAME = 'Abdelrahman Mohamed Abdelfattah Mahmoud Elsayed Ibrahim Abdelmoneim Hassanein';

/** Answers the picker's employee search with 31 synthetic people; a search finds the long name only. */
async function mockEmployees(page: Page) {
  const people = Array.from({ length: 31 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    code: `EMP-${9001 + i}`,
    fullName: i ? `Sample Person ${i}` : LONG_NAME,
    department: {
      id: '00000000-0000-4000-9000-000000000000',
      nameEn: 'Sewing',
      nameAr: 'الخياطة',
    },
  }));
  await page.route('**/api/v1/hr/employees/options?*', (route) => {
    const found = new URL(route.request().url()).searchParams.get('q')
      ? people.slice(0, 1)
      : people;
    return route.fulfill({ json: { data: found.slice(0, 20), meta: { total: found.length } } });
  });
}

for (const [lang, text] of [
  ['en', EN],
  ['ar', AR],
] as const) {
  test(`${lang}: opening a select, a row menu or a dialog does not move the page beside a scrollbar that takes space`, async ({
    page,
  }) => {
    await signIn(page, `/${lang}/hr/departments`);
    // An open overlay hides the page behind it from assistive tech, so look there too.
    const heading = page.getByRole('heading', {
      name: text.departments,
      level: 1,
      includeHidden: true,
    });
    await expect(heading).toBeVisible();
    await apiQuiet(page);
    // Without a scrollbar that takes space this test would pass whatever the page did.
    expect(
      await page.evaluate(() => innerWidth - document.documentElement.clientWidth),
    ).toBeGreaterThan(0);

    const add = page.getByRole('button', { name: text.addDepartment, includeHidden: true });
    const overlays = [
      { opener: page.getByRole('combobox', { name: text.pageSize }), opens: 'listbox' },
      { opener: page.getByRole('button', { name: text.actions, exact: true }), opens: 'menu' },
      { opener: add, opens: 'dialog' },
    ] as const;
    for (const { opener, opens } of overlays) {
      await opener.scrollIntoViewIfNeeded();
      const before = [await settled(heading), await settled(add)];
      await opener.click();
      await settled(page.getByRole(opens));
      expect([await settled(heading), await settled(add)], `${opens} open`).toEqual(before);
      await page.keyboard.press('Escape');
      await expect(page.getByRole(opens)).toHaveCount(0);
      expect([await settled(heading), await settled(add)], `${opens} closed`).toEqual(before);
    }
  });
}

test('The add and edit dialogs open on their first field and hand the keyboard back to what opened them', async ({
  page,
}) => {
  await signIn(page, '/en/hr/departments');
  await apiQuiet(page);
  const add = page.getByRole('button', { name: EN.addDepartment });
  await add.click();
  await expect(page.getByRole('dialog').getByLabel(EN.englishName)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(add).toBeFocused();

  // Edit opens from a menu that is gone by the time the dialog closes: its ⋯ button gets focus.
  const actions = page.getByRole('button', { name: EN.actions, exact: true });
  await actions.click();
  await page.getByRole('menuitem', { name: EN.edit }).click();
  await expect(page.getByRole('dialog').getByLabel(EN.englishName)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(actions).toBeFocused();

  // The types' dialog starts with a choice, not a text box.
  await page.goto('/en/payroll/item-types');
  await apiQuiet(page);
  await page.getByRole('button', { name: 'Add type' }).click();
  await expect(page.getByRole('dialog').getByRole('radio', { name: /Addition/ })).toBeFocused();
});

test('On a 320 × 640 screen the employee picker stays on the screen and its search box stays put as results narrow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockEmployees(page);
  await signIn(page, '/en/hr/penalties');
  await page.getByRole('button', { name: 'Record penalty' }).click();
  await page.locator('#pn-employee').click();
  const panel = page.locator('.epPop');
  const search = panel.getByRole('combobox');
  const list = panel.getByRole('listbox');
  await expect(list.getByRole('option')).toHaveCount(20);
  const open = await settled(panel);
  expect(open.x).toBeGreaterThanOrEqual(0);
  expect(open.y).toBeGreaterThanOrEqual(0);
  expect(open.x + open.width).toBeLessThanOrEqual(320);
  expect(open.y + open.height).toBeLessThanOrEqual(640);

  const box = await settled(search);
  await search.fill('Abdel');
  await expect(list.getByRole('option')).toHaveCount(1);
  expect(await settled(search)).toEqual(box);
});

test('A select is as wide as its field and its last option can be reached on a short screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 420 });
  await signIn(page, '/en/hr/employees');
  await apiQuiet(page);
  const field = page.getByRole('combobox', { name: 'Column' });
  const width = (await settled(field)).width;
  await field.click();
  const list = page.getByRole('listbox');
  const menu = await settled(list);
  expect(menu.width).toBeGreaterThanOrEqual(width - 1);
  await page.keyboard.press('End');
  const last = list.getByRole('option').last();
  await expect(last).toBeFocused();
  const option = await settled(last);
  expect(option.y).toBeGreaterThanOrEqual(menu.y);
  expect(option.y + option.height).toBeLessThanOrEqual(menu.y + menu.height);
});

test('In the Arabic interface a long Latin name keeps its beginning, in the list and once chosen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockEmployees(page);
  await signIn(page, '/ar/hr/penalties');
  await page.getByRole('button', { name: 'تسجيل جزاء' }).click();
  /** Whether the first letter is inside the box that cuts the name, and the name is cut at all. */
  const startsVisible = (name: Locator) =>
    name.evaluate((el) => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
      const letter = document.createRange();
      letter.setStart(text, 0);
      letter.setEnd(text, 1);
      const [a, box] = [letter.getBoundingClientRect(), el.getBoundingClientRect()];
      return {
        cut: el.scrollWidth > el.clientWidth,
        start: a.left >= box.left - 1 && a.right <= box.right + 1,
      };
    });
  await page.locator('#pn-employee').click();
  const row = page.getByRole('option', { name: LONG_NAME }).getByText(LONG_NAME);
  await settled(row);
  expect(await startsVisible(row)).toEqual({ cut: true, start: true });
  await row.click();
  const chosen = page.locator('#pn-employee').getByText(LONG_NAME);
  await expect(chosen).toBeVisible();
  expect(await startsVisible(chosen)).toEqual({ cut: true, start: true });
});

test('On a 320 × 640 screen a failed save says so in view, and the keyboard goes back to Save', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, '/en/payroll/item-types');
  await apiQuiet(page);
  let refusal = { status: 500, error: 'INTERNAL_ERROR' };
  await page.route('**/api/v1/hr/payroll/item-types', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: refusal.status,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, error: refusal.error, message: 'Refused' }),
        })
      : route.fallback(),
  );
  await page.getByRole('button', { name: 'Add type' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /Addition/ }).click();
  await dialog.getByLabel(EN.englishName).fill('Never saved');
  await dialog.getByLabel('Arabic name').fill('لن يُحفظ');
  const save = dialog.locator('button[type="submit"]');
  await save.click();
  await expect(dialog.getByRole('alert')).toHaveText('Could not save. Please retry.');
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(save).toBeFocused();
});

for (const [lang, month] of [
  ['en', '2026-09'],
  ['ar', '2026-09'],
] as const) {
  test(`${lang}: the chosen month is never cut, from 320 to 1440 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await signIn(page, `/${lang}/hr/attendance/month`);
    const trigger = page.locator('.mpTrigger');
    await trigger.click();
    const panel = page.locator('.mpPop');
    // The longest name of the year; the panel opens on this month's year.
    for (let year = new Date().getFullYear(); year > 2026; year--)
      await panel.locator('.calNavBtn').first().click();
    await panel.locator(`[data-month="${month}"]`).click();
    await expect(trigger).toHaveAttribute('data-value', month);
    for (const width of [320, 344, 360, 375, 768, 901, 1024, 1081, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const cut = await trigger.locator('.grow').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(cut, `${width} px`).toBeLessThanOrEqual(0);
    }
  });
}
