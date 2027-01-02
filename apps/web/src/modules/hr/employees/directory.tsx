'use client';
import { useId, useState } from 'react';
import Link from 'next/link';
import {
  directoryFields,
  directoryViews,
  employeesPageSize,
  type DirectoryFilters,
  type DirectoryView,
  type EmployeeCard,
  type StartState,
} from '@cottonil/shared';
import { Icon } from '@/shared/icon';
import { Pagination } from '@/shared/pagination';
import { usePagedList } from '@/shared/use-paged-list';
import { CreatedBanner } from './created-banner';
import { DocumentsDialog } from './documents';
import { ExpiringDays } from './expiring-days';
import { useDirectorySearch } from './directory-search';
import { useFileLabels, useLabels } from './labels';
import { Filters } from './filters';
import { employeesPath, Failure, initials, StartPill } from './parts';

/** Why someone is on a documents tab. */
function Papers({ person: p, view }: { person: EmployeeCard; view: DirectoryView }) {
  const { t, date } = useLabels();
  const { kinds } = useFileLabels();
  if (view === 'missingDocs')
    return (
      <p className="papers">
        <b>{t('Missing', 'ناقص')}:</b> {p.missing.map((kind) => kinds[kind]).join(t(', ', '، '))}
      </p>
    );
  if (view === 'expiringDocs')
    return p.expiring.map(({ kind, expiryDate, expired }) => (
      <p key={kind} className={'papers' + (expired ? ' docExpired' : '')}>
        <b>{kind === 'idCardBack' ? t('ID card', 'البطاقة') : kinds[kind]}:</b>{' '}
        {expired ? t('expired', 'انتهت في') : t('expires', 'تنتهي في')} {date(expiryDate)}
      </p>
    ));
  return null;
}

function Card({
  person: p,
  view,
  onFiles,
}: {
  person: EmployeeCard;
  view: DirectoryView;
  onFiles: () => void;
}) {
  const { fields, date, t, employeeHref } = useLabels();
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
        <strong dir="auto">{p.department.name}</strong>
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
        <Papers person={p} view={view} />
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
            <small>{p.endDate ? t('Last working day', 'آخر يوم عمل') : fields.startDate}</small>
            {date(p.endDate ?? p.startDate)}
          </div>
          <div className="cardWays">
            <button
              type="button"
              className="cardView"
              aria-label={t('Files', 'الملفات') + ' ' + p.fullName}
              onClick={onFiles}
            >
              <Icon name="file" />
              {t('Files', 'الملفات')}
            </button>
            <Link className="cardView" href={href} aria-label={t('View', 'عرض') + ' ' + p.fullName}>
              {t('View', 'عرض')}
              <Icon name="caretRight" className="arrow" />
            </Link>
          </div>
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

/** Nothing to show: nobody was found, nobody has left, or nobody has been hired yet. */
function Empty({
  searched,
  view,
  clear,
}: {
  searched: boolean;
  view: DirectoryView;
  clear: () => void;
}) {
  const { t } = useLabels();
  const nobody = {
    archived: [
      t('Nobody is archived', 'لا يوجد أحد في الأرشيف'),
      t(
        'Employees move here when HR records their last working day.',
        'ينتقل الموظف إلى هنا عند تسجيل آخر يوم عمل له.',
      ),
    ],
    missingDocs: [
      t('No missing documents', 'لا توجد مستندات ناقصة'),
      t(
        'Every current employee has all the needed documents.',
        'كل الموظفين الحاليين لديهم المستندات المطلوبة.',
      ),
    ],
    expiringDocs: [
      t('No documents expiring soon', 'لا توجد مستندات تنتهي قريبًا'),
      t(
        'ID cards and military certificates appear here before they expire.',
        'تظهر هنا البطاقات وشهادات الخدمة العسكرية قبل انتهائها.',
      ),
    ],
  };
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
      ) : view !== 'current' ? (
        <>
          <h3>{nobody[view][0]}</h3>
          <p>{nobody[view][1]}</p>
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

/** The directory's tabs; a search stays as it is from one to the next. */
function Tabs({ view, show }: { view: DirectoryView; show: (view: DirectoryView) => void }) {
  const { t } = useLabels();
  const names: Record<DirectoryView, string> = {
    current: t('Current', 'الحاليون'),
    missingDocs: t('Missing docs', 'مستندات ناقصة'),
    expiringDocs: t('Expiring soon', 'تنتهي قريبًا'),
    archived: t('Archived', 'الأرشيف'),
  };
  return (
    <div className="viewTabs" role="tablist" aria-label={t('Employees', 'الموظفون')}>
      {directoryViews.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={tab === view}
          className={tab === view ? 'on' : ''}
          onClick={() => tab !== view && show(tab)}
        >
          {names[tab]}
        </button>
      ))}
    </div>
  );
}

/** Whoever has left is archived, so the current employees are never `left`. */
const currentStates: readonly StartState[] = ['started', 'upcoming'];
const everyone: DirectoryFilters = { q: '', match: 'all', rules: [] };

export function Directory() {
  const { t, ar } = useLabels();
  const { ready, filters, page, view, show, apply, goTo } = useDirectorySearch();
  const { q, ...rest } = filters;
  const size = employeesPageSize;
  const list = usePagedList<EmployeeCard>({
    path: ready ? employeesPath + '/search' : null,
    body: { ...(q ? { q } : {}), ...rest, view, page, limit: size },
    page,
    size,
  });
  const { rows, total, loading, failed } = list;
  const [filesOf, setFilesOf] = useState<EmployeeCard | null>(null);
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
      <Tabs view={view} show={show} />
      {view === 'expiringDocs' ? <ExpiringDays onSaved={list.reload} /> : null}
      <Filters
        key={ready ? 'ready' : 'pending'}
        columns={directoryFields}
        first="fullName"
        statuses={view === 'archived' ? undefined : currentStates}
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
          <Empty
            searched={Boolean(q) || rest.rules.length > 0}
            view={view}
            clear={() => search(everyone)}
          />
        ) : (
          <div className={'grid' + (loading ? ' dim' : '')}>
            {rows.map((p) => (
              <Card key={p.id} person={p} view={view} onFiles={() => setFilesOf(p)} />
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
      {filesOf ? (
        <DocumentsDialog
          employeeId={filesOf.id}
          code={filesOf.code}
          fullName={filesOf.fullName}
          onClose={(changed) => {
            setFilesOf(null);
            if (changed) list.reload();
          }}
        />
      ) : null}
    </>
  );
}
