import { expect, test, type Cookie, type Page } from '@playwright/test';
import { chooseDepartment } from './support/departments';
import { createEmployee, letters, syntheticId } from './support/employees';
import { watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

// The papers HR keeps for an employee: on the card, on the record, in the two tabs and on new hire.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const photo = { name: 'synthetic.png', mimeType: 'image/png', buffer: png };

let session: Cookie[] = [];
async function open(page: Page, path: string) {
  watchApi(page);
  await page.context().addCookies(session);
  await page.goto(path);
  if (!session.length) {
    await page.getByLabel('Email').fill('hr@cottonil.example');
    await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
    await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
    await expect(page.getByLabel('Email')).toHaveCount(0);
    session = await page.context().cookies();
  }
}
async function find(page: Page, code: string) {
  await page.getByLabel('Search employees').fill(code);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
}
async function choose(page: Page, button: string) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  await (await chooser).setFiles(photo);
}

test('a file added from the card previews, downloads and keeps its earlier version', async ({
  page,
}, info) => {
  await open(page, '/en/hr/employees');
  const person = await createEmployee(page.request, `Papers ${letters()}`);
  await page.getByRole('tab', { name: 'Missing docs' }).click();
  await find(page, person.code);
  const card = page.getByRole('article', { name: person.fullName });
  await expect(card.locator('.papers')).toContainText('Work permit');
  await card.getByRole('button', { name: 'Files ' + person.fullName }).click();
  const files = page.getByRole('dialog', { name: /^Documents/ });
  const permit = files.getByRole('listitem', { name: 'Work permit' });
  await expect(permit).toContainText('Missing');
  await expect(files.getByRole('listitem', { name: 'Health certificate' })).toContainText(
    'Optional',
  );
  await page.screenshot({ path: info.outputPath('files.jpg') });
  await choose(page, 'Upload Work permit');
  await expect(permit).not.toContainText('Missing');
  await permit.getByRole('button', { name: 'Preview' }).click();
  const shown = page.getByRole('dialog', { name: 'Work permit' }).getByRole('img');
  await expect
    .poll(() => shown.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(1);
  await page.keyboard.press('Escape');
  const download = page.waitForEvent('download');
  await permit.getByRole('button', { name: 'Download' }).click();
  expect((await download).suggestedFilename()).toBe(`${person.code}-workPermit.png`);
  await choose(page, 'Replace Work permit');
  await expect(permit).toContainText('Earlier versions (1)');
  await files.getByRole('button', { name: 'Close' }).click();
  await expect(card.locator('.papers')).not.toContainText('Work permit');
});

test('a renewed ID card asks for its date; Expiring soon follows the days HR sets', async ({
  page,
}, info) => {
  await open(page, '/en/hr/employees?view=expiringDocs');
  const person = await createEmployee(page.request, `Expiry ${letters()}`, {
    idExpiryDate: '2026-01-31',
  });
  const days = page.getByLabel('Days before expiry to list a document');
  await expect(page.getByText('Not set yet')).toBeVisible();
  await days.fill('30');
  await page.locator('.docDays').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Not set yet')).toHaveCount(0);
  await find(page, person.code);
  const card = page.getByRole('article', { name: person.fullName });
  await expect(card.locator('.papers')).toContainText('ID card: expired 31 Jan 2026');
  await page.screenshot({ path: info.outputPath('expiring.jpg') });
  await card.getByRole('link', { name: 'View ' + person.fullName }).click();
  await choose(page, 'Upload ID card · back');
  await page.locator('#doc-expiry').fill('2999-01-31');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('listitem', { name: 'ID card · back' })).toContainText(
    'Expires 31 Jan 2999',
  );
  await expect(
    page
      .locator('main dl > div')
      .filter({ has: page.locator('dt', { hasText: 'ID expiry date' }) })
      .locator('dd'),
  ).toHaveText('31 Jan 2999');
  await page.screenshot({ path: info.outputPath('record.jpg'), fullPage: true });
  await page.goto('/en/hr/employees?view=expiringDocs');
  await find(page, person.code);
  await expect(page.getByText('No matching employees')).toBeVisible();
});

for (const broken of [false, true])
  test(`new hire ${broken ? 'is saved even when its files are not' : 'keeps the files chosen with it'}`, async ({
    page,
  }, info) => {
    await open(page, '/en/hr/employees/new');
    if (broken) await page.route('**/documents', (route) => route.abort());
    const fullName = `Filed ${letters()}`;
    await page.locator('#nh-fullName').fill(fullName);
    await page.locator('#nh-nationalId').fill(syntheticId('1998-06-17'));
    await page.locator('#nh-birthDate').fill('1998-06-17');
    await chooseDepartment(page, 'الخياطة');
    await page.locator('#nh-jobTitle').fill('Machine Operator');
    await page.locator('#nh-startDate').fill('2026-12-23');
    await choose(page, 'Choose Insurance print');
    await expect(page.getByText('synthetic.png')).toBeVisible();
    await page.screenshot({ path: info.outputPath('new-hire.jpg'), fullPage: true });
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirm hire' }).click();
    const banner = page.locator('main .bannerOk[role="status"]');
    await expect(banner).toContainText(fullName);
    if (broken) await expect(banner).toContainText('Files not saved: 1');
    else await expect(banner).not.toContainText('not saved');
    await banner.getByRole('link', { name: 'Open record' }).click();
    await expect(page.getByRole('heading', { name: fullName, level: 1 })).toBeVisible();
    await page.unroute('**/documents');
    await page.reload();
    const print = page.getByRole('listitem', { name: 'Insurance print' });
    await expect(print).toContainText(broken ? 'Missing' : 'Added');
  });

test('Arabic phone: the tabs, the files of an employee and new hire fit 320 px', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const fits = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
  watchApi(page);
  await page.goto('/ar/hr/employees');
  await page.getByLabel('البريد الإلكتروني').fill('hr@cottonil.example');
  await page.getByLabel('كلمة المرور').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'تسجيل الدخول' }));
  await expect(page.getByRole('tab', { name: 'الحاليون' })).toBeVisible();
  const person = await createEmployee(page.request, `Arabic ${letters()}`, {
    idExpiryDate: '2026-01-31',
  });
  for (const [tab, text] of [
    ['مستندات ناقصة', 'تصريح العمل'],
    ['تنتهي قريبًا', 'انتهت في'],
  ]) {
    await page.getByRole('tab', { name: tab }).click();
    await page.getByLabel('البحث عن موظف').fill(person.code);
    await page.getByRole('button', { name: 'بحث', exact: true }).click();
    await expect(page.getByRole('article', { name: person.fullName })).toContainText(text);
    expect(await fits()).toBe(true);
    await page.screenshot({ path: info.outputPath(`${text}.jpg`), fullPage: true });
  }
  await page.getByRole('button', { name: 'الملفات ' + person.fullName }).click();
  const files = page.getByRole('dialog', { name: /^المستندات/ });
  await expect(files.getByRole('listitem', { name: 'الشهادة الصحية' })).toContainText('اختياري');
  expect(await files.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('files.jpg') });
  await page.goto('/ar/hr/employees/new');
  await expect(page.getByRole('heading', { name: 'مستندات أخرى' })).toBeAttached();
  expect(await fits()).toBe(true);
  await page.screenshot({ path: info.outputPath('new-hire.jpg'), fullPage: true });
});
