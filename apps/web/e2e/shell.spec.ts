import { expect, test, type Cookie, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

// Seeded by apps/api/prisma/seed.ts with the same DEMO_PASSWORD (set by `pnpm smoke`).
const DEMO = 'hr@cottonil.example',
  PAYROLL_ONLY = 'payroll@cottonil.example',
  NO_GRANT = 'nogrant@cottonil.example';
const PHONE = { width: 375, height: 812 };

const words = {
  en: {
    open: 'Open menu',
    close: 'Close menu',
    menu: 'Menu',
    employees: 'Employees',
    departments: 'Departments',
    types: 'Additions & deductions',
    /** HR's attendance, penalty and incentive pages, between Departments and Payroll. */
    hrRecords: [
      'Employee levels',
      'Attendance',
      'Penalties',
      'Penalty rules',
      'Incentives',
      'Incentive rules',
      'Attendance rules',
    ],
    runs: 'Monthly payroll',
    /** Accounting, which the HR demo user also has. */
    accounting: ['Payroll review', 'Tax & insurance'],
    signOut: 'Sign out',
    missing: 'Page not found',
    start: 'Go to the start page',
  },
  ar: {
    open: 'فتح القائمة',
    close: 'إغلاق القائمة',
    menu: 'القائمة',
    employees: 'الموظفون',
    departments: 'الأقسام',
    types: 'الإضافات والخصومات',
    hrRecords: [
      'انواع الموظفين',
      'الحضور والانصراف',
      'الجزاءات',
      'لائحة الجزاءات',
      'الحوافز',
      'لائحة الحوافز',
      'قواعد الحضور والخصم',
    ],
    runs: 'مسير الرواتب الشهري',
    accounting: ['مراجعة الرواتب', 'الضرائب والتأمينات'],
    signOut: 'خروج',
    missing: 'الصفحة غير موجودة',
    start: 'الذهاب إلى صفحة البداية',
  },
};
type Lang = keyof typeof words;

async function signIn(page: Page, email: string, path: string) {
  watchApi(page);
  await page.goto(path);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await expect(page.getByLabel('Email')).toHaveCount(0);
}

const sessions = new Map<string, Cookie[]>();
/**
 * Opens `path` signed in as `email`, signing in once per account for this file (the API allows 10
 * sign-ins a minute). Tests that sign out or renew the session use `signIn` instead, since either
 * would end the shared one.
 */
async function openAs(page: Page, email: string, path: string) {
  watchApi(page);
  const saved = sessions.get(email);
  if (saved) await page.context().addCookies(saved);
  else {
    await signIn(page, email, '/en');
    sessions.set(email, await page.context().cookies());
  }
  await page.goto(path);
}

const drawer = (page: Page, lang: Lang) => page.getByRole('dialog', { name: words[lang].menu });
async function openMenu(page: Page, lang: Lang) {
  await page.getByRole('button', { name: words[lang].open }).click();
  await expect(drawer(page, lang)).toBeVisible();
}
const overflows = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

test('payroll-only operator at / lands on Monthly payroll, on signing in and when already signed in', async ({
  page,
}) => {
  await signIn(page, PAYROLL_ONLY, '/');
  await expect(page).toHaveURL('/en/payroll/runs');
  await expect(page.getByRole('heading', { name: 'Monthly payroll', level: 1 })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL('/en/payroll/runs');
  await expect(page.getByRole('heading', { name: 'Monthly payroll', level: 1 })).toBeVisible();
});

test('no-grant operator at / sees the no-access page and can sign out', async ({ page }) => {
  await signIn(page, NO_GRANT, '/');
  await expect(
    page.getByRole('heading', { name: 'You do not have access yet', level: 1 }),
  ).toBeVisible();
  await apiQuiet(page);
  await expect(page).toHaveURL('/en');
  await expect(page.getByRole('link')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Email')).toBeVisible();
});

test('every way in opens the area asked for, else the first the operator may use, in the address language', async ({
  page,
}) => {
  for (const [path, home] of [
    ['/en', '/en/hr/employees'],
    ['/ar', '/ar/hr/employees'],
    ['/en/hr', '/en/hr/employees'],
    ['/ar/payroll', '/ar/payroll/runs'],
  ]) {
    await openAs(page, DEMO, path);
    await expect(page).toHaveURL(home);
  }
});

test('a refused page is a card with the way to the operator’s own area', async ({ page }) => {
  await openAs(page, PAYROLL_ONLY, '/en/hr/departments');
  await expect(
    page.getByRole('heading', { name: 'You cannot open this page', level: 1 }),
  ).toBeVisible();
  await expect(page.locator('main [role="alert"]')).toHaveText('HR access required.');
  await page.getByRole('link', { name: 'Go to Monthly payroll' }).click();
  await expect(page).toHaveURL('/en/payroll/runs');
});

for (const lang of ['en', 'ar'] as const) {
  const w = words[lang];

  test(`HR and payroll operator reaches payroll from HR on a 375 px screen (${lang})`, async ({
    page,
  }, info) => {
    await page.setViewportSize(PHONE);
    await openAs(page, DEMO, `/${lang}/hr/employees`);
    await expect(page.getByRole('heading', { name: w.employees, level: 1 })).toBeVisible();
    await expect(page.locator('aside')).toBeHidden();
    await openMenu(page, lang);
    const menu = drawer(page, lang);
    await expect(menu.getByRole('link')).toHaveText([
      w.employees,
      w.departments,
      ...w.hrRecords,
      w.runs,
      w.types,
      ...w.accounting,
    ]);
    await expect(menu.getByRole('link', { name: w.employees })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(menu).toContainText('HR Demo');
    await expect(menu.getByRole('button', { name: w.signOut })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`drawer-${lang}.jpg`) });
    await menu.getByRole('link', { name: w.runs }).click();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(`/${lang}/payroll/runs`);
    await expect(page.getByRole('heading', { name: w.runs, level: 1 })).toBeVisible();
    expect(await overflows(page)).toBe(false);
  });

  test(`an unknown address shows the branded page in its own language (${lang})`, async ({
    page,
  }, info) => {
    for (const path of [`/${lang}/nope`, `/${lang}/hr/nope/deeper`]) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: w.missing, level: 1 })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('img', { name: 'Cottonil' })).toBeVisible();
      await expect(page).toHaveTitle('Cottonil · ' + w.missing);
    }
    await page.screenshot({ path: info.outputPath(`not-found-${lang}.jpg`) });
    await page.getByRole('link', { name: w.start }).click();
    await expect(page).toHaveURL('/' + lang);
  });
}

