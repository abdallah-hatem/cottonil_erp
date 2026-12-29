import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { submitSignIn } from './support/sign-in';
import { chooseDepartment, departmentId } from './support/departments';
import {
  refusal,
  routeScanDeletes,
  scanRead,
  syntheticDocumentPng,
  upload,
  uploadedKind,
  type Kind,
} from './support/scans';

async function signIn(page: Page, locale: 'en' | 'ar' = 'en') {
  await page.goto('/' + locale + '/hr/employees');
  await page
    .getByLabel(locale === 'ar' ? 'البريد الإلكتروني' : 'Email')
    .fill('hr@cottonil.example');
  await page
    .getByLabel(locale === 'ar' ? 'كلمة المرور' : 'Password')
    .fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(
    page,
    page.getByRole('button', { name: locale === 'ar' ? 'تسجيل الدخول' : 'Sign in' }),
  );
  await expect(page.locator('section[aria-busy=false]')).toBeVisible();
}

/** Counts the hires the page sends, to show that a refused Confirm sends none. */
function countHires(page: Page): () => number {
  let sent = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/hr/employees')) sent += 1;
  });
  return () => sent;
}

// Synthetic IDs only, each built with the 14th-digit check.
const frontId = '29806170104513';
const backId = '29806170104521';
const certId = '29806170104530';

test('Scenario 1: real local OCR dual scan, confirmation, EMP banner and masked card', async ({
  page,
}, info) => {
  await signIn(page, 'en');
  await page.getByRole('link', { name: 'New hire' }).click();
  await expect(page.getByRole('heading', { name: 'Register new hire', level: 1 })).toBeVisible();

  const idPng = await syntheticDocumentPng(page, [
    'Name: Youssef Mahmoud Hassan',
    'National ID: 29805140100428',
    'DOB: 1998-05-14',
  ]);
  const certPng = await syntheticDocumentPng(page, [
    'Father ID: 27000000000001',
    'Child ID: 29805140100428',
    'Name: Youssef Mahmoud Hassan',
    'DOB: 1998-05-14',
  ]);

  await page.locator('input[type=file]').setInputFiles({
    name: 'nid.png',
    mimeType: 'image/png',
    buffer: idPng,
  });
  await expect(page.getByLabel('National ID (14 digits)')).toHaveValue('29805140100428', {
    timeout: 20000,
  });

  await page.getByRole('tab', { name: /Birth certificate/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'cert.png',
    mimeType: 'image/png',
    buffer: certPng,
  });
  await expect(page.getByText('Sources agree').first()).toBeVisible({ timeout: 20000 });

  await chooseDepartment(page, 'Cutting');
  await page.getByLabel('Job title').fill('Pattern Cutter');
  await page.getByLabel('Start date').fill('2026-12-20');
  await page.getByRole('checkbox').check();
  await page.screenshot({ path: info.outputPath('new-hire-desktop.jpg'), fullPage: true });

  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  await expect(page.locator('main .bannerOk[role="status"]')).toContainText(/EMP-\d+/);

  await page.getByLabel('Search employees').fill('Youssef Mahmoud Hassan');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const card = page.getByRole('article', { name: 'Youssef Mahmoud Hassan' });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('29805140100428');
  await expect(card).toContainText('0428');
});

