import { test, expect, type Browser, type Page } from '@playwright/test';
import { randomInt, randomUUID } from 'node:crypto';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';
import { departmentId } from './support/departments';
import { chooseType, payType, payTypes, type PayTypes } from './support/pay-types';

/*
 * Pay preview screen (Option B · Split Calculator). Scenarios: docs/specs/2026-12-17-payroll-
 * preview-scenarios.md (P5–P14 here, P1–P4 and the server halves of P11–P14 in
 * apps/api/test/hr.e2e.ts) and the Task 5 edge cases in docs/plans/2026-12-17-payroll-preview.md.
 * Employees and the additions / deductions types their lines choose (§4) are created through the
 * API inside each test with synthetic, uniquely tagged names. Runs in GitHub
 * Actions only (`pnpm smoke`); names with "Arabic phone" run in the phone-ar project.
 */

// Seeded by apps/api/prisma/seed.ts with the same DEMO_PASSWORD (set by `pnpm smoke`).
const DEMO = 'hr@cottonil.example',
  PAYROLL_ONLY = 'payroll@cottonil.example',
  HR_ONLY = 'hronly@cottonil.example';

const PREVIEW_API = '**/api/v1/hr/payroll/preview';

interface Adjustment {
  typeId: string;
  amount: number;
}
interface PreviewBody {
  employeeId: string;
  month: string;
  base: number;
  additions: Adjustment[];
  deductions: Adjustment[];
}
interface Hire {
  id: string;
  code: string;
  fullName: string;
}

const EN = {
  preview: 'Preview net pay',
  addAddition: 'Add addition',
  addDeduction: 'Add deduction',
  additionType: (n: number) => `Addition ${n} type`,
  additionAmount: (n: number) => `Addition ${n} amount`,
  deductionType: (n: number) => `Deduction ${n} type`,
  deductionAmount: (n: number) => `Deduction ${n} amount`,
  removeAddition: (n: number) => `Remove addition ${n}`,
  removeDeduction: (n: number) => `Remove deduction ${n}`,
  december2026: 'December 2026',
  previousYear: 'Previous year',
  nextYear: 'Next year',
  stale: 'Inputs changed — preview again to update.',
  invalid: "These amounts can't be previewed. Check the figures and try again.",
  notFound: 'This employee no longer exists.',
  forbidden: 'Payroll access is required to preview pay.',
  server: "The server couldn't preview this right now. Try again.",
  network: "Couldn't reach the server. Check your connection and preview again.",
  chooseEmployee: 'Choose an employee',
  chooseMonth: 'Choose a month',
  monthBeforeStart:
    'This employee had not started work by the end of this month. Choose a later month.',
  baseOutOfRange: 'Enter a base from 0.01 to 1,000,000.00.',
};
const AR: typeof EN = {
  preview: 'معاينة صافي الراتب',
  addAddition: 'أضف إضافة',
  addDeduction: 'أضف خصمًا',
  additionType: (n) => `نوع الإضافة ${n}`,
  additionAmount: (n) => `مبلغ الإضافة ${n}`,
  deductionType: (n) => `نوع الخصم ${n}`,
  deductionAmount: (n) => `مبلغ الخصم ${n}`,
  removeAddition: (n) => `حذف الإضافة ${n}`,
  removeDeduction: (n) => `حذف الخصم ${n}`,
  december2026: 'ديسمبر 2026',
  previousYear: 'السنة السابقة',
  nextYear: 'السنة التالية',
  stale: 'تغيرت المدخلات — أعد المعاينة للتحديث.',
  invalid: 'لا يمكن معاينة هذه المبالغ. راجع الأرقام وحاول مرة أخرى.',
  notFound: 'هذا الموظف لم يعد موجودًا.',
  forbidden: 'تتطلب معاينة الراتب صلاحيات الرواتب.',
  server: 'تعذرت المعاينة على الخادم الآن. حاول مرة أخرى.',
  network: 'تعذر الاتصال بالخادم. تحقق من الاتصال وأعد المعاينة.',
  chooseEmployee: 'اختر موظفًا',
  chooseMonth: 'اختر الشهر',
  monthBeforeStart: 'لم يكن هذا الموظف قد بدأ العمل حتى نهاية هذا الشهر. اختر شهرًا لاحقًا.',
  baseOutOfRange: 'أدخل راتبًا أساسيًا من 0.01 إلى 1,000,000.00.',
};

async function signIn(page: Page, email: string, path: string) {
  const ar = path.startsWith('/ar/');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill(email);
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email')).toHaveCount(0);
  await expect(page.locator('main')).toBeVisible();
}

/** A synthetic employee, created through the API as the signed-in demo operator. */
async function hire(page: Page, fullName: string): Promise<Hire> {
  const nationalId = '7' + String(randomInt(10 ** 12, 10 ** 13));
  const created = await page.request.post('/api/v1/hr/employees', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: {
      fullName,
      departmentId: await departmentId(page.request, 'Sewing'),
      jobTitle: 'Machinist',
      startDate: '2026-11-01',
      birthDate: '1990-01-01',
      nationalId,
      confirmed: true,
      scanIds: [],
    },
  });
  expect(created.status()).toBe(201);
  const { data } = (await created.json()) as { data: Hire };
  expect(data.code).toMatch(/^EMP-\d+$/);
  return data;
}

/** Creates an employee from a separate demo session, for tests signed in as someone else. */
async function hireAsDemo(browser: Browser, fullName: string): Promise<Hire> {
  const admin = await browser.newPage();
  await signIn(admin, DEMO, '/en/payroll/preview');
  const created = await hire(admin, fullName);
  await admin.close();
  return created;
}

/** Every pay preview request body the page sends, in order. */
function trackPreviews(page: Page): PreviewBody[] {
  const sent: PreviewBody[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/hr/payroll/preview')) {
      sent.push(request.postDataJSON() as PreviewBody);
    }
  });
  return sent;
}

/** Lets in-flight request events land before asserting that nothing more was sent. */
async function settle(page: Page) {
  await apiQuiet(page);
}

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

const employeeField = (page: Page) => page.locator('#pp-employee');
const monthField = (page: Page) => page.locator('#pp-month');
const baseField = (page: Page) => page.locator('#pp-base');

const figure = (page: Page, line: 'base' | 'additions' | 'deductions' | 'net') =>
  page.locator(`.ppSummary [data-line="${line}"] .money`);
const stale = (page: Page) => page.locator('.ppSummary .ppStale');
const formAlert = (page: Page) => page.locator('.ppSummary [role="alert"]');

/** The picker shows name and department, not the code; test names are unique. */
const optionFor = (page: Page, who: Hire) =>
  page.getByRole('option').filter({ hasText: who.fullName });

async function pickEmployee(page: Page, who: Hire, typed?: string) {
  const digits = who.code.replace(/\D/g, '');
  await employeeField(page).click();
  const lookup = page.waitForRequest(
    (r) =>
      r.url().includes('/api/v1/hr/payroll/employees') &&
      new URL(r.url()).searchParams.get('q') === digits,
  );
  await page.getByRole('combobox').fill(typed ?? digits);
  await lookup;
  await optionFor(page, who).click();
  await expect(employeeField(page)).toContainText(who.fullName);
}

/** Opens the month picker and walks its year to `year` before choosing the month. */
async function chooseMonth(page: Page, year: number, name: string, L = EN) {
  await monthField(page).click();
  const pop = page.locator('.mpPop');
  const shown = pop.locator('.mpYear');
  for (let i = 0; i < 200; i++) {
    const current = Number(await shown.textContent());
    if (current === year) break;
    await pop
      .getByRole('button', { name: current > year ? L.previousYear : L.nextYear, exact: true })
      .click();
    await expect(shown).not.toHaveText(String(current));
  }
  await pop.getByRole('button', { name: `${name} ${year}`, exact: true }).click();
  await expect(pop).toHaveCount(0);
}

