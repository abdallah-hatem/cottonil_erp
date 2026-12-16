import type { ApiResponse } from '@cottonil/shared';
let refreshing: Promise<Response> | undefined;
function send(path: string, body?: object, signal?: AbortSignal) {
  return fetch('/api/v1/' + path, {
    cache: 'no-store',
    signal,
    method: body ? 'POST' : 'GET',
    ...(body
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });
}
export async function api<T>(path: string, body?: object, signal?: AbortSignal) {
  let res = await send(path, body, signal);
  if (res.status === 401 && (!path.startsWith('auth/') || path === 'auth/me')) {
    refreshing ??= send('auth/refresh', {}).finally(() => {
      refreshing = undefined;
    });
    const refreshed = await refreshing;
    if (refreshed.ok) res = await send(path, body, signal);
    else res = refreshed;
    if (res.status === 401) window.dispatchEvent(new Event('session-expired'));
  }
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as ApiResponse<T> & { data: T };
}