test('Scenarios 3 & 5: cross-document conflict resolution and rescan preserving manual edits', async ({
  page,
}, info) => {
  await signIn(page, 'en');
  await page.goto('/en/hr/employees/new');
  const hires = countHires(page);

  let idCalls = 0;
  await page.route('**/api/v1/hr/scans', async (route) => {
    const body = route.request().postData() ?? '';
    const isCert = body.includes('birthCertificate');
    if (isCert) {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          statusCode: 201,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: {
            scanId: randomUUID(),
            kind: 'birthCertificate',
            expiresAt: new Date(Date.now() + 900000).toISOString(),
            fields: [
              { field: 'fullName', value: 'Karim Adel El-Mansour', needsReview: true },
              { field: 'nationalId', value: '92000000002002', needsReview: true },
              { field: 'birthDate', value: '1995-11-08', needsReview: true },
            ],
          },
        }),
      });
      return;
    }
    idCalls += 1;
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        statusCode: 201,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: {
          scanId: randomUUID(),
          kind: 'nationalId',
          expiresAt: new Date(Date.now() + 900000).toISOString(),
          fields: [
            {
              field: 'fullName',
              value: idCalls === 1 ? 'Karim Adel Mansour' : 'Karim Replaced Name',
              needsReview: true,
            },
            { field: 'nationalId', value: '92000000002002', needsReview: true },
            {
              field: 'birthDate',
              value: idCalls === 1 ? '1995-11-03' : '1995-11-04',
              needsReview: true,
            },
          ],
        },
      }),
    });
  });

  const sample = await syntheticDocumentPng(page, ['Sample']);
  await page.locator('input[type=file]').setInputFiles({
    name: 'id1.png',
    mimeType: 'image/png',
    buffer: sample,
  });
  await expect(page.getByLabel('Full name')).toHaveValue('Karim Adel Mansour');

  await page.getByRole('tab', { name: /Birth certificate/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'cert.png',
    mimeType: 'image/png',
    buffer: sample,
  });

  await expect(page.getByText('2 conflicts to resolve')).toBeVisible();
  await chooseDepartment(page, 'Sewing');
  await page.getByLabel('Job title').fill('Line Supervisor');
  await page.getByLabel('Start date').fill('2027-01-02');
  await page.getByRole('checkbox').check();
  // Confirm names the open conflict under each field, goes to the first one and sends nothing.
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.locator('#nh-fullName-problem')).toContainText(
    'Choose which document is right',
  );
  await expect(page.locator('#nh-birthDate-problem')).toContainText(
    'Choose which document is right',
  );
  await expect(page.getByLabel('Full name')).toBeFocused();
  expect(hires()).toBe(0);
  await page.screenshot({ path: info.outputPath('new-hire-conflict.jpg'), fullPage: true });

  // Resolve fullName manually and birthDate via source chip
  await page.getByLabel('Full name').fill('Karim Adel Manual Edit');
  await page.getByRole('button', { name: /Birth certificate:.*1995-11-08/ }).click();
  await expect(page.locator('main [data-kind="problem"]')).toHaveCount(0);

  // Replace National ID image — manual fullName edit must be preserved
  await page.getByRole('tab', { name: /ID card · front/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'id2.png',
    mimeType: 'image/png',
    buffer: sample,
  });
  await expect(page.getByLabel('Full name')).toHaveValue('Karim Adel Manual Edit');
  // The new image reads a name and a birth date HR has not seen: both resolved conflicts reopen.
  await expect(page.getByText('2 conflicts to resolve')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.locator('#nh-fullName-problem')).toBeVisible();
  await expect(page.getByLabel('Full name')).toBeFocused();
  expect(hires()).toBe(0);
});