/** The type picker of row `n` (its button reads "Addition 1 type: …"). */
const typeField = (page: Page, label: string) =>
  page.getByRole('button', { name: new RegExp('^' + label + ':') });

/** Adds a row, chooses its type (by the name in the screen's language) and types its amount. */
async function addRow(
  page: Page,
  kind: 'addition' | 'deduction',
  n: number,
  type: { nameEn: string; nameAr: string },
  amount: string,
  L = EN,
) {
  await page
    .getByRole('button', { name: kind === 'addition' ? L.addAddition : L.addDeduction })
    .click();
  const label = kind === 'addition' ? L.additionType(n) : L.deductionType(n);
  // A new row hands the keyboard to its type picker.
  await expect(typeField(page, label)).toBeFocused();
  await chooseType(page, label, L === AR ? type.nameAr : type.nameEn);
  if (amount)
    await page
      .getByLabel(kind === 'addition' ? L.additionAmount(n) : L.deductionAmount(n), {
        exact: true,
      })
      .fill(amount);
}

/** P5 inputs: E1, December 2026, base 8,000.00, +300.00 +200.00, −125.50. */
async function enterWorkedExample(page: Page, who: Hire, T: PayTypes) {
  await pickEmployee(page, who);
  await chooseMonth(page, 2026, 'December');
  await baseField(page).fill('8,000.00');
  await addRow(page, 'addition', 1, T.overtime, '300.00');
  await addRow(page, 'addition', 2, T.night, '200.00');
  await addRow(page, 'deduction', 1, T.uniform, '125.50');
}

async function pressPreview(page: Page, L = EN) {
  await page.getByRole('button', { name: L.preview, exact: true }).click();
}

async function expectWorkedResult(page: Page) {
  await expect(figure(page, 'base')).toHaveText('EGP 8,000.00');
  await expect(figure(page, 'additions')).toHaveText('EGP 500.00');
  await expect(figure(page, 'deductions')).toHaveText('EGP 125.50');
  await expect(figure(page, 'net')).toHaveText('EGP 8,374.50');
}

async function expectNoFigures(page: Page) {
  await expect(page.locator('.ppSummary .ppFigures .moneyNone')).toHaveCount(4);
  await expect(page.locator('.ppSummary .ppFigures .moneyFigure')).toHaveCount(0);
  // On a phone the sticky bar repeats the net: it must show no figure either.
  const bar = page.locator('.ppBar');
  if (await bar.isVisible()) {
    await expect(bar.locator('.ppNet .moneyNone')).toHaveCount(1);
    await expect(bar.locator('.ppNet .moneyFigure')).toHaveCount(0);
  }
}

/** The last figures stay on screen, dimmed, under the stale notice. */
async function expectWorkedResultStale(page: Page) {
  await expectWorkedResult(page);
  await expect(page.locator('.ppSummary .ppFigures')).toHaveAttribute('data-stale', 'true');
  await expect(stale(page)).toHaveText(EN.stale);
}

/**
 * Runtime guard (building-frontends guards.md): on the pay preview screen every visible control is
 * a 44px tap target. Run in the phone project.
 */
async function expectTapTargets(page: Page) {
  const small = await page.locator('section.pp').evaluate((root) => {
    const out: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>(
      'button, input, a[href], [role="combobox"]',
    )) {
      const box = el.getBoundingClientRect();
      if (!box.width || !el.checkVisibility()) continue;
      if (Math.round(box.height) < 44 || Math.round(box.width) < 44) {
        out.push(`${el.outerHTML.slice(0, 90)} — ${box.width}×${box.height}`);
      }
    }
    return out;
  });
  expect(small, 'controls under 44px on the phone').toEqual([]);
}

/**
 * Runtime guard (building-frontends guards.md): the cursor the browser shows — pointer on every
 * visible control, not-allowed on a disabled one.
 */
async function expectCursors(page: Page) {
  const wrong = await page.locator('section.pp').evaluate((root) => {
    const out: string[] = [];
    const controls = root.querySelectorAll<HTMLElement>(
      'button, a[href], [role="button"], [role="option"], [role="tab"]',
    );
    for (const el of controls) {
      if (!el.checkVisibility() || !el.getBoundingClientRect().width) continue;
      const want = el.matches(':disabled, [aria-disabled="true"]') ? 'not-allowed' : 'pointer';
      const { cursor } = getComputedStyle(el);
      if (cursor !== want) out.push(`${el.outerHTML.slice(0, 90)} — ${cursor}, want ${want}`);
    }
    return out;
  });
  expect(wrong, 'wrong cursors').toEqual([]);
}

async function dangerColor(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--danger)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
}