test('payroll-only drawer lists no HR links', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openAs(page, PAYROLL_ONLY, '/en/payroll/runs');
  await openMenu(page, 'en');
  const menu = drawer(page, 'en');
  await expect(menu.getByRole('link')).toHaveText(['Monthly payroll', 'Additions & deductions']);
  await expect(menu).not.toContainText('Human resources');
});

test('Escape closes the drawer and focus returns to the menu button', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openAs(page, DEMO, '/en/hr/employees');
  const button = page.getByRole('button', { name: 'Open menu' });
  const menu = drawer(page, 'en');
  await openMenu(page, 'en');
  // Focus goes round inside the open drawer: past its last control and back before its first.
  for (const key of ['Tab', 'Shift+Tab'])
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(key);
      await expect(menu.locator(':focus')).toHaveCount(1);
    }
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
});

test('the backdrop, the close button and Back each close the drawer', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await openAs(page, DEMO, '/en/hr/employees');
  const button = page.getByRole('button', { name: 'Open menu' });
  const menu = drawer(page, 'en');
  await openMenu(page, 'en');
  await page.mouse.click(PHONE.width - 15, 400);
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  await openMenu(page, 'en');
  await menu.getByRole('button', { name: 'Close menu' }).click();
  await expect(menu).toBeHidden();
  await openMenu(page, 'en');
  await menu.getByRole('link', { name: 'Departments' }).click();
  await expect(page.getByRole('heading', { name: 'Departments', level: 1 })).toBeVisible();
  await openMenu(page, 'en');
  await page.goBack();
  await expect(page).toHaveURL('/en/hr/employees');
  await expect(menu).toBeHidden();
});

