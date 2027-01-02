'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/shared/icon';
import { useHydrated, useTab } from '@/shared/tab-store';
import { useLabels } from './labels';

/** The tab keeps the last hire by this name, for whoever made it, in that company only. */
export const CREATED = 'created-employee';
export interface Created {
  id?: string;
  code: string;
  fullName: string;
  /** Files that could not be kept after the hire was saved. */
  unsaved?: number;
}

/** "Employee … registered", once, after a hire: only the browser knows of it, never the server. */
export function CreatedBanner() {
  return useHydrated() ? <Banner /> : null;
}

function Banner() {
  const { ar, t, employeeHref } = useLabels();
  const tab = useTab();
  const [created, setCreated] = useState(() => tab.read<Created>(CREATED));
  useEffect(() => tab.write(CREATED, null), [tab]);
  if (!created) return null;
  // The name keeps its own direction, so "Jr." never loses its full stop to the Arabic around it.
  const name = <bdi className="words">{created.fullName}</bdi>;
  const code = <bdi className="code">{created.code}</bdi>;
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
        {created.unsaved ? (
          <strong className="bannerWarn">
            {t(
              `Files not saved: ${created.unsaved}. Open the record to upload them again.`,
              `ملفات لم تُحفظ: ${created.unsaved}. افتح السجل لرفعها مرة أخرى.`,
            )}
          </strong>
        ) : null}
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