test('P5 worked example end to end in English: one request in piastres, server figures, clean URL', async ({
  page,
}, info) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `Mona Adel Farouk ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await expect(page.locator('.crumb')).toContainText('Payroll');
  await expect(page.locator('.crumb')).toContainText('Pay preview');
  await enterWorkedExample(page, e1, T);

  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/hr/payroll/preview') && r.request().method() === 'POST',
  );
  await pressPreview(page);
  const res = await response;
  expect(res.status()).toBe(200);
  expect((await res.json()).data).toMatchObject({
    employeeId: e1.id,
    month: '2026-12',
    currency: 'EGP',
    base: 800000,
    totalAdditions: 50000,
    totalDeductions: 12550,
    net: 837450,
  });
  await expectWorkedResult(page);
  await settle(page);
  expect(sent).toEqual([
    {
      employeeId: e1.id,
      month: '2026-12',
      base: 800000,
      additions: [
        { typeId: T.overtime.id, amount: 30000 },
        { typeId: T.night.id, amount: 20000 },
      ],
      deductions: [{ typeId: T.uniform.id, amount: 12550 }],
    },
  ]);
  await expect(page.locator('.ppSummary .ppSumFor')).toContainText(e1.fullName);
  await expect(page.locator('.ppSummary .ppSumFor')).toContainText('December 2026');
  await expect(stale(page)).toHaveCount(0);
  await expect(figure(page, 'net')).toHaveCSS('font-variant-numeric', /tabular-nums/);
  expect(new URL(page.url()).pathname).toBe('/en/payroll/preview');
  expect(new URL(page.url()).search).toBe('');
  await expectCursors(page);
  await page.screenshot({ path: info.outputPath('pay-preview-desktop-en.jpg'), fullPage: true });
});

test('P4 the picker searches the server as you type and ships no employee list', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const name = `Ahmed Picker ${randomUUID().slice(0, 8)}`;
  const who = await hire(page, name);
  await page.reload();
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
  // Nothing about employees is in the page until someone searches.
  expect(await page.content()).not.toContain(name);
  await employeeField(page).click();
  const fragment = name.split(' ').at(-1)!;
  const lookup = page.waitForRequest(
    (r) =>
      r.url().includes('/api/v1/hr/payroll/employees') &&
      new URL(r.url()).searchParams.get('q') === fragment,
  );
  await page.getByRole('combobox').fill(fragment);
  await lookup;
  const option = optionFor(page, who);
  await expect(option).toContainText(name);
  await expect(option).toContainText('Sewing');
  await page.getByRole('combobox').fill(`No such person ${randomUUID()}`);
  await expect(page.getByText('No employees found')).toBeVisible();
});

test('P4 the picker finds a name typed with Arabic letter variants, marks or without its space', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const tag = randomUUID().slice(0, 6);
  const name = `فاطمة عبد الرحمن ${tag}`;
  const who = await hire(page, name);
  await page.reload();
  await employeeField(page).click();
  for (const typed of [`فاطمه ${tag}`, `فَاطِمَة ${tag}`, `عبدالرحمن ${tag}`, `${tag} فاطمة`]) {
    await page.getByRole('combobox').fill(typed);
    await expect(optionFor(page, who)).toBeVisible();
  }
});

test('Picker with no employees at all says so and where they come from, apart from no matches', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  await page.route(
    (url) => url.pathname.endsWith('/api/v1/hr/payroll/employees'),
    (route) =>
      route.fulfill({
        json: {
          success: true,
          statusCode: 200,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: [],
          meta: { total: 0, page: 1, limit: 20, hasNextPage: false, hasPreviousPage: false },
        },
      }),
  );
  await employeeField(page).click();
  await expect(page.getByText('No employees yet')).toBeVisible();
  await expect(page.getByText('HR adds employees from New hire.')).toBeVisible();
  await expect(page.getByText('No employees found')).toHaveCount(0);
  await page.getByRole('combobox').fill('mona');
  await expect(page.getByText('No employees found')).toBeVisible();
  await expect(page.getByText('No employees yet')).toHaveCount(0);
});

test('Picker clicking a row from the previous search while a new search is loading does nothing, like Enter', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const who = await hire(page, `Picker Click ${randomUUID().slice(0, 6)}`);
  const digits = who.code.replace(/\D/g, '');
  await employeeField(page).click();
  const first = page.waitForRequest(
    (r) =>
      r.url().includes('/api/v1/hr/payroll/employees') &&
      new URL(r.url()).searchParams.get('q') === digits,
  );
  await page.getByRole('combobox').fill(digits);
  await first;
  const option = optionFor(page, who);
  await expect(option).toBeVisible();
  await expect(page.getByRole('listbox')).not.toHaveAttribute('aria-busy', 'true');

  // Hold the next search so the old rows stay on screen, dimmed, while it loads.
  const release = gate();
  const next = `No such person ${randomUUID().slice(0, 8)}`;
  await page.route(
    (url) =>
      url.pathname.endsWith('/api/v1/hr/payroll/employees') && url.searchParams.get('q') === next,
    async (route) => {
      await release.wait;
      await route.continue();
    },
  );
  const pending = page.waitForRequest((r) => new URL(r.url()).searchParams.get('q') === next);
  await page.getByRole('combobox').fill(next);
  await pending;
  await expect(page.getByRole('listbox')).toHaveAttribute('aria-busy', 'true');
  await option.click();
  await expect(page.getByRole('combobox')).toBeVisible();
  await expect(employeeField(page)).toContainText(EN.chooseEmployee);
  await expect(employeeField(page)).not.toContainText(who.fullName);
  release.open();
  await expect(page.getByText('No employees found')).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
});

test('S6 preview twice gives the same figures; removing every adjustment shows EGP 8,000.00 after Preview', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `S6 Twice ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);
  await pressPreview(page);
  await expect.poll(() => sent.length).toBe(2);
  await expectWorkedResult(page);
  expect(sent[1]).toEqual(sent[0]);

  await page.getByRole('button', { name: EN.removeDeduction(1) }).click();
  await page.getByRole('button', { name: EN.removeAddition(2) }).click();
  await page.getByRole('button', { name: EN.removeAddition(1) }).click();
  await expect(stale(page)).toHaveText(EN.stale);
  // The old figures stay, dimmed, until Preview — the browser never computes the base alone.
  await expect(figure(page, 'net')).toHaveText('EGP 8,374.50');
  await expect(page.locator('.ppSummary .ppFigures')).toHaveAttribute('data-stale', 'true');
  await pressPreview(page);
  await expect(figure(page, 'additions')).toHaveText('EGP 0.00');
  await expect(figure(page, 'deductions')).toHaveText('EGP 0.00');
  await expect(figure(page, 'net')).toHaveText('EGP 8,000.00');
  await expect(stale(page)).toHaveCount(0);
  expect(sent.at(-1)).toMatchObject({ base: 800000, additions: [], deductions: [] });
});

test('P6 any edit marks the result stale until Preview — base, row, add, remove, employee, month — and undo keeps it stale', async ({
  page,
}, info) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P6 Stale ${randomUUID().slice(0, 6)}`);
  const other = await hire(page, `P6 Other ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);
  await expect.poll(() => sent.length).toBe(1);

  // Uniform 125.50 → 125.00: stale at once, no request, never a browser-computed 8,375.00.
  await page.getByLabel(EN.deductionAmount(1), { exact: true }).fill('125.00');
  await expect(stale(page)).toHaveText(EN.stale);
  await expect(figure(page, 'net')).toHaveText('EGP 8,374.50');
  await page.screenshot({ path: info.outputPath('pay-preview-stale.jpg'), fullPage: true });
  await settle(page);
  expect(sent).toHaveLength(1);
  await pressPreview(page);
  await expect(figure(page, 'deductions')).toHaveText('EGP 125.00');
  await expect(figure(page, 'net')).toHaveText('EGP 8,375.00');
  await expect(stale(page)).toHaveCount(0);
  expect(sent.at(-1)!.deductions).toEqual([{ typeId: T.uniform.id, amount: 12500 }]);

  const edits: [string, () => Promise<void>][] = [
    ['base', () => baseField(page).fill('8,100.00')],
    ['row type', () => chooseType(page, EN.additionType(1), T.bonus.nameEn)],
    ['row amount', () => page.getByLabel(EN.additionAmount(2), { exact: true }).fill('201')],
    ['add row', () => page.getByRole('button', { name: EN.addDeduction }).click()],
    ['remove row', () => page.getByRole('button', { name: EN.removeDeduction(2) }).click()],
    ['employee', () => pickEmployee(page, other)],
    ['month', () => page.getByRole('button', { name: 'Next month' }).click()],
  ];
  for (const [what, edit] of edits) {
    await pressPreview(page);
    await expect(stale(page), `fresh before editing ${what}`).toHaveCount(0);
    const before = sent.length;
    await edit();
    await expect(stale(page), `stale after editing ${what}`).toHaveText(EN.stale);
    await settle(page);
    expect(sent, `no request after editing ${what}`).toHaveLength(before);
    if (what === 'add row') {
      // Complete the new row so the next Preview is valid; the following edit removes it.
      await chooseType(page, EN.deductionType(2), T.meal.nameEn);
      await page.getByLabel(EN.deductionAmount(2), { exact: true }).fill('10');
    }
  }

  // Undoing an edit back to the previewed values keeps the notice; only Preview clears it.
  await pressPreview(page);
  await expect(stale(page)).toHaveCount(0);
  const base = baseField(page);
  await base.fill('9,000.00');
  await base.fill('8,100.00');
  await expect(stale(page)).toHaveText(EN.stale);
});

test('Default 7 dashes before the first Preview, and an invalid row keeps the last result marked stale', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `D7 Dashes ${randomUUID().slice(0, 6)}`);
  await expectNoFigures(page);
  await expect(stale(page)).toHaveCount(0);
  await enterWorkedExample(page, e1, T);
  await expectNoFigures(page);
  await pressPreview(page);
  await expectWorkedResult(page);
  await page.getByLabel(EN.additionAmount(1), { exact: true }).fill('');
  await pressPreview(page);
  await expect(page.locator('.ppRow').first().locator('.ppErr')).toHaveText(
    'Enter an amount, like 300.00.',
  );
  await expect(stale(page)).toHaveText(EN.stale);
  await expect(figure(page, 'net')).toHaveText('EGP 8,374.50');
  await expect(formAlert(page)).toHaveCount(0);
});