test('Scenarios 6, 7, 8, 9 & expired-scan 404: scan errors, idempotency, duplicate non-disclosure, key rotation and 401 refresh', async ({
  page,
}) => {
  await signIn(page, 'en');
  await page.goto('/en/hr/employees/new');
  const sample = await syntheticDocumentPng(page, ['Blur']);

  // Scenario 6: 413, 415, 422, network failure and Retry recovery
  const statuses = [
    { status: 413, error: 'IMAGE_TOO_LARGE', text: /8 MiB/ },
    { status: 415, error: 'UNSUPPORTED_IMAGE', text: /Unsupported/ },
    { status: 422, error: 'UNREADABLE_IMAGE', text: /Could not read/ },
  ];
  let failIndex = 0;
  let abortNetworkOnce = true;
  const expiredScanId = randomUUID();
  await page.route('**/api/v1/hr/scans', async (route) => {
    const spec = statuses[failIndex++];
    if (spec) {
      await route.fulfill({
        status: spec.status,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          statusCode: spec.status,
          error: spec.error,
          message: spec.error,
          timestamp: new Date().toISOString(),
        }),
      });
      return;
    }
    if (abortNetworkOnce) {
      abortNetworkOnce = false;
      await route.abort('failed');
      return;
    }
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        statusCode: 201,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: {
          scanId: expiredScanId,
          kind: 'nationalId',
          expiresAt: new Date(Date.now() + 900000).toISOString(),
          fields: [{ field: 'fullName', value: 'Hossam Wagdy', needsReview: true }],
        },
      }),
    });
  });

  for (const spec of statuses) {
    await page.locator('input[type=file]').setInputFiles({
      name: 'bad.png',
      mimeType: 'image/png',
      buffer: sample,
    });
    await expect(page.locator('main [role="alert"]')).toContainText(spec.text);
  }
  // Network error on upload -> Retry recovers with active scanId
  await page.locator('input[type=file]').setInputFiles({
    name: 'net-fail.png',
    mimeType: 'image/png',
    buffer: sample,
  });
  await expect(page.locator('main [role="alert"]')).toContainText(/upload failed/i);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByLabel('Full name')).toHaveValue('Hossam Wagdy');
  await page.unroute('**/api/v1/hr/scans');

  // Seed an existing employee to trigger 409 DUPLICATE_ID non-disclosure
  const existingId = '93000000003003';
  const seed = await page.request.post('/api/v1/hr/employees', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: {
      fullName: 'Mostafa Kamal Zaki',
      departmentId: await departmentId(page.request, 'Finance', 'المالية'),
      jobTitle: 'Accountant',
      startDate: '2025-01-01',
      birthDate: '1996-09-18',
      nationalId: existingId,
      confirmed: true,
      scanIds: [],
    },
  });
  expect(seed.status()).toBe(201);

  // Fill remaining fields (active scanId is attached)
  await page.getByLabel('National ID (14 digits)').fill('٩٣٠٠٠٠٠٠٠٠٣٠٠٣');
  await page.getByLabel('Date of birth').fill('1997-01-01');
  await chooseDepartment(page, 'Warehouse');
  await page.getByLabel('Job title').fill('Technician');
  await page.getByLabel('Start date').fill('2026-12-23');
  await page.getByRole('checkbox').check();

  const keys: string[] = [];
  let abortSubmitOnce = true;
  let simulate401Once = true;

  await page.route('**/api/v1/hr/employees', async (route) => {
    const key = route.request().headers()['idempotency-key'];
    if (key) keys.push(key);
    if (abortSubmitOnce) {
      abortSubmitOnce = false;
      await route.abort('failed');
      return;
    }
    if (simulate401Once) {
      simulate401Once = false;
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, statusCode: 401, error: 'SESSION_REQUIRED' }),
      });
      return;
    }
    await route.continue();
  });

  // Scenario 7: transient network failure -> user retries -> exact same Idempotency-Key sent
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.locator('main [role="alert"]').last()).toContainText(/could not save/i);
  const keyBeforeRetry = keys[0];

  // Retry same payload: 401 -> auth/refresh -> retries with SAME Idempotency-Key -> hits REAL 404 (expired/unknown scanId)
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.getByText('Expired', { exact: true })).toBeVisible();
  await expect(page.locator('main [role="alert"]').last()).toContainText(/expired/i);
  await expect(page.getByLabel('Full name')).toHaveValue('Hossam Wagdy');
  expect(keys.length).toBeGreaterThanOrEqual(3);
  expect(keys[1]).toBe(keyBeforeRetry);
  expect(keys[2]).toBe(keyBeforeRetry);

  // Re-confirm after expired scan cleared scanIds -> key rotates -> hits REAL 409 DUPLICATE_ID with zero disclosure
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.locator('#nh-nationalId-problem')).toContainText(/already exists/i);
  await expect(page.getByLabel('National ID (14 digits)')).toBeFocused();
  await expect(page.locator('body')).not.toContainText('Mostafa Kamal Zaki');
  await expect(page.locator('body')).not.toContainText('Finance');
  const keyOnDuplicate = keys[keys.length - 1];
  expect(keyOnDuplicate).not.toBe(keyBeforeRetry);

  // Scenario 8: edit nationalId after 409 -> key rotates again -> succeeds REAL 201
  await page.getByLabel('National ID (14 digits)').fill('93000000003004');
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  await expect(page.locator('main .bannerOk[role="status"]')).toContainText(/EMP-\d+/);
  expect(keys[keys.length - 1]).not.toBe(keyOnDuplicate);
});

