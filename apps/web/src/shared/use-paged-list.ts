'use client';
import { useEffect, useState } from 'react';
import type { Meta } from '@cottonil/shared';
import { api } from '@/lib/api';
import { changeAddress, pageValue } from './address';

/**
 * One page of a list the API pages. The rows on screen stay while the next page loads (`loading`:
 * dim them) and give way to an error when it fails (`failed`: offer `reload`); the total stays, so
 * the pager still works. A page past the end goes to the last one.
 */
export function usePagedList<T extends { id: string }>({
  path,
  body,
  page,
  size,
}: {
  /** The page's request, or `null` until it can be made. */
  path: string | null;
  /** Sent as a POST, for a search with filters. */
  body?: object;
  page: number;
  size: number;
}) {
  const [result, setResult] = useState<{ key: string; rows: T[]; meta?: Meta } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const sent = body && JSON.stringify(body);
  const key = JSON.stringify([path, sent, attempt]);

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    api<T[]>(path, sent && JSON.parse(sent), controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const last = Math.max(1, Math.ceil((res.meta?.total ?? 0) / size));
        if (page > last) changeAddress({ page: pageValue(last) }, 'replace');
        else setResult({ key, rows: res.data, meta: res.meta });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailedKey(key);
      });
    return () => controller.abort();
  }, [path, sent, page, size, key]);

  const failed = failedKey === key;
  return {
    /** `null` until something has loaded. */
    rows: result?.rows ?? null,
    total: result ? (result.meta?.total ?? result.rows.length) : null,
    failed,
    loading: !failed && result?.key !== key,
    reload: () => setAttempt((n) => n + 1),
    /** Puts an edited item in place of the one on screen. */
    replace: (item: T) =>
      setResult((r) => r && { ...r, rows: r.rows.map((i) => (i.id === item.id ? item : i)) }),
  };
}