test('a tablet shows an icon rail whose links keep their names', async ({ page }, info) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openAs(page, DEMO, '/en/hr/employees');
  const rail = page.locator('aside');
  await expect(rail).toBeVisible();
  expect((await rail.boundingBox())!.width).toBeLessThan(90);
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeHidden();
  for (const name of ['Employees', 'Departments', 'Monthly payroll', 'Additions & deductions'])
    await expect(rail.getByRole('link', { name })).toBeVisible();
  await page.screenshot({ path: info.outputPath('rail.jpg') });
  await rail.getByRole('link', { name: 'Monthly payroll' }).click();
  await expect(page).toHaveURL('/en/payroll/runs');
  await expect(rail.getByRole('link', { name: 'Monthly payroll' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(await overflows(page)).toBe(false);
});

test('a menu group folds away, stays folded after a reload, and the rail still shows its pages', async ({
  page,
}) => {
  await openAs(page, DEMO, '/en/hr/employees');
  const menu = page.locator('aside');
  const head = menu.getByRole('button', { name: 'Payroll' });
  const link = menu.getByRole('link', { name: 'Monthly payroll' });
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(link).toBeHidden();
  await expect(menu.getByRole('link', { name: 'Employees' })).toBeVisible();
  await page.reload();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(link).toBeHidden();
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(link).toBeVisible();
  await page.setViewportSize(PHONE);
  await openMenu(page, 'en');
  const inDrawer = drawer(page, 'en');
  await expect(inDrawer.getByRole('link', { name: 'Monthly payroll' })).toBeHidden();
  await inDrawer.getByRole('button', { name: 'Payroll' }).click();
  await expect(inDrawer.getByRole('link', { name: 'Monthly payroll' })).toBeVisible();
});

test('choosing Arabic then opening / stays Arabic', async ({ page }) => {
  await openAs(page, DEMO, '/en/hr/employees');
  await page.getByRole('button', { name: 'ع', exact: true }).click();
  await expect(page).toHaveURL('/ar/hr/employees');
  await page.goto('/');
  await expect(page).toHaveURL('/ar/hr/employees');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  // An address without a language takes the chosen one too, known or not.
  await page.goto('/payroll/runs');
  await expect(page).toHaveURL('/ar/payroll/runs');
  await page.goto('/nope');
  await expect(page).toHaveURL('/ar/nope');
  await expect(page.getByRole('heading', { name: 'الصفحة غير موجودة', level: 1 })).toBeVisible();
  // The not-found page's own switch changes the choice.
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page).toHaveURL('/en/nope');
  await page.goto('/');
  await expect(page).toHaveURL('/en/hr/employees');
});

test('tab titles follow the page and its language, also when switched in place', async ({
  page,
}) => {
  await openAs(page, DEMO, '/ar/hr/departments');
  await expect(page).toHaveTitle('Cottonil · الأقسام');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page).toHaveTitle('Cottonil · Departments');
  await page.locator('aside').getByRole('link', { name: 'Monthly payroll' }).click();
  await expect(page).toHaveTitle('Cottonil · Monthly payroll');
  await page.goto('/en/hr/employees/new');
  await expect(page).toHaveTitle('Cottonil · New hire');
});

