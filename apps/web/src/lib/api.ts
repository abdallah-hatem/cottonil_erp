import type { ApiResponse } from '@cottonil/shared';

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
  method?: 'GET' | 'POST' | 'DELETE';
  headers?: Record<string, string>;
}

let refreshing: Promise<Response> | undefined;
// Cookie rotation and sign-out must complete in order, including across tabs.
let queue = Promise.resolve();
async function sessionRequest(path: string, body: object) {
  const execute = () => send(path, body);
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
  return fetch('/api/v1/' + path, {
    cache: 'no-store',
    signal,
    method,
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(body ? { body: isFormData ? body : JSON.stringify(body) } : {}),
  });
}
export async function api<T>(
  path: string,
  body?: object | FormData,
  signal?: AbortSignal,
  options?: ApiOptions,
) {
  let res =
    path === 'auth/login' || path === 'auth/logout'
      ? await sessionRequest(path, (body as object) ?? {})
      : await send(path, body, signal, options);
  if (res.status === 401 && (!path.startsWith('auth/') || path === 'auth/me')) {
    refreshing ??= sessionRequest('auth/refresh', {}).finally(() => {
      refreshing = undefined;
    });
    const refreshed = await refreshing;
    if (refreshed.ok) res = await send(path, body, signal, options);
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
    throw new ApiError(res.status, code);
  }
  return (await res.json()) as ApiResponse<T> & { data: T };
}
