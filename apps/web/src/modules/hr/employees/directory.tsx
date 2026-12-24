'use client';
import { useState, useEffect, useId } from 'react';
import Link from 'next/link';
import type { EmployeeCard, EmployeeSearch } from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { localName } from '@/shared/locale';
import { useLabels } from './labels';
import { Filters } from './filters';
import { employeesPath, Failure, initials, StartPill, useRecords } from './parts';
function Card({ person: p }: { person: EmployeeCard }) {
  const { fields, date, t, ar, employeeHref } = useLabels();
  const nameId = useId();
  // The band's shade follows the department, so a rename keeps its colour.
  const shade = Array.from(p.department.id).reduce((n, c) => n + c.charCodeAt(0), 0) % 3;
  const href = employeeHref(p.id);
  return (
    <article className={'box card shade' + shade} aria-labelledby={nameId}>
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
          <div className="avatar" aria-hidden="true">
            {initials(p.fullName)}
          </div>
          <StartPill status={p.status} />
        </div>
        <h3 id={nameId} dir="auto">
          {/* The name's link covers the card body, so the whole card opens the details page. */}
          <Link className="cardName" href={href}>
            {p.fullName}
          </Link>
        </h3>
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
          <Link className="cardView" href={href} aria-label={t('View', 'عرض') + ' ' + p.fullName}>
            {t('View', 'عرض')}
            <Icon name="caretRight" className="arrow" />
          </Link>
        </div>
      </div>
    </article>
  );
}
function Results({ query, go }: { query: EmployeeSearch; go: (page: number) => void }) {
  const { t } = useLabels();
  const { response, error, again } = useRecords<EmployeeCard[]>(employeesPath + '/search', query);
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
          {t('New hire', 'تعيين موظف جديد')}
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
