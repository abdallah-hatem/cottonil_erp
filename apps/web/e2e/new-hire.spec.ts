import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { submitSignIn } from './support/sign-in';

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

async function syntheticDocumentPng(page: Page, lines: string[]): Promise<Buffer> {
  const dataUrl = await page.evaluate((textLines) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1300;
    canvas.height = 95 * textLines.length + 60;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000000';
    ctx.font = '60px Arial, sans-serif';
    textLines.forEach((line, i) => ctx.fillText(line, 60, 90 + i * 95));
    return canvas.toDataURL('image/png');
  }, lines);
  return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
}

test('Scenario 1: real local OCR dual scan, confirmation, EMP banner and masked card', async ({
  page,
}, info) => {
  await signIn(page, 'en');
  await page.getByRole('link', { name: 'New hire' }).click();
  await expect(page.getByRole('heading', { name: 'Register new hire', level: 1 })).toBeVisible();

  const idPng = await syntheticDocumentPng(page, [
    'Name: Youssef Mahmoud Hassan',
    'National ID: 91000000001001',
    'DOB: 1998-05-14',
  ]);
  const certPng = await syntheticDocumentPng(page, [
    'Father ID: 27000000000001',
    'Child ID: 91000000001001',
    'Name: Youssef Mahmoud Hassan',
    'DOB: 1998-05-14',
  ]);

  await page.locator('input[type=file]').setInputFiles({
    name: 'nid.png',
    mimeType: 'image/png',
    buffer: idPng,
  });
  await expect(page.getByLabel('National ID (14 digits)')).toHaveValue('91000000001001', {
    timeout: 20000,
  });

  await page.getByRole('tab', { name: /Birth certificate/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'cert.png',
    mimeType: 'image/png',
    buffer: certPng,
  });
  await expect(page.getByText('Matches both').first()).toBeVisible({ timeout: 20000 });

  await page.getByLabel('Department').fill('Cutting');
  await page.getByLabel('Job title').fill('Pattern Cutter');
  await page.getByLabel('Start date').fill('2026-12-20');
  await page.getByRole('checkbox').check();
  await page.screenshot({ path: info.outputPath('new-hire-desktop.jpg'), fullPage: true });

  await page.getByRole('button', { name: 'Confirm hire' }).click();
  await expect(page.getByRole('heading', { name: 'Employees', level: 1 })).toBeVisible();
  await expect(page.locator('main .bannerOk[role="status"]')).toContainText(/EMP-\d+/);

  await page.getByLabel('Value', { exact: true }).fill('91000000001001');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const card = page.getByRole('button', { name: /Youssef Mahmoud Hassan/ });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('91000000001001');
  await expect(card).toContainText('1001');
});

test('Scenarios 3 & 5: cross-document conflict resolution and rescan preserving manual edits', async ({
  page,
}, info) => {
  await signIn(page, 'en');
  await page.goto('/en/hr/employees/new');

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
  await page.getByLabel('Department').fill('Sewing');
  await page.getByLabel('Job title').fill('Line Supervisor');
  await page.getByLabel('Start date').fill('2027-01-02');
  await page.getByRole('checkbox').check();
  await expect(page.getByRole('button', { name: 'Confirm hire' })).toBeDisabled();
  await page.screenshot({ path: info.outputPath('new-hire-conflict.jpg'), fullPage: true });

  // Resolve fullName manually and birthDate via source chip
  await page.getByLabel('Full name').fill('Karim Adel Manual Edit');
  await page.getByRole('button', { name: /Cert:.*1995-11-08/ }).click();
  await expect(page.getByRole('button', { name: 'Confirm hire' })).toBeEnabled();

  // Replace National ID image — manual fullName edit must be preserved
  await page.getByRole('tab', { name: /National ID/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'id2.png',
    mimeType: 'image/png',
    buffer: sample,
  });
  await expect(page.getByLabel('Full name')).toHaveValue('Karim Adel Manual Edit');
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
      department: 'Finance',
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
  await page.getByLabel('Department').fill('Maintenance');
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
  await expect(page.locator('main [role="alert"]').last()).toContainText(/already exists/i);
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

  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        statusCode: 200,
        data: { userId: randomUUID(), displayName: 'Payroll Only', permissions: ['payroll'] },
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
  await page.getByRole('link', { name: 'إضافة موظف' }).click();
  await expect(page.getByRole('heading', { name: 'تسجيل موظف جديد', level: 1 })).toBeVisible();

  // Switch to Employee record tab on phone
  await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
  const submitBtn = page.getByRole('button', { name: 'تأكيد التعيين' });
  await expect(submitBtn).toBeDisabled();

  await page.getByLabel('الاسم الكامل').fill('مريم طارق عبد الرحمن');
  await page.getByLabel('الرقم القومي (14 رقم)').fill('٩٤٠٠٠٠٠٠٠٠٤٠٠٤');
  await page.getByLabel('تاريخ الميلاد').fill('2001-08-22');
  await page.getByLabel('القسم').fill('الجودة');
  await page.getByLabel('المسمى الوظيفي').fill('مراقب جودة');
  await expect(submitBtn).toBeDisabled();

  await page.getByLabel('تاريخ التعيين').fill('2026-12-21');
  await expect(submitBtn).toBeDisabled();

  // Switch back to Documents tab, toggle EN and back to AR — edits must survive
  await page.getByRole('tab', { name: /المستندات/ }).click();
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'Register new hire', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'ع', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  await page.getByRole('tab', { name: /بيانات الموظف/ }).click();
  await expect(page.getByLabel('الاسم الكامل')).toHaveValue('مريم طارق عبد الرحمن');
  await expect(page.getByLabel('القسم')).toHaveValue('الجودة');
  await page.getByRole('checkbox').check();
  await expect(submitBtn).toBeEnabled();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(overflow).toBe(false);
  await page.screenshot({ path: info.outputPath('new-hire-ar-phone.jpg'), fullPage: true });

  await submitBtn.click();
  await expect(page.getByRole('heading', { name: 'الموظفون', level: 1 })).toBeVisible();
  await expect(page.locator('main .bannerOk[role="status"]')).toContainText(/EMP-\d+/);
});