test('P7 nothing survives a reload, leaving or switching language; no pay value in URL, storage or cookies; re-entry is not doubled', async ({
  page,
  context,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P7 Reload ${randomUUID().slice(0, 6)}`);
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);

  const expectEmpty = async () => {
    await expect(employeeField(page)).toContainText('Choose an employee');
    await expect(monthField(page)).toContainText('Choose a month');
    await expect(baseField(page)).toHaveValue('');
    await expect(page.locator('.ppRow')).toHaveCount(0);
    await expectNoFigures(page);
  };
  const expectNoLeak = async () => {
    const everything = await page.evaluate(() =>
      JSON.stringify([
        { ...localStorage },
        { ...sessionStorage },
        document.cookie,
        location.href,
        history.state,
      ]),
    );
    // Stored values name their user and company; the first company's id holds the digits 8000.
    const kept = everything.replace(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g, 'id');
    for (const value of ['8000', '8,000', '800000', '837450', '8,374', 'Overtime', 'Uniform']) {
      expect(kept).not.toContain(value);
    }
    const cookies = JSON.stringify(await context.cookies());
    for (const value of ['800000', '837450', 'Overtime', 'Uniform']) {
      expect(cookies).not.toContain(value);
    }
    // Requests to the API and the page's own address; `_rsc` and static assets carry no input.
    const inspected = [...urls.filter((u) => new URL(u).pathname.startsWith('/api/')), page.url()];
    const amounts = [
      '800000',
      '837450',
      '30000',
      '20000',
      '12550',
      '8,000.00',
      '8,374.50',
      '300.00',
      '200.00',
      '125.50',
    ];
    // Type names may be searched (the picker's lookup, like the employee picker's); the lines'
    // amounts never travel in a URL.
    for (const url of inspected) {
      // Whole tokens, so a UUID or a lookup's code digits never match by accident.
      const tokens = decodeURIComponent(url).split(/[^\w.,]+/);
      for (const value of amounts) {
        expect(tokens, url).not.toContain(value);
      }
    }
  };

  await expectNoLeak();
  await page.reload();
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
  await expectEmpty();
  await expectNoLeak();

  await enterWorkedExample(page, e1, T);
  await page.locator('aside').getByRole('link', { name: 'Employees' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  await page.locator('aside').getByRole('link', { name: 'Pay preview' }).click();
  await expect(page.getByRole('heading', { name: 'Net pay preview', level: 1 })).toBeVisible();
  await expectEmpty();

  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);
  await page.getByRole('button', { name: 'ع', exact: true }).click();
  await expect(page).toHaveURL(/\/ar\/payroll\/preview$/);
  await expect(employeeField(page)).toContainText(AR.chooseEmployee);
  await expect(monthField(page)).toContainText(AR.chooseMonth);
  await expect(baseField(page)).toHaveValue('');
  await expect(page.locator('.ppRow')).toHaveCount(0);
  await expectNoFigures(page);
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/payroll\/preview$/);

  // Re-entering the same inputs gives the same net — nothing is counted twice.
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expect(figure(page, 'net')).toHaveText('EGP 8,374.50');
  await expect(figure(page, 'net')).not.toHaveText('EGP 16,749.00');
  await expectNoLeak();
});

test('P8 S7 negative net shows EGP -0.01 in the danger tone, unrounded and unclamped', async ({
  page,
}, info) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P8 Negative ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  await baseField(page).fill('100.00');
  await addRow(page, 'deduction', 1, T.advance, '100.00');
  await addRow(page, 'deduction', 2, T.rounding, '0.01');
  await pressPreview(page);
  await expect(figure(page, 'deductions')).toHaveText('EGP 100.01');
  await expect(figure(page, 'net')).toHaveText('EGP -0.01');
  await expect(figure(page, 'net')).toHaveAttribute('data-tone', 'danger');
  await expect(figure(page, 'net')).toHaveCSS('color', await dangerColor(page));
  expect(sent.at(-1)).toMatchObject({
    base: 10000,
    deductions: [
      { typeId: T.advance.id, amount: 10000 },
      { typeId: T.rounding.id, amount: 1 },
    ],
  });
  await page.screenshot({ path: info.outputPath('pay-preview-negative.jpg'), fullPage: true });
});

test('P11 a row without a type shows an inline error, focuses its picker and sends nothing; a chosen type is sent by id', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P11 Types ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  await baseField(page).fill('8,000.00');
  await page.getByRole('button', { name: EN.addAddition }).click();
  await page.getByLabel(EN.additionAmount(1), { exact: true }).fill('50.00');
  await pressPreview(page);
  const row = page.locator('.ppRow').first();
  await expect(row.locator('.ppErr')).toHaveText('Choose a type, like Overtime.');
  await expect(typeField(page, EN.additionType(1))).toBeFocused();
  await expect(row.locator('.ppRowType')).toHaveAttribute('data-invalid', 'true');
  // A row problem is shown on the row, never as the form-level message.
  await expect(formAlert(page)).toHaveCount(0);
  await settle(page);
  expect(sent).toHaveLength(0);

  // The picker offers additions only: a deduction type is not found there.
  await typeField(page, EN.additionType(1)).click();
  const list = page.getByRole('listbox', { name: EN.additionType(1) });
  await page.getByRole('combobox', { name: EN.additionType(1) }).fill(T.uniform.nameEn);
  await expect(list).not.toHaveAttribute('aria-busy', 'true');
  await expect(list).toContainText('No addition types found');
  await page.keyboard.press('Escape');

  await chooseType(page, EN.additionType(1), T.overtime.nameEn);
  await expect(row.locator('.ppErr')).toHaveCount(0);
  await pressPreview(page);
  await expect(figure(page, 'net')).toHaveText('EGP 8,050.00');
  expect(sent).toHaveLength(1);
  expect(sent[0]!.additions).toEqual([{ typeId: T.overtime.id, amount: 5000 }]);
});

test('P12 empty, negative and three-decimal amounts never reach the server; 0 and 0.00 are accepted', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P12 Amounts ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');

  // Empty base: an inline error on the base, no request.
  await pressPreview(page);
  await expect(page.locator('#pp-base-error')).toHaveText('Enter the base salary, like 8,000.00.');
  await expect(baseField(page)).toBeFocused();

  const base = baseField(page);
  // Typed: a minus is dropped as typed, a third decimal is refused.
  await base.pressSequentially('-8000.005');
  await expect(base).toHaveValue('8,000.00');
  // Pasted: text holding a minus, or a third decimal, is refused whole.
  await base.fill('');
  await base.fill('-5');
  await expect(base).toHaveValue('');
  await base.fill('12.345');
  await expect(base).toHaveValue('');
  await base.fill('8,000.00');

  await addRow(page, 'deduction', 1, T.fine, '');
  const amount = page.getByLabel(EN.deductionAmount(1), { exact: true });
  await amount.pressSequentially('12.345');
  await expect(amount).toHaveValue('12.34');
  await amount.fill('');
  await amount.fill('12.345');
  await expect(amount).toHaveValue('');
  await amount.fill('-5');
  await expect(amount).toHaveValue('');
  await pressPreview(page);
  await expect(page.locator('.ppRow').first().locator('.ppErr')).toHaveText(
    'Enter an amount, like 300.00.',
  );
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  await settle(page);
  expect(sent).toHaveLength(0);

  await amount.fill('0');
  await addRow(page, 'addition', 1, T.bonus, '0.00');
  await pressPreview(page);
  await expect(figure(page, 'net')).toHaveText('EGP 8,000.00');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    base: 800000,
    additions: [{ typeId: T.bonus.id, amount: 0 }],
    deductions: [{ typeId: T.fine.id, amount: 0 }],
  });
});

test('P12 100 additions are accepted and a 101st cannot be added; deductions are limited separately', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P12 Rows ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  await baseField(page).fill('8,000.00');
  const add = page.getByRole('button', { name: EN.addAddition });
  for (let n = 1; n <= 100; n++) {
    await add.click();
    // One type on every line: a type may be used more than once (§4).
    await chooseType(page, EN.additionType(n), T.overtime.nameEn);
    await page.getByLabel(EN.additionAmount(n), { exact: true }).fill('1');
  }
  await expect(page.locator('[data-row="additions"]')).toHaveCount(100);
  await expect(add).toBeDisabled();
  await expect(page.getByText('Up to 100 rows.')).toBeVisible();
  await expect(page.locator('.ppAdditions .ppCountAll')).toHaveText('100/100');
  await expectCursors(page);
  await add.click({ force: true });
  await expect(page.locator('[data-row="additions"]')).toHaveCount(100);
  await expect(page.getByRole('button', { name: EN.addDeduction })).toBeEnabled();

  await pressPreview(page);
  await expect(figure(page, 'additions')).toHaveText('EGP 100.00');
  await expect(figure(page, 'net')).toHaveText('EGP 8,100.00');
  expect(sent).toHaveLength(1);
  expect(sent[0]!.additions).toHaveLength(100);
});

test('P12 100 deductions are accepted and a 101st cannot be added', async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P12 Deductions ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  await baseField(page).fill('8,000.00');
  const add = page.getByRole('button', { name: EN.addDeduction });
  for (let n = 1; n <= 100; n++) {
    await add.click();
    await chooseType(page, EN.deductionType(n), T.uniform.nameEn);
    await page.getByLabel(EN.deductionAmount(n), { exact: true }).fill('1');
  }
  await expect(page.locator('[data-row="deductions"]')).toHaveCount(100);
  await expect(add).toBeDisabled();
  await expect(page.getByText('Up to 100 rows.')).toBeVisible();
  await expect(page.locator('.ppDeductions .ppCountAll')).toHaveText('100/100');
  await add.click({ force: true });
  await expect(page.locator('[data-row="deductions"]')).toHaveCount(100);
  await expect(page.getByRole('button', { name: EN.addAddition })).toBeEnabled();

  await pressPreview(page);
  await expect(figure(page, 'deductions')).toHaveText('EGP 100.00');
  await expect(figure(page, 'net')).toHaveText('EGP 7,900.00');
  expect(sent).toHaveLength(1);
  expect(sent[0]!.deductions).toHaveLength(100);
});

test('P13 the largest safe net previews exactly; +0.01 gives one form message and no figures; …409.92 is refused in the browser', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P13 Largest ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  const base = baseField(page);
  // The base stops at 1,000,000.00 (§3), so an addition carries the net to the largest safe figure.
  await base.fill('1,000,000.00');
  await addRow(page, 'addition', 1, T.overtime, '90,071,991,547,409.91');
  await pressPreview(page);
  await expect(figure(page, 'net')).toHaveText('EGP 90,071,992,547,409.91');
  await expect(figure(page, 'base')).toHaveText('EGP 1,000,000.00');
  expect(sent.at(-1)).toMatchObject({
    base: 100_000_000,
    additions: [{ typeId: T.overtime.id, amount: 9007199154740991 }],
  });
  const overflow = await page.evaluate(() => {
    const summary = document.querySelector('.ppSummary')!;
    return summary.scrollWidth > summary.clientWidth;
  });
  expect(overflow).toBe(false);

  await addRow(page, 'addition', 2, T.bonus, '0.01');
  const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/hr/payroll/preview'));
  await pressPreview(page);
  expect((await response).status()).toBe(400);
  await expect(formAlert(page)).toHaveText(EN.invalid);
  await expectNoFigures(page);
  await expect(page.locator('.ppRow .ppErr')).toHaveCount(0);
  await expect(stale(page)).toHaveCount(0);

  // One piastre above the limit is refused in the browser: pasted whole, or as the last key.
  await page.getByRole('button', { name: EN.removeAddition(2) }).click();
  await page.getByRole('button', { name: EN.removeAddition(1) }).click();
  const before = sent.length;
  await base.fill('');
  await base.fill('90,071,992,547,409.92');
  await expect(base).toHaveValue('');
  await base.pressSequentially('90071992547409.92');
  await expect(base).toHaveValue('90,071,992,547,409.9');
  await base.fill('');
  await pressPreview(page);
  await expect(page.locator('#pp-base-error')).toBeVisible();
  await settle(page);
  expect(sent).toHaveLength(before);

  // The same piastre over the limit in a deduction row: the field doesn't take it, nothing is sent.
  await base.fill('8,000.00');
  await addRow(page, 'deduction', 1, T.fine, '');
  const amount = page.getByLabel(EN.deductionAmount(1), { exact: true });
  await amount.fill('90,071,992,547,409.92');
  await expect(amount).toHaveValue('');
  await pressPreview(page);
  await expect(page.locator('.ppRow').first().locator('.ppErr')).toHaveText(
    'Enter an amount, like 300.00.',
  );
  await settle(page);
  expect(sent).toHaveLength(before);
});

test('P14 an employee who no longer exists shows "This employee no longer exists." with no figures', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P14 Gone ${randomUUID().slice(0, 6)}`);
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);
  // The chosen employee disappears between picking and previewing: the real API answers 404.
  await page.route(PREVIEW_API, async (route) => {
    const body = route.request().postDataJSON() as PreviewBody;
    await route.continue({ postData: JSON.stringify({ ...body, employeeId: randomUUID() }) });
  });
  const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/hr/payroll/preview'));
  await pressPreview(page);
  expect((await response).status()).toBe(404);
  await expect(formAlert(page)).toHaveText('This employee no longer exists.');
  await expectNoFigures(page);
});

