'use client';
import { useEffect, useState } from 'react';
import type { EmployeeSearch, Meta, StartState } from '@cottonil/shared';
import { api } from '@/lib/api';
import { useLabels } from './labels';

export const employeesPath = 'hr/employees';

/** Loads `path` (with `query` as the body, for searches); `again` retries after a failure. */
export function useRecords<T>(path: string, query?: EmployeeSearch) {
  const [response, setResponse] = useState<{ data: T; meta?: Meta }>();
  const [error, setError] = useState<unknown>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, query, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setResponse(r);
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(e ?? new Error('failed'));
      });
    return () => controller.abort();
  }, [path, query, attempt]);
  return {
    response,
    error,
    again: () => {
      setError(undefined);
      retry(attempt + 1);
    },
  };
}

export function Failure({ again }: { again: () => void }) {
  const { t } = useLabels();
  return (
    <div role="alert" className="empty box">
      <p>{t('Could not load employee data.', 'تعذر تحميل بيانات الموظفين.')}</p>
      <button onClick={again}>{t('Retry', 'إعادة المحاولة')}</button>
    </div>
  );
}

/** Up to two initials from a full name, for the avatar (no photos are kept). */
export function initials(fullName: string) {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join(' ');
}

/** The start-state pill: started, or upcoming (start date after today in Cairo, §1). */
export function StartPill({ status }: { status: StartState }) {
  const { states } = useLabels();
  return <div className={'status ' + (status === 'upcoming' ? 'away' : '')}>{states[status]}</div>;
}
