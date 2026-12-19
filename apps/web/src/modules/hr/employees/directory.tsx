'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Dialog } from 'radix-ui';
import {
  employeeFields,
  type EmployeeCard,
  type EmployeeProfile,
  type EmployeeSearch,
  type Meta,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { Icon } from '@/shared/icon';
import { localName } from '@/shared/locale';
import { useLabels } from './labels';
import { Filters } from './filters';
const base = 'hr/employees';
function useRecords<T>(path: string, query?: EmployeeSearch) {
  const [response, setResponse] = useState<{ data: T; meta?: Meta }>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, query, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setResponse(r);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [path, query, attempt]);
  return {
    response,
    error,
    again: () => {
      setError(false);
      retry(attempt + 1);
    },
  };
}
function Failure({ again }: { again: () => void }) {
  const { t } = useLabels();
  return (
    <div role="alert" className="empty box">
      <p>{t('Could not load employee data.', 'تعذر تحميل بيانات الموظفين.')}</p>
      <button onClick={again}>{t('Retry', 'إعادة المحاولة')}</button>
    </div>
  );
}
function Profile({ id }: { id: string }) {
  const { fields, states, date, t, ar } = useLabels();
  const { response, error, again } = useRecords<EmployeeProfile>(base + '/' + id);
  const person = response?.data;
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="overlay" />
      <Dialog.Content className="profile box" aria-describedby={undefined} dir={ar ? 'rtl' : 'ltr'}>
        <div className="flex">
          <Dialog.Title className="grow">
            {person?.fullName ?? t('Employee details', 'بيانات الموظف')}
          </Dialog.Title>
          <Dialog.Close aria-label={t('Close', 'إغلاق')}>
            <Icon name="close" />
          </Dialog.Close>
        </div>
        {error ? (
          <Failure again={again} />
        ) : person ? (
          <div className="details">
            {employeeFields
              .filter((k) => k !== 'fullName')
              .map((k) => (
                <section className="flex" key={k}>
                  <span className="muted">{fields[k]}</span>
                  <bdi>
                    {k === 'startDate' || k === 'birthDate'
                      ? date(person[k])
                      : k === 'status'
                        ? states[person.status]
                        : k === 'department'
                          ? localName(person.department, ar)
                          : person[k]}
                  </bdi>
                </section>
              ))}
          </div>
        ) : (
          <div className="skeleton" />
        )}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
function Card({ person: p }: { person: EmployeeCard }) {
  const { fields, states, date, ar } = useLabels();
  const initials = p.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join(' ');
  // The band's shade follows the department, so a rename keeps its colour.
  const shade = Array.from(p.department.id).reduce((n, c) => n + c.charCodeAt(0), 0) % 3;
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={'box card shade' + shade}>
        <div className="band">
          <svg
            viewBox="0 0 280 60"
            aria-hidden="true"
            preserveAspectRatio="none"
            fill="none"
            stroke="currentColor"
          >
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                d={'M0 85 Q85 ' + (12 + i * 4) + ' 163 ' + (38 + i * 3) + ' T300 ' + (4 + i * 3)}
              />
            ))}
          </svg>
          <strong dir="auto">{localName(p.department, ar)}</strong>
          <bdi>{p.code}</bdi>
        </div>
        <div className="person">
          <div className="flex">
            <div className="avatar">{initials}</div>
            <div className={'status ' + (p.status === 'upcoming' ? 'away' : '')}>
              {states[p.status]}
            </div>
          </div>
          <h3 dir="auto">{p.fullName}</h3>
          <div className="muted" dir="auto">
            {p.jobTitle}
          </div>
          <div className="flex facts">
            <div className="grow">
              <small>{fields.nationalId}</small>
              <bdi dir="ltr">•••• {p.idSuffix}</bdi>
            </div>
            <div className="grow">
              <small>{fields.startDate}</small>
              {date(p.startDate)}
            </div>
            <Icon name="caretRight" className="arrow" />
          </div>
        </div>
      </Dialog.Trigger>
      {open && <Profile id={p.id} />}
    </Dialog.Root>
  );
}
function Results({ query, go }: { query: EmployeeSearch; go: (page: number) => void }) {
  const { t } = useLabels();
  const { response, error, again } = useRecords<EmployeeCard[]>(base + '/search', query);
  if (error) return <Failure again={again} />;
  const pages = Math.max(1, Math.ceil((response?.meta?.total ?? 0) / query.limit));
  return (
    <section aria-live="polite" aria-busy={!response}>
      <div className="flex resultHead">
        <h2>{t('Search results', 'نتائج البحث')}</h2>
        <div className="count">{response?.meta?.total ?? '…'}</div>
      </div>
      {!response ? (
        <div className="grid">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton box" />
          ))}
        </div>
      ) : !response.data.length ? (
        <div className="box empty">
          <h3>{t('No matching employees', 'لا توجد نتائج مطابقة')}</h3>
          <p>{t('Try clearing filters and pressing Search.', 'جرّب مسح الشروط ثم اضغط على بحث.')}</p>
        </div>
      ) : (
        <div className="grid">
          {response.data.map((p) => (
            <Card key={p.id} person={p} />
          ))}
        </div>
      )}
      <div className="flex pager">
        <button disabled={query.page <= 1 || !response} onClick={() => go(query.page - 1)}>
          {t('Previous', 'السابق')}
        </button>
        <bdi>
          {query.page} / {pages}
        </bdi>
        <button disabled={query.page >= pages || !response} onClick={() => go(query.page + 1)}>
          {t('Next', 'التالي')}
        </button>
      </div>
    </section>
  );
}
export function Directory() {
  const { t, ar } = useLabels();
  const [query, setQuery] = useState<EmployeeSearch>({
    page: 1,
    limit: 12,
    match: 'all',
    rules: [],
  });
  const [revision, setRevision] = useState(0);
  const [createdBanner, setCreatedBanner] = useState<{ code: string; fullName: string } | null>(
    () => {
      if (typeof window === 'undefined') return null;
      try {
        const raw = window.sessionStorage.getItem('cottonil-created-employee');
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { code?: string; fullName?: string };
        return parsed.code && parsed.fullName
          ? { code: parsed.code, fullName: parsed.fullName }
          : null;
      } catch {
        return null;
      }
    },
  );
  useEffect(() => {
    if (!createdBanner) return;
    try {
      window.sessionStorage.removeItem('cottonil-created-employee');
    } catch {
      // Ignore storage errors
    }
  }, [createdBanner]);
  function apply(q: EmployeeSearch) {
    setQuery(q);
    setRevision((r) => r + 1);
  }
  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Employees', 'الموظفون')}</h1>
          <p>
            {t(
              'Find employees by personal details, department or hire date.',
              'ابحث عن الموظفين بالبيانات الشخصية أو القسم أو تاريخ التعيين.',
            )}
          </p>
        </div>
        <Link className="nhBackLink" href={'/' + (ar ? 'ar' : 'en') + '/hr/departments'}>
          <Icon name="building" />
          {t('Departments', 'الأقسام')}
        </Link>
        <Link className="primary actionLink" href={'/' + (ar ? 'ar' : 'en') + '/hr/employees/new'}>
          <Icon name="plus" />
          {t('New hire', 'إضافة موظف')}
        </Link>
      </div>
      {createdBanner && (
        <div role="status" className="bannerOk flex">
          <span className="grow">
            {t(
              `Employee ${createdBanner.fullName} registered (${createdBanner.code}).`,
              `تم تسجيل الموظف ${createdBanner.fullName} بنجاح (${createdBanner.code}).`,
            )}
          </span>
          <button
            type="button"
            aria-label={t('Dismiss', 'إغلاق')}
            onClick={() => setCreatedBanner(null)}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      <Filters apply={apply} />
      <Results key={revision} query={query} go={(page) => apply({ ...query, page })} />
    </>
  );
}
