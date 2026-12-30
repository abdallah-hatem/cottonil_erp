'use client';
import { useCallback, useEffect, useState } from 'react';
import type { Meta } from '@cottonil/shared';
import { api, ApiError } from '@/lib/api';

/**
 * One GET the screen shows (a POST with `body`, for a search with filters): `data` once loaded (kept while a reload runs), `failed` with the
 * status when it fails, `reload` to ask again and `set` to show what a write returned.
 */
export function useData<T>(path: string | null, body?: object) {
  const [state, setState] = useState<{ key: string; data: T; meta?: Meta } | null>(null);
  const [failure, setFailure] = useState<{ key: string; status: number } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const sent = body && JSON.stringify(body);
  const key = JSON.stringify([path, sent, attempt]);

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    api<T>(path, sent && JSON.parse(sent), controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setState({ key, data: res.data, meta: res.meta });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setFailure({ key, status: err instanceof ApiError ? err.status : 0 });
      });
    return () => controller.abort();
  }, [path, sent, key]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const set = useCallback(
    (data: T) => setState((s) => ({ key: s?.key ?? '', data, meta: s?.meta })),
    [],
  );
  const failedNow = failure?.key === key ? failure.status : null;
  return {
    data: state?.data ?? null,
    meta: state?.meta,
    loading: path !== null && state?.key !== key && failedNow === null,
    failed: failedNow !== null,
    status: failedNow,
    reload,
    set,
  };
}

/** The API's error code, or the HTTP status for an error without one. */
export function errorCode(err: unknown): string {
  if (err instanceof ApiError) return err.code ?? String(err.status);
  return 'NETWORK';
}
