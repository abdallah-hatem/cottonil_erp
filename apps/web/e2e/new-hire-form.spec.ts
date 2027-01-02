import { test, expect, type Cookie, type Locator, type Page } from '@playwright/test';
import { cairoDay, isoDay, latestStart, yearsBefore } from '@cottonil/shared';
import { randomUUID } from 'node:crypto';
import { chooseDepartment } from './support/departments';
import {
  refusal,
  routeScanDeletes,
  scanRead,
  upload,
  uploadedKind,
  type Read,
} from './support/scans';
import { submitSignIn } from './support/sign-in';

// The new-hire form's rules (§2): what a scan may fill, what it takes away, and how problems are
// shown. Scans and saves are answered here; new-hire.spec.ts covers the real API.

// Two different people. Synthetic IDs, each built with the 14th-digit check.
const personA = {
  fullName: 'Karim Adel Mansour',
  nationalId: '29511030102316',
  birthDate: '1995-11-03',
};
const idB = '29806170104513';

// One sign-in for the file: the API allows ten a minute.
let session: Cookie[] = [];

async function openNewHire(page: Page, locale: 'en' | 'ar' = 'en') {
  const ar = locale === 'ar';
  await page.context().addCookies(session);
  await page.goto(`/${locale}/hr/employees/new`);
  if (!session.length) {
    await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill('hr@cottonil.example');
    await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
    await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  }
  await expect(
    page.getByRole('heading', { name: ar ? 'تعيين موظف جديد' : 'Register new hire', level: 1 }),
  ).toBeVisible();
  session = await page.context().cookies();
}

/** Answers each upload with the next of `reads`, whatever the document. */
async function routeReads(page: Page, ...reads: Read[]) {
  await routeScanDeletes(page);
  await page.route('**/api/v1/hr/scans', (route) =>
    route.fulfill(scanRead(uploadedKind(route), reads.shift() ?? {})),
  );
}

type Sent = Record<string, unknown>;

/** Answers every hire with `answer` (saved unless told otherwise) and keeps what was sent. */
async function routeHires(page: Page, answer?: ReturnType<typeof refusal>): Promise<Sent[]> {
  const sent: Sent[] = [];
  await page.route('**/api/v1/hr/employees', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    sent.push(route.request().postDataJSON() as Sent);
    await route.fulfill(
      answer ?? {
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          statusCode: 201,
          data: { id: randomUUID(), code: 'EMP-9002', fullName: 'Synthetic Person' },
        }),
      },
    );
  });
  return sent;
}

const name = (page: Page) => page.locator('#nh-fullName');
const nationalId = (page: Page) => page.locator('#nh-nationalId');
const birthDate = (page: Page) => page.locator('#nh-birthDate');
const startDate = (page: Page) => page.locator('#nh-startDate');
const problems = (page: Page) => page.locator('main [data-kind="problem"]');
const marks = (page: Page) => page.locator('main [data-kind="read"]');
const confirm = (page: Page) =>
  page.getByRole('button', { name: /^(Confirm hire|تأكيد التعيين)$/ });

/** Types the parts of the record no scan reads. */
async function fillEmployment(page: Page, ar = false) {
  await chooseDepartment(page, 'الخياطة', ar);
  await page.locator('#nh-jobTitle').fill(ar ? 'مشغل ماكينة' : 'Machine Operator');
  await startDate(page).fill(isoDay(cairoDay()));
}

async function expectIdentity(
  page: Page,
  read: Required<Pick<Read, 'fullName' | 'nationalId' | 'birthDate'>>,
) {
  await expect(name(page)).toHaveValue(read.fullName ?? '');
  await expect(nationalId(page)).toHaveValue(read.nationalId ?? '');
  await expect(birthDate(page)).toHaveValue(read.birthDate ?? '');
}

const nothing = { fullName: null, nationalId: null, birthDate: null };

test('scan A, remove: its values are gone', async ({ page }) => {
  await openNewHire(page);
  await routeReads(page, personA);
  await upload(page, 'a.png');
  await expectIdentity(page, personA);
  await page.getByRole('button', { name: 'Remove' }).click();
  await expectIdentity(page, nothing);
});

test('scan A, replace with B that reads only an ID: no name or birth date left', async ({
  page,
}) => {
  await openNewHire(page);
  await routeReads(page, personA, { nationalId: idB });
  await upload(page, 'a.png');
  await expectIdentity(page, personA);
  await upload(page, 'b.png');
  await expectIdentity(page, { ...nothing, nationalId: idB });
});