test('Scenario 10: cancel discards active scans and returns without creating employee', async ({
  page,
}) => {
  await signIn(page, 'en');
  await page.goto('/en/hr/employees/new');

  const scanId = randomUUID();
  const deleted: string[] = [];
  await page.route('**/api/v1/hr/scans', async (route) => {
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        statusCode: 201,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: {
          scanId,
          kind: 'nationalId',
          expiresAt: new Date(Date.now() + 900000).toISOString(),
          fields: [{ field: 'fullName', value: 'Cancel Test', needsReview: true }],
        },
      }),
    });
  });
  await page.route('**/api/v1/hr/scans/' + scanId, async (route) => {
    deleted.push(route.request().method());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, statusCode: 200, data: { removed: true } }),
    });
  });

  const sample = await syntheticDocumentPng(page, ['Cancel']);
  await page.locator('input[type=file]').setInputFiles({
    name: 'cancel.png',
    mimeType: 'image/png',
    buffer: sample,
  });
  await expect(page.getByLabel('Full name')).toHaveValue('Cancel Test');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  expect(deleted).toContain('DELETE');
});

test('Scenario 12: signed-out sees sign-in and payroll-only operator is denied HR access', async ({
  page,
}) => {
  await page.goto('/en/hr/employees/new');
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();

  const company = { id: randomUUID(), nameEn: 'Cottonil', nameAr: 'قطونيل' };
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        statusCode: 200,
        data: {
          tenantId: company.id,
          company,
          userId: randomUUID(),
          displayName: 'Payroll Only',
          permissions: ['payroll'],
          mustChangePassword: false,
        },
      }),
    });
  });
  await page.goto('/en/hr/employees/new');
  await expect(page.locator('main [role="alert"]')).toContainText('HR access required.');
  await expect(page.getByRole('button', { name: 'Confirm hire' })).toHaveCount(0);
});

test('Scenarios 2 & 11: Arabic phone zero-scan gating, tab switch and locale switch preserve edits', async ({
  page,
}, info) => {
  await signIn(page, 'ar');
  await page.getByRole('link', { name: 'تعيين موظف جديد' }).click();
  await expect(page.getByRole('heading', { name: 'تعيين موظف جديد', level: 1 })).toBeVisible();

  // Switch to Employee record tab on phone
  await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
  const submitBtn = page.getByRole('button', { name: 'تأكيد التعيين' });
  const hires = countHires(page);
  await submitBtn.click();
  await expect(page.locator('#nh-fullName-problem')).toHaveText('أدخل الاسم الكامل.');
  await expect(page.getByLabel('الاسم الكامل')).toBeFocused();

  await page.getByLabel('الاسم الكامل').fill('مريم طارق عبد الرحمن');
  await page.getByLabel('الرقم القومي (14 رقم)').fill('٩٤٠٠٠٠٠٠٠٠٤٠٠٤');
  await page.getByLabel('تاريخ الميلاد').fill('2001-08-22');
  await chooseDepartment(page, 'الجودة', true);
  await page.getByLabel('المسمى الوظيفي').fill('مراقب جودة');
  await submitBtn.click();
  await expect(page.locator('#nh-startDate-problem')).toHaveText('أدخل تاريخ التعيين.');
  await expect(page.getByLabel('تاريخ التعيين')).toBeFocused();

  await page.getByLabel('تاريخ التعيين').fill('2026-12-21');
  await submitBtn.click();
  await expect(page.locator('#nh-confirm-problem')).toBeVisible();
  await expect(page.getByRole('checkbox')).toBeFocused();
  expect(hires()).toBe(0);

  // Switch back to Documents tab, toggle EN and back to AR — edits must survive
  await page.getByRole('tab', { name: /المستندات/ }).click();
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'Register new hire', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'ع', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
  await expect(page.getByLabel('الاسم الكامل')).toHaveValue('مريم طارق عبد الرحمن');
  // The chosen department survives the switch and reads in Arabic again (§4).
  await expect(page.getByRole('button', { name: 'القسم: الجودة' })).toBeVisible();
  await page.getByRole('checkbox').check();
  await expect(page.locator('main [data-kind="problem"]')).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  await page.screenshot({ path: info.outputPath('new-hire-ar-phone.jpg'), fullPage: true });

  await submitBtn.click();
  await expect(page.getByRole('heading', { name: 'الموظفون', level: 1 })).toBeVisible();
  await expect(page.locator('main .bannerOk[role="status"]')).toContainText(/EMP-\d+/);
});