test('a page that crashes says so inside the shell, and Try again recovers', async ({ page }) => {
  const id = randomUUID();
  let broken = true;
  await openAs(page, DEMO, '/ar/hr/employees');
  await page.route('**/api/v1/hr/employees/' + id, (route) => {
    const data = broken
      ? { id, department: null }
      : {
          id,
          code: 'EMP-0000',
          fullName: 'Recovered Sample',
          department: { id: randomUUID(), name: 'الخياطة' },
          jobTitle: 'Operator',
          startDate: '2025-01-01',
          endDate: null,
          birthDate: '1996-02-03',
          nationalId: '00000000001234',
          age: 30,
          status: 'started',
          createdBy: 'HR Demo',
          createdAt: null,
          pay: {
            basicSalary: null,
            allowances: 0,
            insuranceStatus: 'NOT_INSURED',
            insuranceNumber: null,
            insuredWage: null,
            insuranceStartDate: null,
            levelId: null,
            fingerprintId: null,
          },
          level: null,
        };
    broken = false;
    return route.fulfill({ json: { success: true, statusCode: 200, data } });
  });
  await page.goto('/ar/hr/employees/' + id);
  await expect(page.getByRole('heading', { name: 'حدث خطأ ما', level: 1 })).toBeVisible();
  await expect(page.locator('aside').getByRole('link', { name: 'الموظفون' })).toBeVisible();
  await page.getByRole('button', { name: 'حاول مرة أخرى' }).click();
  await expect(page.getByRole('heading', { name: 'Recovered Sample', level: 1 })).toBeVisible();
});

test('pages reach the end of a wide screen and the attendance rule tables stay inside their cards', async ({
  page,
}) => {
  await openAs(page, DEMO, '/en/hr/pay-rules');
  await expect(page.getByRole('heading', { name: 'Attendance rules', level: 1 })).toBeVisible();
  const add = page.getByRole('button', { name: 'Add a band' });
  await expect(add).toHaveCount(3);
  // Two bands each: the first shows all three fields. Nothing is saved.
  for (const button of await add.all()) {
    await button.click();
    await button.click();
  }
  for (const width of [1024, 1453, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    const escaped = await page.locator('.prCard').evaluateAll((cards) =>
      cards.flatMap((card) => {
        const edge = card.getBoundingClientRect();
        return [...card.querySelectorAll('table, input, button')]
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return box.right > edge.right || box.left < edge.left;
          })
          .map((el) => el.outerHTML.slice(0, 80));
      }),
    );
    expect(escaped, `${width}px`).toEqual([]);
    expect(await overflows(page), `${width}px`).toBe(false);
    // Up to the space kept for the scrollbar.
    const gap = await page
      .locator('main')
      .evaluate((main) => window.innerWidth - main.getBoundingClientRect().right);
    expect(gap, `${width}px`).toBeLessThanOrEqual(16);
  }
});

test('Arabic phone: the drawer opens from the right, controls fit a finger and nothing overflows at 320 px', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/ar/hr/employees');
  await expect(page.getByLabel('كلمة المرور')).toBeVisible();
  expect(await overflows(page)).toBe(false);
  await page.screenshot({ path: info.outputPath('sign-in-ar-320.jpg') });

  await openAs(page, DEMO, '/ar/hr/employees');
  await expect(page.getByRole('heading', { name: 'الموظفون', level: 1 })).toBeVisible();
  expect(await overflows(page)).toBe(false);
  const small = (scope: string) =>
    page.locator(scope).evaluateAll((controls) =>
      controls
        .filter((el) => el.checkVisibility())
        .map((el) => ({ box: el.getBoundingClientRect(), html: el.outerHTML.slice(0, 80) }))
        .filter(({ box }) => box.width < 44 || box.height < 44)
        .map(({ html }) => html),
    );
  expect(await small('.top button')).toEqual([]);
  await openMenu(page, 'ar');
  const menu = drawer(page, 'ar');
  // The slide ends flush with the right edge.
  await expect
    .poll(async () => {
      const box = (await menu.boundingBox())!;
      return Math.round(box.x + box.width);
    })
    .toBe(320);
  expect(await small('[role="dialog"] :is(a, button)')).toEqual([]);
  await page.screenshot({ path: info.outputPath('drawer-ar-320.jpg') });
  await menu.getByRole('link', { name: 'مسير الرواتب الشهري' }).click();
  await expect(page).toHaveURL('/ar/payroll/runs');
  await expect(menu).toBeHidden();
});
