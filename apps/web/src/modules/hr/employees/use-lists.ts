import { useEffect, useState } from 'react';
import type { ListItem } from '@cottonil/shared';
import { api } from '@/lib/api';

/** Hidden ones too: their employees are still found (§1). */
export const departmentsPath = 'hr/departments?includeHidden=true';
export const levelsPath = 'hr/levels?includeHidden=true';

/** A whole list, once a filter needs it: `undefined` while it loads, `null` when it could not. */
export function useWholeList(path: string, needed: boolean) {
  const [list, setList] = useState<readonly ListItem[] | null>();
  useEffect(() => {
    if (!needed) return;
    const controller = new AbortController();
    api<ListItem[]>(path, undefined, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setList(r.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setList(null);
      });
    return () => controller.abort();
  }, [path, needed]);
  return list;
}