test('ID card back: upload sends kind=nationalIdBack, reads its two fields, and a front/back conflict lists every source and resolves', async ({
  page,
}, info) => {
  await signIn(page, 'en');
  await page.goto('/en/hr/employees/new');

  const sent: Kind[] = [];
  let backReads = 0;
  await page.route('**/api/v1/hr/scans', async (route) => {
    const kind = uploadedKind(route);
    sent.push(kind);
    if (kind === 'nationalIdBack') {
      backReads += 1;
      await route.fulfill(
        scanRead(kind, {
          nationalId: backReads === 1 ? frontId : backId,
          idExpiryDate: '2031-08-24',
        }),
      );
      return;
    }
    const nationalId = kind === 'birthCertificate' ? certId : frontId;
    await route.fulfill(
      scanRead(kind, {
        fullName: 'Laila Samir Fahmy',
        nationalId,
        birthDate: '1998-06-17',
        motherName: kind === 'birthCertificate' ? 'Hala Mounir Sadek' : null,
      }),
    );
  });
  await routeScanDeletes(page);
  let hired:
    { scanIds: string[]; nationalId: string; motherName: string; idExpiryDate: string } | undefined;
  await page.route('**/api/v1/hr/employees', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    hired = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        statusCode: 201,
        data: { id: randomUUID(), code: 'EMP-9001', fullName: 'Laila Samir Fahmy' },
      }),
    });
  });

  const frontTab = page.getByRole('tab', { name: /ID card · front/ });
  const backTab = page.getByRole('tab', { name: /ID card · back/ });
  await upload(page, 'front.png');
  await expect(page.getByLabel('National ID (14 digits)')).toHaveValue(frontId);
  await expect(frontTab).toContainText('Scanned · 3/3 fields');

  // Back matching the front: the ID is matched, the back reads its two fields.
  await backTab.click();
  await expect(backTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Upload ID card · back' })).toBeVisible();
  await upload(page, 'back.png');
  await expect(backTab).toContainText('Scanned · 2/2 fields');
  await expect(page.getByText('Sources agree')).toHaveCount(1);
  await expect(page.locator('#nh-idExpiryDate')).toHaveValue('2031-08-24');
  await expect(page.locator('#nh-idExpiryDate-read')).toBeVisible();
  expect(sent).toEqual(['nationalId', 'nationalIdBack']);

  // A new back image reads another ID: one conflict naming both sides.
  await upload(page, 'back-2.png');
  await expect(backTab).toContainText('Scanned · conflict');
  await expect(frontTab).toContainText('Scanned · conflict');
  await expect(page.getByText('1 conflict to resolve')).toBeVisible();
  const choices = page.locator('.nhConflictBox').getByRole('button');
  await expect(choices).toHaveCount(2);
  await expect(
    page.getByRole('button', { name: /ID card · front:\s*29806170104513/ }),
  ).toBeVisible();
  const chooseBack = page.getByRole('button', { name: /ID card · back:\s*29806170104521/ });
  await expect(chooseBack).toBeVisible();

  // The birth certificate reads a third ID: the same conflict lists all three sources.
  await page.getByRole('tab', { name: /Birth certificate/ }).click();
  await upload(page, 'cert.png');
  await expect(choices).toHaveCount(3);
  await expect(
    page.getByRole('button', { name: /Birth certificate:\s*29806170104530/ }),
  ).toBeVisible();
  await expect(page.getByText('1 conflict to resolve')).toBeVisible();

  // Optional: the certificate's reading, corrected by HR.
  await expect(page.getByLabel("Mother's name")).toHaveValue('Hala Mounir Sadek');
  await page.getByLabel("Mother's name").fill('Hala Mounir Sadek Ali');

  await chooseDepartment(page, 'Quality');
  await page.getByLabel('Job title').fill('Inspector');
  await page.getByLabel('Start date').fill('2027-01-04');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.locator('#nh-nationalId-problem')).toBeVisible();
  await expect(page.getByLabel('National ID (14 digits)')).toBeFocused();
  expect(hired).toBeUndefined();
  await page.screenshot({ path: info.outputPath('new-hire-back-conflict.jpg'), fullPage: true });

  await chooseBack.click();
  await expect(chooseBack).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('National ID (14 digits)')).toHaveValue(backId);
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  expect(hired?.nationalId).toBe(backId);
  expect(hired).toMatchObject({
    motherName: 'Hala Mounir Sadek Ali',
    idExpiryDate: '2031-08-24',
  });
  expect(hired?.scanIds).toHaveLength(3);
});