test('P14 payroll-only operator completes the worked example through the picker', async ({
  page,
  browser,
}) => {
  const e1 = await hireAsDemo(browser, `P14 Payroll ${randomUUID().slice(0, 6)}`);
  await signIn(page, PAYROLL_ONLY, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  await expect(page.locator('aside').getByRole('link', { name: 'Pay preview' })).toBeVisible();
  await expect(page.locator('aside').getByRole('link', { name: 'Employees' })).toHaveCount(0);
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);
});

test('S1 a 403 from Preview shows the access message and no figures; HR-only is refused by the API', async ({
  page,
  browser,
}) => {
  const e1 = await hireAsDemo(browser, `S1 Forbidden ${randomUUID().slice(0, 6)}`);
  const hrOnly = await browser.newPage();
  await signIn(hrOnly, HR_ONLY, '/en/payroll/preview');
  await expect(hrOnly.locator('main [role="alert"]')).toHaveText('Payroll access required.');
  const refused = await hrOnly.request.post('/api/v1/hr/payroll/preview', {
    data: { employeeId: e1.id, month: '2026-12', base: 800000, additions: [], deductions: [] },
  });
  expect(refused.status()).toBe(403);
  expect(await refused.text()).not.toContain('800000');
  await hrOnly.close();

  // The grant is withdrawn while the screen is open: the server's 403 hides every figure.
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);
  await page.route(PREVIEW_API, (route) =>
    route.fulfill({ status: 403, json: { success: false, statusCode: 403, error: 'FORBIDDEN' } }),
  );
  await pressPreview(page);
  await expect(formAlert(page)).toHaveText('Payroll access is required to preview pay.');
  await expectNoFigures(page);
});

