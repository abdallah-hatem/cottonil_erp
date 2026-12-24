'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/shared/icon';
import { useHydrated } from '@/shared/tab-store';
import { useLabels } from './labels';

/** Written by the new-hire form as it returns here. */
const KEY = 'cottonil-created-employee';
interface Created {
  id?: string;
  code: string;
  fullName: string;
}
function readCreated(): Created | null {
  try {
    const { id, code, fullName } = JSON.parse(
      window.sessionStorage.getItem(KEY) ?? '{}',
    ) as Partial<Created>;
    return code && fullName ? { id, code, fullName } : null;
  } catch {
    return null;
  }
}

/** "Employee … registered", once, after a hire: only the browser knows of it, never the server. */
export function CreatedBanner() {
  return useHydrated() ? <Banner /> : null;
}

function Banner() {
  const { ar, t, employeeHref } = useLabels();
  const [created, setCreated] = useState(readCreated);
  useEffect(() => {
    try {
      window.sessionStorage.removeItem(KEY);
    } catch {
      // It was never stored.
    }
  }, []);
  if (!created) return null;
  // The name keeps its own direction, so "Jr." never loses its full stop to the Arabic around it.
  const name = <bdi className="words">{created.fullName}</bdi>;
  const code = <bdi className="words">{created.code}</bdi>;
  return (
    <div role="status" className="bannerOk flex">
      <span className="grow">
        {ar ? (
          <>
            تم تسجيل الموظف {name} بنجاح ({code}).
          </>
        ) : (
          <>
            Employee {name} registered ({code}).
          </>
        )}
      </span>
      {created.id ? (
        <Link className="bannerLink" href={employeeHref(created.id)}>
          {t('Open record', 'فتح السجل')}
        </Link>
      ) : null}
      <button type="button" aria-label={t('Dismiss', 'إغلاق')} onClick={() => setCreated(null)}>
        <Icon name="close" />
      </button>
    </div>
  );
}
