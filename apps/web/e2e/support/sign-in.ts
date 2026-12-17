import { test, type Locator, type Page } from '@playwright/test';

/**
 * Presses a sign-in button and, when the API refuses the attempt as too many (429, the login limit
 * of 10 a minute), waits out its `Retry-After` and presses again. The specs sign in far more often
 * than a person would; this keeps them inside the limit without changing it. Gives up after three
 * refusals so a limit that never lifts still fails the test.
 */
export async function submitSignIn(page: Page, button: Locator): Promise<void> {
  for (let refusals = 0; ; refusals++) {
    const answer = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/api/v1/auth/login'),
    );
    await button.click();
    const response = await answer;
    if (response.status() !== 429 || refusals === 3) return;
    const seconds = Number(response.headers()['retry-after'] ?? '60') + 1;
    test.info().setTimeout(test.info().timeout + (seconds + 10) * 1000);
    await page.waitForTimeout(seconds * 1000);
  }
}
