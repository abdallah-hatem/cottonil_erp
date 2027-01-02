import { companyHeader, type ApiResponse } from '@cottonil/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(String(status));
    this.name = 'ApiError';
  }
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
}

/**
 * The company the screen belongs to, sent with every request about its records. When another tab has
 * moved the session to another company the API refuses the request (409 `COMPANY_CHANGED`), so a
 * save never lands in a company the person was not looking at.
 */
let company: string | null = null;
export function workIn(companyId: string | null) {
  // On the server one module serves everybody; only a browser has one company on screen.
  if (typeof window !== 'undefined') company = companyId;
}

/** Signing in, renewing and signing out answer a 401 themselves; a renewal cannot help them. */
const FINAL = ['auth/login', 'auth/refresh', 'auth/logout'];

let refreshing: Promise<Response> | undefined;
// Cookie rotation and sign-out must complete in order, including across tabs.
let queue = Promise.resolve();
async function sessionRequest(path: string, body: object) {
  const execute = () => send(path, null, body);
  if (navigator.locks) return navigator.locks.request('cottonil-session', execute);
  const result = queue.then(execute);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
function send(
  path: string,
  shown: string | null,
  body?: object | FormData,
  signal?: AbortSignal,
  options?: ApiOptions,
) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const method = options?.method ?? (body ? 'POST' : 'GET');
  const headers: Record<string, string> = { ...(options?.headers ?? {}) };
  if (body && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (shown && !path.startsWith('auth/')) headers[companyHeader] = shown;
  return fetch('/api/v1/' + path, {
    cache: 'no-store',
    signal,
    method,
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(body ? { body: isFormData ? body : JSON.stringify(body) } : {}),
  });
}
/** Sends a request, renewing an expired session once; throws `ApiError` for a refusal. */
async function request(
  path: string,
  body?: object | FormData,
  signal?: AbortSignal,
  options?: ApiOptions,
) {
  // Sent again after a renewal it is still the same company's: another tab may switch meanwhile.
  const shown = company;
  let res =
    path === 'auth/login' || path === 'auth/logout'
      ? await sessionRequest(path, (body as object) ?? {})
      : await send(path, shown, body, signal, options);
  if (res.status === 401 && !FINAL.includes(path)) {
    refreshing ??= sessionRequest('auth/refresh', {}).finally(() => {
      refreshing = undefined;
    });
    const refreshed = await refreshing;
    if (refreshed.ok) res = await send(path, shown, body, signal, options);
    else res = refreshed;
    if (res.status === 401 && !signal?.aborted) window.dispatchEvent(new Event('session-expired'));
  }
  if (!res.ok) {
    let code: string | undefined;
    try {
      const payload = (await res.json()) as { error?: unknown; message?: unknown };
      if (typeof payload.error === 'string' && payload.error) code = payload.error;
      else if (typeof payload.message === 'string' && payload.message) code = payload.message;
    } catch {
      // Non-JSON error body
    }
    if (code === 'COMPANY_CHANGED' && !signal?.aborted)
      window.dispatchEvent(new Event('company-changed'));
    // The screen offered it, so what this person may do has changed since.
    if (code === 'FORBIDDEN' && !signal?.aborted) window.dispatchEvent(new Event('access-changed'));
    throw new ApiError(res.status, code);
  }
  return res;
}
export async function api<T>(
  path: string,
  body?: object | FormData,
  signal?: AbortSignal,
  options?: ApiOptions,
) {
  const res = await request(path, body, signal, options);
  return (await res.json()) as ApiResponse<T> & { data: T };
}
/** A file the API keeps, with its type. */
export async function apiFile(path: string, signal?: AbortSignal) {
  return (await request(path, undefined, signal)).blob();
}