test("A's name typed over, remove A: the typed name stays", async ({ page }) => {
  await openNewHire(page);
  await routeReads(page, personA);
  await upload(page, 'a.png');
  await expectIdentity(page, personA);
  await name(page).fill('Karim Adel M. Mansour');
  await page.getByRole('button', { name: 'Remove' }).click();
  await expectIdentity(page, { ...nothing, fullName: 'Karim Adel M. Mansour' });
});

const personB = { fullName: 'Hala Nabil Farouk', nationalId: idB, birthDate: '1998-06-17' };

test("a name picked from A's card goes with it: B's card fills the whole record", async ({
  page,
}) => {
  await openNewHire(page);
  await routeReads(page, personA, personB, personB);
  await upload(page, 'a.png');
  await page.getByRole('tab', { name: /Birth certificate/ }).click();
  await upload(page, 'certificate.png');
  await page.getByRole('button', { name: new RegExp(personA.fullName) }).click();
  await expect(name(page)).toHaveValue(personA.fullName);
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('tab', { name: /ID card · front/ }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expectIdentity(page, nothing);
  await upload(page, 'b.png');
  await expectIdentity(page, personB);
});

test('a message under Job title leaves the Department box as tall as its neighbour', async ({
  page,
}) => {
  await openNewHire(page);
  const jobTitle = page.getByLabel('Job title');
  const department = page.locator('.nhField .epTrigger');
  const before = (await box(department)).height;
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.locator('#nh-jobTitle-problem')).toBeVisible();
  await department.click();
  await page.getByRole('option', { name: 'الخياطة' }).first().click();
  await expect(page.locator('#nh-departmentId-problem')).toHaveCount(0);
  await expect(page.locator('#nh-jobTitle-problem')).toBeVisible();
  expect((await box(department)).height).toBeCloseTo(before, 0);
  expect((await box(department)).height).toBeCloseTo((await box(jobTitle)).height, 0);
});

test("a typed name stays, and the form says what B's card reads", async ({ page }) => {
  await openNewHire(page);
  await routeReads(page, personB);
  await name(page).fill(personA.fullName);
  await upload(page, 'b.png');
  await expect(nationalId(page)).toHaveValue(idB);
  await expect(name(page)).toHaveValue(personA.fullName);
  await expect(page.locator('#nh-fullName-differs')).toContainText(personB.fullName);
  await expect(name(page)).toHaveAttribute('aria-describedby', /nh-fullName-differs/);
});

test('scan A, replace with an image that cannot be read: nothing of A is left', async ({
  page,
}) => {
  await openNewHire(page);
  await routeScanDeletes(page);
  let uploads = 0;
  await page.route('**/api/v1/hr/scans', (route) =>
    route.fulfill(
      uploads++ ? refusal(422, 'UNREADABLE_IMAGE') : scanRead(uploadedKind(route), personA),
    ),
  );
  await upload(page, 'a.png');
  await expectIdentity(page, personA);
  await upload(page, 'blank.png');
  await expectIdentity(page, nothing);
});

test('two scans agree, remove one: the value stays and names the document left', async ({
  page,
}) => {
  await openNewHire(page);
  await routeReads(page, personA, personA);
  await upload(page, 'front.png');
  await page.getByRole('tab', { name: /Birth certificate/ }).click();
  await upload(page, 'certificate.png');
  await expect(page.locator('#nh-fullName-read')).toHaveText(
    'Read from ID card · front and Birth certificate',
  );
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#nh-fullName-read')).toHaveText('Read from ID card · front');
  await expectIdentity(page, personA);
});

test('in-flight scan finishing after an edit: the edit stays, Confirm waits for the scan', async ({
  page,
}) => {
  await openNewHire(page);
  await routeScanDeletes(page);
  let finish = () => {};
  const held = new Promise<void>((resolve) => (finish = resolve));
  await page.route('**/api/v1/hr/scans', async (route) => {
    await held;
    await route.fulfill(scanRead(uploadedKind(route), personA));
  });
  await upload(page, 'a.png');
  await expect(confirm(page)).toBeDisabled();
  await expect(page.getByText('You can confirm once it finishes')).toBeVisible();
  await name(page).fill('Typed While Reading');
  finish();
  await expectIdentity(page, { ...personA, fullName: 'Typed While Reading' });
  await expect(confirm(page)).toBeEnabled();
});

test('a value read from a scan is marked until edited or confirmed; tick, then scan: unticked', async ({
  page,
}) => {
  await openNewHire(page);
  await routeReads(page, personA, { ...personA, fullName: 'Karim Adel El-Mansour' });
  await upload(page, 'a.png');
  await expect(marks(page)).toHaveCount(3);
  // The mark is read out with its field.
  await expect(nationalId(page)).toHaveAttribute('aria-describedby', 'nh-nationalId-read');

  await birthDate(page).fill('1995-11-04');
  await expect(marks(page)).toHaveCount(2);
  await page.getByRole('checkbox').check();
  await expect(marks(page)).toHaveCount(0);

  await upload(page, 'a-again.png');
  await expect(name(page)).toHaveValue('Karim Adel El-Mansour');
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(birthDate(page)).toHaveValue('1995-11-04');
});

