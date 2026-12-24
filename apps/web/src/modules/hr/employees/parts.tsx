'use client';
import { useEffect, useState } from 'react';
import type { StartState } from '@cottonil/shared';
import { api } from '@/lib/api';
import { LoadFailure } from '@/shared/load-failure';
import { useLabels } from './labels';

export const employeesPath = 'hr/employees';

/** Loads one record; `again` retries after a failure. */
export function useRecord<T>(path: string) {
  const [record, setRecord] = useState<T>();
  const [error, setError] = useState<unknown>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, undefined, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setRecord(r.data);
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(e ?? new Error('failed'));
      });
    return () => controller.abort();
  }, [path, attempt]);
  return {
    record,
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
    <div className="box">
      <LoadFailure
        text={t('Could not load employee data.', 'تعذر تحميل بيانات الموظفين.')}
        again={again}
      />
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
