import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { submitSignIn } from './support/sign-in';

/*
 * The sign-in limit as a browser meets it (§1): through the web server's rewrite, which passes a
 * caller's own X-Forwarded-For on to the API. The API halves are in apps/api/test/hardening-hr.e2e.ts.
 */
test('an account gets 10 sign-in attempts a minute through the web server, whatever X-Forwarded-For says; another account still signs in', async ({
  page,
}) => {
  // Nobody's account, so no other test waits for it.
  const email = `${randomUUID()}@cottonil.example`;
  const attempt = (n: number) =>
    page.request.post('/api/v1/auth/login', {
      headers: { 'X-Forwarded-For': `203.0.113.${n}` },
      data: { email, password: 'wrong' },
    });
  for (let n = 1; n <= 10; n++) expect((await attempt(n)).status()).toBe(401);
  const refused = await attempt(11);
  expect(refused.status()).toBe(429);
  expect((await refused.json()).error).toBe('RATE_LIMITED');
  expect(Number(refused.headers()['retry-after'])).toBeGreaterThan(0);

  await page.goto('/en/hr/employees');
  await page.getByLabel('Email').fill('hr@cottonil.example');
  await page.getByLabel('Password').fill(process.env.DEMO_PASSWORD!);
  await submitSignIn(page, page.getByRole('button', { name: 'Sign in' }));
  await expect(page.getByLabel('Email')).toHaveCount(0);
});