test('busy scanner: its own message and one Retry, which reads the image', async ({ page }) => {
  await openNewHire(page);
  let busy = true;
  await page.route('**/api/v1/hr/scans', (route) => {
    const answer = busy ? refusal(429, 'SCAN_BUSY') : scanRead(uploadedKind(route), personA);
    busy = false;
    return route.fulfill(answer);
  });
  await upload(page, 'a.png');
  await expect(page.locator('main [role="alert"]')).toContainText('The scanner is busy');
  await expect(page.getByRole('tab', { name: /ID card · front/ })).toContainText('Scanner busy');
  await expect(page.getByRole('button', { name: /Retry/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expectIdentity(page, personA);
});

test('Confirm names every problem under its field and goes to the first', async ({ page }) => {
  await openNewHire(page);
  const sent = await routeHires(page);
  await confirm(page).click();
  await expect(problems(page)).toHaveCount(7);
  await expect(name(page)).toBeFocused();
  await expect(name(page)).toHaveAttribute('aria-describedby', 'nh-fullName-problem');

  // Each problem leaves as its field is put right, and the next press goes to the first one left.
  await name(page).fill('Laila Samir Fahmy');
  await expect(problems(page)).toHaveCount(6);
  await nationalId(page).fill('2980617010451');
  await expect(page.locator('#nh-nationalId-problem')).toHaveText(
    'The national ID has 14 digits; this one has 13.',
  );
  await confirm(page).click();
  await expect(nationalId(page)).toBeFocused();
  expect(sent).toHaveLength(0);
});

test('dates: born tomorrow, a day short of 15 and a start over a year ahead are refused', async ({
  page,
}) => {
  await openNewHire(page);
  const sent = await routeHires(page);
  const today = cairoDay();
  const dayAfter = (day: Date) => isoDay(new Date(day.getTime() + 86_400_000));
  await name(page).fill('Laila Samir Fahmy');
  await nationalId(page).fill(idB);
  await fillEmployment(page);
  await page.getByRole('checkbox').check();

  await birthDate(page).fill(dayAfter(today));
  await confirm(page).click();
  const birthProblem = page.locator('#nh-birthDate-problem');
  await expect(birthProblem).toContainText('in the future');
  await expect(birthDate(page)).toBeFocused();
  await birthDate(page).fill(dayAfter(yearsBefore(today, 15)));
  await expect(birthProblem).toContainText('at least 15 years old');
  await birthDate(page).fill(isoDay(yearsBefore(today, 15)));
  await expect(birthProblem).toHaveCount(0);

  await startDate(page).fill(dayAfter(latestStart(today)));
  await confirm(page).click();
  await expect(page.locator('#nh-startDate-problem')).toContainText('at most one year ahead');
  await expect(startDate(page)).toBeFocused();
  expect(sent).toHaveLength(0);

  await startDate(page).fill(isoDay(latestStart(today)));
  await confirm(page).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('ID and birth date differ: a warning, and the hire is still saved', async ({ page }) => {
  await openNewHire(page);
  const sent = await routeHires(page);
  await name(page).fill('Laila Samir Fahmy');
  await nationalId(page).fill(idB);
  await birthDate(page).fill('1998-06-17');
  const warning = page.locator('#nh-birthDate-warning');
  await expect(warning).toHaveCount(0);
  await birthDate(page).fill('1998-06-18');
  await expect(warning).toContainText('The national ID says 1998-06-17');
  await fillEmployment(page);
  await page.getByRole('checkbox').check();
  await confirm(page).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  expect(sent).toMatchObject([{ nationalId: idB, birthDate: '1998-06-18' }]);
});

/** The top of the sticky bar, which covers whatever is below it. */
const barTop = async (page: Page) => (await page.locator('.nhConfirmBar').boundingBox())!.y;
const box = async (target: Locator) => (await target.boundingBox())!;

test('Arabic phone: duplicate ID is shown under its field, above the sticky bar', async ({
  page,
}) => {
  await openNewHire(page, 'ar');
  await routeHires(page, refusal(409, 'DUPLICATE_ID'));
  await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
  await name(page).fill('ليلى سمير فهمي');
  await nationalId(page).fill(idB);
  await birthDate(page).fill('1998-06-17');
  await fillEmployment(page, true);
  await page.getByRole('checkbox').check();
  await confirm(page).click();

  const problem = page.locator('#nh-nationalId-problem');
  await expect(problem).toHaveText('يوجد موظف مسجّل بهذا الرقم القومي بالفعل.');
  await expect(nationalId(page)).toBeFocused();
  await expect(nationalId(page)).toBeInViewport({ ratio: 1 });
  const { y, height } = await box(problem);
  expect(y + height).toBeLessThanOrEqual(await barTop(page));

  // It is about that ID only: another one is not a duplicate until the API says so.
  await nationalId(page).fill('29806170104521');
  await expect(problem).toHaveCount(0);
});

test('a hire whose ID belongs to an archived employee points HR to Archived', async ({ page }) => {
  await openNewHire(page, 'en');
  await routeHires(page, refusal(409, 'DUPLICATE_ID_ARCHIVED'));
  await name(page).fill('Laila Samir Fahmy');
  await nationalId(page).fill(idB);
  await birthDate(page).fill('1998-06-17');
  await fillEmployment(page);
  await page.getByRole('checkbox').check();
  await confirm(page).click();
  await expect(page.locator('#nh-nationalId-problem')).toContainText('Employees › Archived');
  await expect(nationalId(page)).toBeFocused();
});

test('Arabic phone: a refusal that arrives on the Documents tab opens the form at its field', async ({
  page,
}) => {
  await openNewHire(page, 'ar');
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/v1/hr/employees', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await held;
    await route.fulfill(refusal(409, 'DUPLICATE_ID'));
  });
  const formTab = page.getByRole('tab', { name: /بيانات الموظف/ });
  await formTab.click();
  await name(page).fill('ليلى سمير فهمي');
  await nationalId(page).fill(idB);
  await birthDate(page).fill('1998-06-17');
  await fillEmployment(page, true);
  await page.getByRole('checkbox').check();
  await confirm(page).click();
  await page.getByRole('tab', { name: /المستندات/ }).click();
  await expect(nationalId(page)).toBeHidden();
  answer();
  await expect(formTab).toHaveAttribute('aria-selected', 'true');
  await expect(nationalId(page)).toBeFocused();
});

test('Arabic phone: a save that fails says so inside the bar, on screen', async ({ page }) => {
  await openNewHire(page, 'ar');
  await routeHires(page, refusal(500, 'INTERNAL_ERROR'));
  await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
  await name(page).fill('ليلى سمير فهمي');
  await nationalId(page).fill(idB);
  await birthDate(page).fill('1998-06-17');
  await fillEmployment(page, true);
  await page.getByRole('checkbox').check();
  await confirm(page).click();
  const alert = page.locator('main [role="alert"]');
  await expect(alert).toContainText('تعذر حفظ بيانات الموظف');
  await expect(alert).toBeInViewport({ ratio: 1 });
});

test('Arabic phone: a date typed in Arabic digits is kept in Western digits', async ({ page }) => {
  await openNewHire(page, 'ar');
  await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
  await birthDate(page).pressSequentially('١٩٩٨-٠٦-١٧');
  await expect(birthDate(page)).toHaveValue('1998-06-17');
  // A digit put right in the middle leaves the caret there, not at the end.
  await birthDate(page).evaluate((el: HTMLInputElement) => el.setSelectionRange(5, 7));
  await birthDate(page).pressSequentially('١٢');
  await expect(birthDate(page)).toHaveValue('1998-12-17');
});

for (const [width, height] of [
  [320, 640],
  [375, 667],
]) {
  test(`Arabic phone: the calendar stays on screen at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openNewHire(page, 'ar');
    await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
    // Six weeks, the tallest month.
    await birthDate(page).fill('2026-08-10');
    const field = page.locator('.nhField').filter({ has: birthDate(page) });
    await field.getByRole('button', { name: 'اختر تاريخاً' }).click();

    const calendar = page.locator('.dpPop');
    await expect(page.getByRole('button', { name: 'الشهر السابق' })).toBeInViewport({ ratio: 1 });
    const pop = await box(calendar);
    expect(pop.x).toBeGreaterThanOrEqual(0);
    expect(pop.y).toBeGreaterThanOrEqual(0);
    expect(pop.x + pop.width).toBeLessThanOrEqual(width);
    expect(pop.y + pop.height).toBeLessThanOrEqual(height);
    // The whole month and both buttons are in view, without scrolling.
    await expect(calendar.getByRole('grid')).toBeInViewport({ ratio: 1 });
    await expect(calendar.getByRole('button', { name: 'مسح' })).toBeInViewport({ ratio: 1 });
    // Every day column is inside the card.
    const sideways = await calendar.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
    await calendar.getByRole('button', { name: 'مسح' }).click();
    await expect(birthDate(page)).toHaveValue('');
  });
}
