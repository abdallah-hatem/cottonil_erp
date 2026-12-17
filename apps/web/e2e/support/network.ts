import { expect, type Page, type Request } from '@playwright/test';

const pending = new WeakMap<Page, Set<Request>>();
const lastStart = new WeakMap<Page, number>();
const isApi = (request: Request) => new URL(request.url()).pathname.startsWith('/api/v1/');

/**
 * Starts counting the page's app API requests (`/api/v1/…`) in flight. Call once, before the page
 * loads (the sign-in helpers do). Background requests (fonts, images, Next.js prefetches) are not
 * counted: `networkidle` waits for those too and never settled in CI.
 */
export function watchApi(page: Page): void {
  if (pending.has(page)) return;
  const inFlight = new Set<Request>();
  pending.set(page, inFlight);
  lastStart.set(page, Date.now());
  page.on('request', (request) => {
    if (!isApi(request)) return;
    inFlight.add(request);
    lastStart.set(page, Date.now());
  });
  const done = (request: Request) => inFlight.delete(request);
  // Done once the response arrives: after a 401 the app reads only the refresh's body, so the
  // first response's body is never downloaded and `requestfinished` never fires for it.
  page.on('response', (response) => done(response.request()));
  page.on('requestfinished', done);
  page.on('requestfailed', done);
}

/**
 * Waits until no app API request is in flight and none has started for `quietMs`, so request
 * events have landed before a test asserts that nothing more was sent. On timeout it names the
 * requests still open.
 */
export async function apiQuiet(page: Page, quietMs = 500): Promise<void> {
  const inFlight = pending.get(page);
  if (!inFlight) throw new Error('apiQuiet: call watchApi(page) before the page loads');
  await expect
    .poll(
      () =>
        inFlight.size === 0 && Date.now() - (lastStart.get(page) ?? 0) >= quietMs
          ? 'quiet'
          : [...inFlight].map((r) => `${r.method()} ${new URL(r.url()).pathname}`).join(', ') ||
            'recent request',
      { message: 'app API requests still in flight', timeout: 15_000, intervals: [100] },
    )
    .toBe('quiet');
}