test('Default 6 a comma typed as a decimal mark is refused, never regrouped: 125,5 sends exactly what is shown', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `D6 Comma ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  await baseField(page).fill('8,000.00');
  await addRow(page, 'deduction', 1, T.uniform, '');
  const amount = page.getByLabel(EN.deductionAmount(1), { exact: true });
  // The comma is refused as typed; the 5 that follows is just the next digit, grouped as usual.
  await amount.pressSequentially('125,5');
  await expect(amount).toHaveValue('1,255');
  // The refused comma is explained, so 1,255 is never a silent surprise.
  await expect(
    page.getByRole('status').filter({ hasText: 'use a dot for decimals' }),
  ).toBeVisible();
  await amount.blur();
  await expect(page.getByRole('status').filter({ hasText: 'use a dot for decimals' })).toHaveCount(
    0,
  );
  await expect(amount).toHaveValue('1,255.00');
  // Pasted whole, a decimal comma is refused and the field keeps what it had.
  await amount.fill('8.000,00');
  await expect(amount).toHaveValue('1,255.00');
  await amount.fill('1,50');
  await expect(amount).toHaveValue('1,255.00');
  await pressPreview(page);
  await expect(figure(page, 'deductions')).toHaveText('EGP 1,255.00');
  await expect(figure(page, 'net')).toHaveText('EGP 6,745.00');
  await settle(page);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.deductions).toEqual([{ typeId: T.uniform.id, amount: 125500 }]);
});

test('Default 14 an error that returns after the inputs changed shows no message and keeps the old figures stale', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `D14 Late ${randomUUID().slice(0, 6)}`);
  const other = await hire(page, `D14 Other ${randomUUID().slice(0, 6)}`);
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);

  // The 404 is delayed until the employee has been switched while the request is out.
  const release = gate();
  await page.route(PREVIEW_API, async (route) => {
    await release.wait;
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.fulfill({
      status: 404,
      json: { success: false, statusCode: 404, error: 'NOT_FOUND' },
    });
  });
  const answered = page.waitForResponse((r) => r.url().endsWith('/api/v1/hr/payroll/preview'));
  await pressPreview(page);
  await expect(page.locator('section.pp')).toHaveAttribute('aria-busy', 'true');
  await pickEmployee(page, other);
  release.open();
  expect((await answered).status()).toBe(404);
  await expect(page.locator('section.pp')).toHaveAttribute('aria-busy', 'false');
  await settle(page);
  await expect(page.getByText(EN.notFound)).toHaveCount(0);
  await expect(formAlert(page)).toHaveCount(0);
  await expectWorkedResultStale(page);
});

test('Default 14 a 500 or 429 shows the server message and a dropped connection the network message; both keep the old figures stale', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `D14 Server ${randomUUID().slice(0, 6)}`);
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);

  for (const status of [500, 429]) {
    await page.route(PREVIEW_API, (route) =>
      route.fulfill({ status, json: { success: false, statusCode: status, error: 'UNAVAILABLE' } }),
    );
    await pressPreview(page);
    await expect(formAlert(page), `status ${status}`).toHaveText(EN.server);
    await expectWorkedResultStale(page);
    await page.unroute(PREVIEW_API);
  }

  await page.route(PREVIEW_API, (route) => route.abort('internetdisconnected'));
  await pressPreview(page);
  await expect(formAlert(page)).toHaveText(EN.network);
  await expectWorkedResultStale(page);
  await page.unroute(PREVIEW_API);

  // Once the server answers again, Preview clears the message and the stale notice.
  await pressPreview(page);
  await expectWorkedResult(page);
  await expect(formAlert(page)).toHaveCount(0);
  await expect(stale(page)).toHaveCount(0);
});

test('Default 9 Default 14 Arabic wording: a 404 and a 403 from Preview show their Arabic messages with no figures', async ({
  page,
}) => {
  await signIn(page, DEMO, '/ar/payroll/preview');
  const e1 = await hire(page, `D9 Arabic ${randomUUID().slice(0, 6)}`);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'ديسمبر', AR);
  await baseField(page).fill('8,000.00');
  await pressPreview(page, AR);
  await expect(figure(page, 'net')).toHaveText('8,000.00 ج.م');

  for (const [status, error, text] of [
    [404, 'NOT_FOUND', AR.notFound],
    [403, 'FORBIDDEN', AR.forbidden],
  ] as const) {
    await page.route(PREVIEW_API, (route) =>
      route.fulfill({ status, json: { success: false, statusCode: status, error } }),
    );
    await pressPreview(page, AR);
    await expect(formAlert(page), `status ${status}`).toHaveText(text);
    await expectNoFigures(page);
    await page.unroute(PREVIEW_API);
  }
});

test('Double-clicking Preview sends exactly one request and shows the busy state', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `Double ${randomUUID().slice(0, 6)}`);
  await enterWorkedExample(page, e1, T);
  const release = gate();
  let calls = 0;
  await page.route(PREVIEW_API, async (route) => {
    calls += 1;
    await release.wait;
    await route.continue();
  });
  await page.getByRole('button', { name: EN.preview, exact: true }).dblclick();
  const go = page.locator('.ppSummary .ppGo');
  await expect(go).toBeDisabled();
  await expect(go).toHaveText('Previewing…');
  await expect(page.locator('section.pp')).toHaveAttribute('aria-busy', 'true');
  await expectCursors(page);
  await go.click({ force: true });
  await page.keyboard.press('Enter');
  release.open();
  await expectWorkedResult(page);
  await expect(page.locator('section.pp')).toHaveAttribute('aria-busy', 'false');
  await settle(page);
  expect(calls).toBe(1);
});

test('Default 11 a 401 refreshes once and keeps the inputs; a failed refresh shows sign-in and the inputs are gone', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `Refresh ${randomUUID().slice(0, 6)}`);
  await enterWorkedExample(page, e1, T);

  let refreshes = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/api/v1/auth/refresh')) refreshes += 1;
  });
  let expired = true;
  await page.route(PREVIEW_API, async (route) => {
    if (expired) {
      expired = false;
      await route.fulfill({ status: 401, json: { success: false, error: 'SESSION_REQUIRED' } });
    } else {
      await route.continue();
    }
  });
  const refresh = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/refresh'));
  await pressPreview(page);
  expect((await refresh).status()).toBe(200);
  await expectWorkedResult(page);
  await expect(baseField(page)).toHaveValue('8,000.00');
  await expect(typeField(page, EN.deductionType(1))).toContainText(T.uniform.nameEn);
  await settle(page);
  expect(refreshes, 'one refresh for the one 401').toBe(1);
  await page.unroute(PREVIEW_API);

  await page.route(PREVIEW_API, (route) =>
    route.fulfill({ status: 401, json: { success: false, error: 'SESSION_REQUIRED' } }),
  );
  await page.route('**/api/v1/auth/refresh', (route) =>
    route.fulfill({ status: 401, json: { success: false, error: 'SESSION_REQUIRED' } }),
  );
  await pressPreview(page);
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByLabel('Email').fill(DEMO);
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await expect(page.getByRole('heading', { name: 'Net pay preview', level: 1 })).toBeVisible();
  await expect(baseField(page)).toHaveValue('');
  await expect(page.locator('.ppRow')).toHaveCount(0);
  await expectNoFigures(page);
});

test('P10 typed Arabic-Indic digits group live, and Backspace after the second comma of 1,000,000 leaves 100,000', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const base = baseField(page);
  await base.pressSequentially('١٠٠٠٠٠٠');
  await expect(base).toHaveValue('1,000,000');
  await base.press('End');
  await base.press('ArrowLeft');
  await base.press('ArrowLeft');
  await base.press('ArrowLeft');
  await base.press('Backspace');
  await expect(base).toHaveValue('100,000');
  // Persian digits, `٬` grouping and `٫` as the decimal point read as Western; blur completes.
  await base.fill('');
  await base.pressSequentially('۸٬۰۰۰٫۵');
  await expect(base).toHaveValue('8,000.5');
  await base.blur();
  await expect(base).toHaveValue('8,000.50');
});

test('P9 Arabic desktop in dark mode shows figures with Western digits only', async ({ page }) => {
  await signIn(page, DEMO, '/ar/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P9 Dark ${randomUUID().slice(0, 6)}`);
  await page.getByRole('button', { name: 'التبديل إلى الوضع الداكن' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'ديسمبر', AR);
  await baseField(page).fill('8,000.00');
  await addRow(page, 'addition', 1, T.overtime, '300.00', AR);
  await addRow(page, 'addition', 2, T.night, '200.00', AR);
  await addRow(page, 'deduction', 1, T.uniform, '125.50', AR);
  await pressPreview(page, AR);
  await expect(figure(page, 'net')).toHaveText('8,374.50 ج.م');
  const text = await page.locator('.ppSummary').innerText();
  expect(text).not.toMatch(/[٠-٩۰-۹٫٬]/);
  await expect(figure(page, 'net')).toHaveAttribute('dir', 'ltr');
  await page.getByRole('button', { name: 'التبديل إلى الوضع الفاتح' }).click();
});