test('ID card back 422: the scan error shows on the back tab and the hire is entered by hand', async ({
  page,
}) => {
  await signIn(page, 'en');
  await page.goto('/en/hr/employees/new');
  await page.route('**/api/v1/hr/scans', (route) =>
    route.fulfill(refusal(422, 'UNREADABLE_IMAGE')),
  );

  const backTab = page.getByRole('tab', { name: /ID card · back/ });
  await backTab.click();
  await upload(page, 'back.png');
  await expect(page.locator('main [role="alert"]')).toContainText(/Could not read/);
  await expect(backTab).toContainText('Scan failed');
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await page.unroute('**/api/v1/hr/scans');

  await page.getByLabel('Full name').fill('Omar Tarek Nabil');
  await page.getByLabel('National ID (14 digits)').fill('29806170104556');
  await page.getByLabel('Date of birth').fill('1998-06-17');
  await chooseDepartment(page, 'Packing');
  await page.getByLabel('Job title').fill('Operator');
  await page.getByLabel('Start date').fill('2027-01-04');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  await expect(page.locator('main .bannerOk[role="status"]')).toContainText(/EMP-\d+/);
});

test('Arabic phone: ID card back 422 then retry reads the number only, and a front/back conflict resolves from the back', async ({
  page,
}, info) => {
  await signIn(page, 'ar');
  await page.goto('/ar/hr/employees/new');

  let backReads = 0;
  await page.route('**/api/v1/hr/scans', async (route) => {
    const kind = uploadedKind(route);
    if (kind === 'nationalIdBack') {
      backReads += 1;
      if (backReads === 1) await route.fulfill(refusal(422, 'UNREADABLE_IMAGE'));
      else await route.fulfill(scanRead(kind, { nationalId: backReads === 2 ? frontId : backId }));
      return;
    }
    await route.fulfill(
      scanRead(kind, { fullName: 'ليلى سمير فهمي', nationalId: frontId, birthDate: '1998-06-17' }),
    );
  });
  await routeScanDeletes(page);

  const frontTab = page.getByRole('tab', { name: /البطاقة · الأمام/ });
  const backTab = page.getByRole('tab', { name: /البطاقة · الخلف/ });
  const docsTab = page.getByRole('tab', { name: /المستندات/ });
  const recordTab = page.getByRole('tab', { name: /بيانات الموظف/ });

  await upload(page, 'front.png');
  await expect(frontTab).toContainText('تم المسح · 3/3 حقول');

  // The back fails: its error shows on the back tab and the record stays editable.
  await backTab.click();
  await upload(page, 'back.png');
  await expect(page.locator('main [role="alert"]')).toContainText('تعذر قراءة النص');
  await expect(backTab).toContainText('فشل المسح');
  await recordTab.click();
  await expect(page.getByLabel('الاسم الكامل')).toHaveValue('ليلى سمير فهمي');
  await expect(page.getByLabel('الرقم القومي (14 رقم)')).toBeEditable();

  // Retry reads the same ID as the front; a new image reads another one.
  await docsTab.click();
  await page.getByRole('button', { name: 'إعادة المحاولة', exact: true }).click();
  await expect(backTab).toContainText('تم المسح · 1/2 حقول');
  await upload(page, 'back-2.png');
  await expect(backTab).toContainText('تم المسح · تعارض');

  await recordTab.click();
  await expect(page.getByText('1 تعارض يحتاج مراجعة')).toBeVisible();
  await expect(
    page.getByRole('button', { name: /البطاقة · الأمام:\s*29806170104513/ }),
  ).toBeVisible();
  const chooseBack = page.getByRole('button', { name: /البطاقة · الخلف:\s*29806170104521/ });
  await chooseBack.click();
  await expect(chooseBack).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('الرقم القومي (14 رقم)')).toHaveValue(backId);

  await chooseDepartment(page, 'الخياطة', true);
  await page.getByLabel('المسمى الوظيفي').fill('مشغل ماكينة');
  await page.getByLabel('تاريخ التعيين').fill('2027-01-04');
  await page.getByRole('checkbox').check();
  await expect(page.getByRole('button', { name: 'تأكيد التعيين' })).toBeEnabled();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  await page.screenshot({ path: info.outputPath('new-hire-back-ar-phone.jpg'), fullPage: true });
  await docsTab.click();
  await page.screenshot({
    path: info.outputPath('new-hire-back-tabs-ar-phone.jpg'),
    fullPage: true,
  });
});
