import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { choose } from './support/directory';
import { createEmployee, letters, type Created } from './support/employees';
import { apiQuiet, watchApi } from './support/network';
import { submitSignIn } from './support/sign-in';

/*
 * A month of payroll on screen: calculate, one-off line, approve, payslip, then accounting's review
 * (return with a reason, approve again, mark paid). HR's records are entered through the API, whose
 * own suite covers them. Synthetic employees only; each test has a past month of its own.
 */
async function signIn(page: Page, email: string, path: string) {
  const ar = path.startsWith('/ar/');
  watchApi(page);
  await page.goto(path);
  await page.getByLabel(ar ? 'البريد الإلكتروني' : 'Email').fill(email);
  await page.getByLabel(ar ? 'كلمة المرور' : 'Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: ar ? 'تسجيل الدخول' : 'Sign in' }));
  await expect(page.locator('.prMonths[aria-busy=false], section[aria-busy=false]')).toBeVisible();
}

/** An employee on 7,800.00 basic, so one day is 300.00. */
async function paidEmployee(
  request: APIRequestContext,
  name: string,
  pay: { allowances?: number; insured?: boolean } = {},
): Promise<Created> {
  const who = await createEmployee(request, name);
  const saved = await request.put(`/api/v1/hr/employees/${who.id}/pay`, {
    data: {
      basicSalary: 780_000,
      allowances: pay.allowances ?? 0,
      insuranceStatus: pay.insured ? 'INSURED' : 'NOT_INSURED',
      insuranceNumber: pay.insured ? who.nationalId.slice(-9) : null,
      insuredWage: pay.insured ? 780_000 : null,
      insuranceStartDate: pay.insured ? '2025-01-01' : null,
    },
  });
  expect(saved.status()).toBe(200);
  return who;
}

async function saveSheet(
  request: APIRequestContext,
  id: string,
  month: string,
  absentDates: number[],
) {
  const saved = await request.put(`/api/v1/hr/attendance/${id}/${month}`, {
    data: {
      workDays: 26,
      absentDates,
      paidLeaveDates: [],
      unpaidLeaveDates: [],
      lateEntries: [],
      earlyEntries: [],
      noPunchDays: [],
      missingPunchDays: [],
      overtimeEntries: [],
    },
  });
  expect(saved.status()).toBe(200);
}

/** A full month for everyone not recorded yet, such as employees another test left behind. */
async function fillMonth(request: APIRequestContext, month: string) {
  const filled = await request.post(`/api/v1/hr/attendance/${month}/fill`, {
    data: { workDays: 26 },
  });
  expect(filled.status()).toBe(200);
}

const row = (page: Page, who: Created) => page.getByRole('row').filter({ hasText: who.fullName });
const slipRow = (page: Page, label: string | RegExp) =>
  page.locator('.prSlip').getByRole('row').filter({ hasText: label });

test('A month is calculated, approved, returned by accounting, approved again and paid', async ({
  page,
  browser,
}) => {
  // June 2025: Fridays on 6, 13, 20 and 27, so 26 working days.
  const month = '2025-06';
  await signIn(page, 'hr@cottonil.example', '/en/payroll/runs');
  const tag = letters();
  const mona = await paidEmployee(page.request, `Mona ${tag}`, {
    allowances: 100_000,
    insured: true,
  });
  const adel = await paidEmployee(page.request, `Adel ${tag}`);
  // Adel's sheet is saved first; HR records the last working day (the 15th) only afterwards.
  await saveSheet(
    page.request,
    adel.id,
    month,
    [16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 28, 29, 30],
  );
  const left = await page.request.put(`/api/v1/hr/employees/${adel.id}/end-date`, {
    data: { endDate: '2025-06-15' },
  });
  expect(left.status()).toBe(200);

  await page.goto(`/en/payroll/runs/${month}`);
  await expect(page.getByRole('heading', { name: 'Not calculated yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Calculate', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Draft');
  await expect(row(page, mona)).toContainText('No attendance recorded');
  // The days after the 15th come off once: 13 × 300.00, half of the salary.
  await expect(row(page, adel).getByRole('cell').nth(1)).toHaveText('13/13');
  await expect(row(page, adel).getByRole('cell').nth(5)).toHaveText('EGP 3,900.00');

  // Approval is refused until everyone has attendance.
  const approve = page.getByRole('button', { name: 'Approve', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Approve June 2025?' });
  const confirm = dialog.getByRole('button', { name: 'Approve and send to accounting' });
  await approve.click();
  await confirm.click();
  await expect(page.locator('main [role="alert"]')).toContainText(
    'Some employees have no attendance recorded.',
  );
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Draft');

  await saveSheet(page.request, mona.id, month, [10]);
  await fillMonth(page.request, month);
  await page.getByRole('button', { name: 'Recalculate' }).click();
  // 7,800 + 1,000 − one day's 300; insurance 11% of 7,800; the fund 0.05% of 8,500.
  const monaCells = row(page, mona).getByRole('cell');
  await expect(monaCells.nth(1)).toHaveText('25/26');
  await expect(monaCells.nth(5)).toHaveText('EGP 8,500.00');
  await expect(monaCells.nth(9)).toHaveText('EGP 7,637.75');
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);

  // A one-off deduction comes off the net.
  await page.getByRole('button', { name: 'Add line' }).click();
  const line = page.getByRole('dialog', { name: 'One-off line' });
  await choose(page, 'Employee', `${mona.fullName} · ${mona.code}`);
  await choose(page, 'Type', 'Deduction · Advance repayment');
  await line.getByLabel('Amount').fill('500');
  await line.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(line).toBeHidden();
  await expect(monaCells.nth(9)).toHaveText('EGP 7,137.75');

  await approve.click();
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Approved — with accounting');
  // Approved: nothing on it can change, here or in HR.
  for (const name of ['Recalculate', 'Approve', 'Add line', 'Remove'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  const locked = await page.request.put(`/api/v1/hr/attendance/${mona.id}/${month}`, {
    data: { workDays: 26 },
  });
  expect(locked.ok()).toBe(false);

  // The payslip, from the employee's row.
  await row(page, mona).getByRole('link', { name: mona.fullName }).click();
  await expect(page).toHaveURL(`/en/payroll/runs/${month}/${mona.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payslip · June 2025');
  for (const [label, amount] of [
    ['Basic salary', 'EGP 7,800.00'],
    ['Fixed allowances', 'EGP 1,000.00'],
    ['Gross pay', 'EGP 8,800.00'],
    ['Absence · 1 day', 'EGP 300.00'],
    ['Social insurance (employee share)', 'EGP 858.00'],
    ['Martyrs’ fund', 'EGP 4.25'],
    ['Advance repayment', 'EGP 500.00'],
    ['Total deductions', 'EGP 1,662.25'],
  ] as const)
    await expect(slipRow(page, label)).toContainText(amount);
  await expect(page.locator('.prSlipNet')).toContainText('EGP 7,137.75');
  await page.goto(`/en/payroll/runs/${month}/${adel.id}`);
  await expect(slipRow(page, 'After the last working day · 13 days')).toContainText('EGP 3,900.00');
  await expect(slipRow(page, 'Absence')).toHaveCount(0);
  await expect(page.locator('.prSlipNet')).toContainText('EGP 3,898.05');

  // Accounting reviews with its own sign-in and returns the month with a reason.
  const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const desk = await context.newPage();
  await signIn(desk, 'accounting@cottonil.example', '/en/accounting/payroll');
  const listed = desk.getByRole('row').filter({ hasText: 'June 2025' });
  await expect(listed).toContainText('Approved — with accounting');
  await listed.getByRole('link', { name: 'June 2025' }).click();
  const taxed = row(desk, mona).getByRole('cell');
  await expect(taxed.nth(1)).toHaveText(mona.nationalId.slice(-9));
  await expect(taxed.nth(3)).toHaveText('EGP 8,500.00');
  await expect(taxed.nth(4)).toHaveText('EGP 858.00');
  await expect(taxed.nth(5)).toHaveText('EGP 1,462.50');
  await expect(taxed.nth(9)).toHaveText('EGP 7,137.75');
  await expect(row(desk, adel)).toContainText('Not insured');
  await desk.getByRole('button', { name: 'Return to payroll' }).click();
  const returning = desk.getByRole('dialog', { name: 'Return June 2025 to payroll' });
  const send = returning.getByRole('button', { name: 'Return', exact: true });
  await expect(send).toBeDisabled();
  const reason = `Check the advance ${tag}`;
  await returning.getByLabel('Reason').fill(reason);
  await send.click();
  await expect(desk.getByRole('heading', { name: 'Returned to payroll' })).toBeVisible();
  await desk.getByRole('link', { name: 'Back to payroll review' }).click();
  await expect(desk.locator('section[aria-busy=false]')).toBeVisible();
  await expect(listed).toHaveCount(0);

  // Payroll sees the reason, corrects the month and approves it again.
  await page.goto(`/en/payroll/runs/${month}`);
  await expect(page.getByRole('status').filter({ hasText: reason })).toBeVisible();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(monaCells.nth(9)).toHaveText('EGP 7,637.75');
  await approve.click();
  await confirm.click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Approved — with accounting');

  await desk.goto(`/en/accounting/payroll/${month}`);
  await expect(taxed.nth(9)).toHaveText('EGP 7,637.75');
  await desk.getByRole('button', { name: 'Mark paid' }).click();
  await expect(desk.getByRole('heading', { level: 1 })).toHaveText('June 2025 Paid');
  for (const name of ['Mark paid', 'Return to payroll'])
    await expect(desk.getByRole('button', { name })).toHaveCount(0);
  await context.close();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payroll · June 2025 Paid');
});

test('Arabic phone: a month is approved, its payslip read and accounting marks it paid', async ({
  page,
}) => {
  const month = '2025-07';
  await signIn(page, 'hr@cottonil.example', '/ar/payroll/runs');
  const who = await paidEmployee(page.request, `Hana ${letters()}`, { insured: true });
  await fillMonth(page.request, month);
  const fits = async () => {
    await apiQuiet(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
      false,
    );
  };
  await page.goto(`/ar/payroll/runs/${month}`);
  await page.getByRole('button', { name: 'احسب', exact: true }).click();
  await expect(row(page, who)).toBeVisible();
  await fits();
  await page.getByRole('button', { name: 'اعتماد', exact: true }).click();
  await page.getByRole('button', { name: 'اعتماد وإرسال إلى الحسابات' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('معتمد — لدى الحسابات');

  await row(page, who).getByRole('link', { name: who.fullName }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('قسيمة الراتب');
  await expect(slipRow(page, 'التأمينات الاجتماعية (حصة العامل)')).toContainText('858.00');
  // 7,800 − 858 − 0.05% of 7,800.
  await expect(page.locator('.prSlipNet')).toContainText('6,938.10');
  await fits();

  await page.goto(`/ar/accounting/payroll/${month}`);
  await expect(row(page, who)).toContainText('6,938.10');
  await fits();
  await page.getByRole('button', { name: 'تسجيل الصرف' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('مدفوع');
});