test('P9 P10 Arabic phone: Arabic-Indic entry, Western-digit ج.م figures, sticky net bar, negative and refused states', async ({
  page,
}, info) => {
  await signIn(page, DEMO, '/ar/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `مريم عادل حسن ${randomUUID().slice(0, 4)}`);
  const sent = trackPreviews(page);
  const arabicDigits = e1.code
    .replace(/\D/g, '')
    .replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
  await pickEmployee(page, e1, arabicDigits);
  await chooseMonth(page, 2026, 'ديسمبر', AR);
  const base = baseField(page);
  // The month picker hands focus back to its button as it closes; type only once the field has it.
  await base.click();
  await expect(base).toBeFocused();
  await base.pressSequentially('٨٠٠٠');
  await expect(base).toHaveValue('8,000');

  const typeRow = async (
    kind: 'addition' | 'deduction',
    n: number,
    type: { nameAr: string },
    digits: string,
  ) => {
    await page
      .getByRole('button', { name: kind === 'addition' ? AR.addAddition : AR.addDeduction })
      .click();
    await chooseType(
      page,
      kind === 'addition' ? AR.additionType(n) : AR.deductionType(n),
      type.nameAr,
    );
    const amount = page.getByLabel(
      kind === 'addition' ? AR.additionAmount(n) : AR.deductionAmount(n),
      { exact: true },
    );
    await amount.click();
    await expect(amount).toBeFocused();
    await amount.pressSequentially(digits);
  };
  await typeRow('addition', 1, T.overtime, '٣٠٠');
  await typeRow('addition', 2, T.night, '٢٠٠');
  await typeRow('deduction', 1, T.uniform, '١٢٥.٥٠');
  // Moving on to the next row completes the amount to two decimals.
  await expect(page.getByLabel(AR.additionAmount(1), { exact: true })).toHaveValue('300.00');
  await expect(page.getByLabel(AR.deductionAmount(1), { exact: true })).toHaveValue('125.50');

  const bar = page.locator('.ppBar');
  await expect(bar).toBeVisible();
  await expectTapTargets(page);
  await expect(bar.getByRole('button', { name: AR.preview })).toBeVisible();
  await expect(page.locator('.ppSummary .ppGo')).toBeHidden();
  await pressPreview(page, AR);
  await expect(figure(page, 'base')).toHaveText('8,000.00 ج.م');
  await expect(figure(page, 'additions')).toHaveText('500.00 ج.م');
  await expect(figure(page, 'deductions')).toHaveText('125.50 ج.م');
  await expect(figure(page, 'net')).toHaveText('8,374.50 ج.م');
  await expect(bar.locator('.money')).toHaveText('8,374.50 ج.م');
  expect(sent.at(-1)).toMatchObject({
    month: '2026-12',
    base: 800000,
    additions: [
      { typeId: T.overtime.id, amount: 30000 },
      { typeId: T.night.id, amount: 20000 },
    ],
    deductions: [{ typeId: T.uniform.id, amount: 12550 }],
  });
  expect(await page.locator('.ppSummary').innerText()).not.toMatch(/[٠-٩۰-۹٫٬]/);
  expect(await bar.innerText()).not.toMatch(/[٠-٩۰-۹٫٬]/);
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(await overflow()).toBe(false);
  // The bar stays on screen while the inputs scroll under it.
  await employeeField(page).scrollIntoViewIfNeeded();
  await expect(bar).toBeInViewport();
  await page.screenshot({ path: info.outputPath('pay-preview-ar-phone.jpg'), fullPage: true });

  await page.getByLabel(AR.deductionAmount(1), { exact: true }).fill('125.00');
  await expect(stale(page)).toHaveText(AR.stale);
  await expect(bar.locator('.ppBarNote')).toHaveText('تغيرت المدخلات');
  await page.screenshot({ path: info.outputPath('pay-preview-ar-phone-stale.jpg') });

  // Negative net: -0.01 ج.م, left to right, danger tone.
  await base.fill('100.00');
  await page.getByRole('button', { name: AR.removeAddition(2) }).click();
  await page.getByRole('button', { name: AR.removeAddition(1) }).click();
  await page.getByLabel(AR.deductionAmount(1), { exact: true }).fill('100.00');
  await typeRow('deduction', 2, T.rounding, '٠.٠١');
  await pressPreview(page, AR);
  await expect(figure(page, 'deductions')).toHaveText('100.01 ج.م');
  await expect(figure(page, 'net')).toHaveText('-0.01 ج.م');
  await expect(bar.locator('.money')).toHaveText('-0.01 ج.م');
  await expect(figure(page, 'net')).toHaveAttribute('dir', 'ltr');
  await expect(figure(page, 'net')).toHaveCSS('color', await dangerColor(page));
  expect(await overflow()).toBe(false);
  await page.screenshot({ path: info.outputPath('pay-preview-ar-phone-negative.jpg') });

  // Any 400 shows the one Arabic message and hides the figures.
  await page.route(PREVIEW_API, (route) =>
    route.fulfill({
      status: 400,
      json: { success: false, statusCode: 400, error: 'INVALID_INPUT' },
    }),
  );
  await pressPreview(page, AR);
  await expect(formAlert(page)).toHaveText(AR.invalid);
  await expectNoFigures(page);
  await expect(bar.locator('.moneyNone')).toHaveCount(1);
});

test('P13 Arabic phone: the largest safe net previews exactly in ج.م, the bar matches and nothing overflows', async ({
  page,
}) => {
  await signIn(page, DEMO, '/ar/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `P13 Arabic ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'ديسمبر', AR);
  await baseField(page).fill('1,000,000.00');
  await addRow(page, 'addition', 1, T.overtime, '90,071,991,547,409.91', AR);
  await pressPreview(page, AR);
  const largest = '90,071,992,547,409.91 ج.م';
  await expect(figure(page, 'base')).toHaveText('1,000,000.00 ج.م');
  await expect(figure(page, 'net')).toHaveText(largest);
  await expect(page.locator('.ppBar .ppNet .money')).toHaveText(largest);
  expect(sent.at(-1)).toMatchObject({
    base: 100_000_000,
    additions: [{ typeId: T.overtime.id, amount: 9007199154740991 }],
  });
  const overflow = await page.evaluate(() => {
    const summary = document.querySelector('.ppSummary')!;
    const bar = document.querySelector('.ppBar')!;
    return {
      page: document.documentElement.scrollWidth > window.innerWidth,
      summary: summary.scrollWidth > summary.clientWidth,
      bar: bar.scrollWidth > bar.clientWidth,
    };
  });
  expect(overflow).toEqual({ page: false, summary: false, bar: false });
});

test('§3 a month before the employee started is refused beside the month, without the start date; the start month previews', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  // Starts 2026-11-01.
  const e1 = await hire(page, `Early Month ${randomUUID().slice(0, 6)}`);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  await baseField(page).fill('8,000.00');
  await pressPreview(page);
  await expect(figure(page, 'net')).toHaveText('EGP 8,000.00');

  await chooseMonth(page, 2026, 'October');
  const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/hr/payroll/preview'));
  await pressPreview(page);
  const refused = await response;
  expect(refused.status()).toBe(400);
  expect((await refused.json()).error).toBe('MONTH_BEFORE_START');
  const error = page.locator('#pp-month-error');
  await expect(error).toHaveText(EN.monthBeforeStart);
  await expect(monthField(page)).toBeFocused();
  await expect(monthField(page)).toHaveAttribute('aria-describedby', 'pp-month-error');
  await expect(monthField(page)).toHaveCSS('border-top-color', await dangerColor(page));
  // It belongs to the month, so there is no form message, and no figures for a refused month.
  await expect(formAlert(page)).toHaveCount(0);
  await expectNoFigures(page);

  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(monthField(page)).toHaveAttribute('data-value', '2026-11');
  await expect(error).toHaveCount(0);
  await pressPreview(page);
  await expect(figure(page, 'net')).toHaveText('EGP 8,000.00');
});

test('§3 a base of 0 or above 1,000,000.00 is refused beside the field and never sent; 0.01 and the cap preview', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const e1 = await hire(page, `Base Range ${randomUUID().slice(0, 6)}`);
  const sent = trackPreviews(page);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'December');
  const base = baseField(page);
  for (const amount of ['0', '1,000,000.01']) {
    await base.fill(amount);
    await pressPreview(page);
    await expect(page.locator('#pp-base-error')).toHaveText(EN.baseOutOfRange);
    await expect(base).toBeFocused();
    await expect(base).toHaveAttribute('aria-invalid', 'true');
  }
  await settle(page);
  expect(sent).toHaveLength(0);
  for (const amount of ['0.01', '1,000,000.00']) {
    await base.fill(amount);
    await expect(page.locator('#pp-base-error')).toHaveCount(0);
    await pressPreview(page);
    await expect(figure(page, 'net')).toHaveText('EGP ' + amount);
  }
  expect(sent.map((body) => body.base)).toEqual([1, 100_000_000]);
});

