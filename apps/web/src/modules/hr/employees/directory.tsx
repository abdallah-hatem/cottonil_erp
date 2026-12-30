'use client';
import { useId } from 'react';
import Link from 'next/link';
import {
  directoryFields,
  employeesPageSize,
  type DirectoryFilters,
  type EmployeeCard,
} from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { localName } from '@/shared/locale';
import { Pagination } from '@/shared/pagination';
import { usePagedList } from '@/shared/use-paged-list';
import { CreatedBanner } from './created-banner';
import { useDirectorySearch } from './directory-search';
import { useLabels } from './labels';
import { Filters } from './filters';
import { employeesPath, Failure, initials, StartPill } from './parts';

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
        {/* A name or job title in the other language keeps its direction, not its side of the card. */}
        <h3 id={nameId}>
          {/* The name's link covers the card body, so the whole card opens the details page. */}
          <Link className="cardName" href={href}>
            <bdi className="words">{p.fullName}</bdi>
          </Link>
        </h3>
        <div className="muted">
          <bdi className="words">{p.jobTitle}</bdi>
        </div>
        <div className="flex facts">
          <div className="grow">
            <small>{fields.nationalId}</small>
            <bdi dir="ltr">•••• {p.idSuffix}</bdi>
          </div>
          <div className="grow">
            <small>{t('Fingerprint ID', 'رقم البصمة')}</small>
            {p.fingerprintId ? (
              <bdi dir="ltr">{p.fingerprintId}</bdi>
            ) : (
              <span className="muted">{t('Not enrolled', 'غير مسجل')}</span>
            )}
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

function NewHireLink() {
  const { t, ar } = useLabels();
  return (
    <Link className="primary actionLink" href={'/' + (ar ? 'ar' : 'en') + '/hr/employees/new'}>
      <Icon name="plus" />
      {t('New hire', 'تعيين موظف جديد')}
    </Link>
  );
}

/** Nothing to show: nobody was found, or nobody has been hired yet. */
function Empty({ searched, clear }: { searched: boolean; clear: () => void }) {
  const { t } = useLabels();
  return (
    <div className="box empty">
      {searched ? (
        <>
          <h3>{t('No matching employees', 'لا توجد نتائج مطابقة')}</h3>
          <p>
            {t(
              'Try another name or code, or change the filters.',
              'جرّب اسمًا أو كودًا آخر، أو غيّر شروط البحث.',
            )}
          </p>
          <button type="button" onClick={clear}>
            {t('Clear search and filters', 'مسح البحث والشروط')}
          </button>
        </>
      ) : (
        <>
          <h3>{t('No employees yet', 'لا يوجد موظفون بعد')}</h3>
          <p>
            {t('Register the first new hire and they appear here.', 'سجّل أول موظف جديد ليظهر هنا.')}
          </p>
          <NewHireLink />
        </>
      )}
    </div>
  );
}

const everyone: DirectoryFilters = { q: '', match: 'all', rules: [] };

export function Directory() {
  const { t, ar } = useLabels();
  const { ready, filters, page, apply, goTo } = useDirectorySearch();
  const { q, ...rest } = filters;
  const size = employeesPageSize;
  const list = usePagedList<EmployeeCard>({
    path: ready ? employeesPath + '/search' : null,
    body: { ...(q ? { q } : {}), ...rest, page, limit: size },
    page,
    size,
  });
  const { rows, total, loading, failed } = list;
  const search = (next: DirectoryFilters) => {
    // The same search again asks again: someone may have been hired since.
    if (!apply(next)) list.reload();
  };
  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Employees', 'الموظفون')}</h1>
          <p>
            {t(
              'Find employees by name or code, or by personal details, department or hire date.',
              'ابحث عن الموظفين بالاسم أو الكود، أو بالبيانات الشخصية أو القسم أو تاريخ التعيين.',
            )}
          </p>
        </div>
        <Link className="nhBackLink" href={'/' + (ar ? 'ar' : 'en') + '/hr/departments'}>
          <Icon name="building" />
          {t('Departments', 'الأقسام')}
        </Link>
        <NewHireLink />
      </div>
      <CreatedBanner />
      <Filters
        key={ready ? 'ready' : 'pending'}
        columns={directoryFields}
        first="fullName"
        applied={filters}
        apply={search}
      />
      <section className="results" aria-busy={loading}>
        <div className="flex resultHead">
          <h2>{t('Search results', 'نتائج البحث')}</h2>
          {failed && total === null ? null : <div className="count">{total ?? '…'}</div>}
        </div>
        {failed ? (
          <Failure again={list.reload} />
        ) : loading && !rows?.length ? (
          <div className="grid" aria-hidden="true">
            {Array.from({ length: size }, (_, i) => (
              <div key={i} className="skeleton box" />
            ))}
          </div>
        ) : !rows?.length ? (
          <Empty searched={Boolean(q) || rest.rules.length > 0} clear={() => search(everyone)} />
        ) : (
          <div className={'grid' + (loading ? ' dim' : '')}>
            {rows.map((p) => (
              <Card key={p.id} person={p} />
            ))}
          </div>
        )}
        {/* Nothing has loaded, so there is nothing to page through: Retry is the only way on. */}
        {failed && total === null ? null : (
          <div className="box pgPanel">
            <Pagination page={page} size={size} total={total} busy={loading} onPage={goTo} />
          </div>
        )}
      </section>
    </>
  );
}