test('§3 Arabic phone: the month and base messages read in Arabic beside their fields and nothing overflows', async ({
  page,
}, info) => {
  await signIn(page, DEMO, '/ar/payroll/preview');
  const e1 = await hire(page, `شهر مبكر ${randomUUID().slice(0, 6)}`);
  await pickEmployee(page, e1);
  await chooseMonth(page, 2026, 'أكتوبر', AR);
  await baseField(page).fill('0');
  await pressPreview(page, AR);
  await expect(page.locator('#pp-base-error')).toHaveText(AR.baseOutOfRange);
  await baseField(page).fill('8,000.00');
  await pressPreview(page, AR);
  await expect(page.locator('#pp-month-error')).toHaveText(AR.monthBeforeStart);
  await expect(monthField(page)).toBeInViewport();
  await expectNoFigures(page);
  await expectTapTargets(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.screenshot({ path: info.outputPath('pay-preview-ar-phone-month.jpg') });
});

test('Month picker steps are disabled at 1940-01 and 2100-12; with no month a step starts from this month', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const trigger = monthField(page);
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(trigger).toHaveAttribute('data-value', thisMonth);

  await chooseMonth(page, 1940, 'January');
  await expect(trigger).toHaveAttribute('data-value', '1940-01');
  await expect(page.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeEnabled();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(trigger).toHaveAttribute('data-value', '1940-02');

  await chooseMonth(page, 2100, 'December');
  await expect(trigger).toHaveAttribute('data-value', '2100-12');
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(trigger).toHaveAttribute('data-value', '2100-11');

  // Stepping across a year end: 2026-12 → 2027-01 and back.
  await chooseMonth(page, 2026, 'December');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(trigger).toHaveAttribute('data-value', '2027-01');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(trigger).toHaveAttribute('data-value', '2026-12');
});

test('Money input refuses dropped text holding a minus or letters, like a paste', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const base = baseField(page);
  const drop = (text: string) =>
    base.evaluate((el, value) => {
      const data = new DataTransfer();
      data.setData('text/plain', value);
      const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    }, text);
  expect(await drop('-5')).toBe(true);
  expect(await drop('12abc')).toBe(true);
  expect(await drop('1,250.00')).toBe(false);
  // A comma out of place, a decimal comma or the Arabic comma refuses the whole text, like a paste.
  expect(await drop('125,5')).toBe(true);
  expect(await drop('1,50')).toBe(true);
  expect(await drop('8.000,00')).toBe(true);
  expect(await drop('١٢٥،٥')).toBe(true);
  await expect(base).toHaveValue('');
});

test('§4 choosing a type fills its default when the amount is empty or still the previous default; a typed amount is kept', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const transport = await payType(page.request, 'ADDITION', 'Transport', 'انتقال', 30000);
  const meal = await payType(page.request, 'ADDITION', 'Meal allowance', 'بدل وجبة', 4550);
  const overtime = await payType(page.request, 'ADDITION', 'Overtime', 'عمل إضافي');
  await page.reload();
  const amount = page.getByLabel(EN.additionAmount(1), { exact: true });
  const label = EN.additionType(1);

  await page.getByRole('button', { name: EN.addAddition }).click();
  await expect(amount).toHaveValue('');
  await chooseType(page, label, transport.nameEn);
  await expect(amount).toHaveValue('300.00');
  // Still the previous type's default: the next type's default replaces it.
  await chooseType(page, label, meal.nameEn);
  await expect(amount).toHaveValue('45.50');
  // No default: the amount empties rather than keeping the other type's figure.
  await chooseType(page, label, overtime.nameEn);
  await expect(amount).toHaveValue('');
  await chooseType(page, label, transport.nameEn);
  await expect(amount).toHaveValue('300.00');
  // An amount the person typed is theirs: choosing another type keeps it.
  await amount.fill('275.00');
  await chooseType(page, label, meal.nameEn);
  await expect(amount).toHaveValue('275.00');
  await chooseType(page, label, overtime.nameEn);
  await expect(amount).toHaveValue('275.00');
});

test('§4 with no shown deduction types, Add deduction is disabled and points to Additions & deductions', async ({
  page,
}) => {
  await page.route(
    (url) =>
      url.pathname.endsWith('/api/v1/hr/payroll/item-types') &&
      url.searchParams.get('kind') === 'DEDUCTION',
    (route) =>
      route.fulfill({
        json: {
          success: true,
          statusCode: 200,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: [],
          meta: { total: 0, page: 1, limit: 1, hasNextPage: false, hasPreviousPage: false },
        },
      }),
  );
  await signIn(page, DEMO, '/en/payroll/preview');
  await apiQuiet(page);
  await expect(page.getByRole('button', { name: EN.addDeduction })).toBeDisabled();
  await expect(page.getByRole('button', { name: EN.addAddition })).toBeEnabled();
  const note = page.locator('#pp-deductions-none');
  await expect(note).toHaveText(
    'No deduction types yet. Payroll adds deduction types first, on Additions & deductions.',
  );
  await expect(page.getByRole('button', { name: EN.addDeduction })).toHaveAttribute(
    'aria-describedby',
    'pp-deductions-none',
  );
  await expectCursors(page);
  await note.getByRole('link', { name: 'Additions & deductions' }).click();
  await expect(page).toHaveURL(/\/en\/payroll\/item-types$/);
  await expect(
    page.getByRole('heading', { name: 'Additions & deductions', level: 1 }),
  ).toBeVisible();
});

test('§4 a type hidden after it was chosen: Preview explains it and shows no figures', async ({
  page,
}) => {
  await signIn(page, DEMO, '/en/payroll/preview');
  const T = await payTypes(page.request);
  // The preview loads the shown types when it opens, so open it again to see these.
  await page.reload();
  const e1 = await hire(page, `Hidden Type ${randomUUID().slice(0, 6)}`);
  await enterWorkedExample(page, e1, T);
  await pressPreview(page);
  await expectWorkedResult(page);
  const hidden = await page.request.patch('/api/v1/hr/payroll/item-types/' + T.night.id, {
    data: { isActive: false },
  });
  expect(hidden.status()).toBe(200);
  const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/hr/payroll/preview'));
  await pressPreview(page);
  const res = await response;
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe('PAY_ITEM_TYPE_HIDDEN');
  await expect(formAlert(page)).toHaveText(
    'A chosen type was hidden or changed. Choose another type and preview again.',
  );
  await expectNoFigures(page);
  await chooseType(page, EN.additionType(2), T.bonus.nameEn);
  await pressPreview(page);
  await expectWorkedResult(page);
});
