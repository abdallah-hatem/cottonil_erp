'use client';
import { useId, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { EmployeeProfile } from '@cottonil/shared';
import { ApiError } from '@/lib/api';
import { Icon } from '@/shared/icon';
import { NotFound } from '@/shared/not-found';
import { usePageTitle } from '@/shared/page-title';
import { useDirectoryAddress } from './directory-search';
import { Documents } from './documents';
import { EndDateDialog, type EndDate } from './end-date';
import { useLabels } from './labels';
import { employeesPath, Failure, initials, StartPill, useRecord } from './parts';
import { PayCard } from './pay-card';

/** A label and its value; `kind` picks how the value reads in either direction. */
interface Item {
  label: string;
  value: ReactNode;
  /** `code`: an LTR code or figure in the mono face; `words`: text that keeps its own direction. */
  kind?: 'code' | 'words';
}

function DetailsCard({
  title,
  items,
  onEdit,
}: {
  title: string;
  items: Item[];
  onEdit?: () => void;
}) {
  const { t } = useLabels();
  const id = useId();
  return (
    <section className="box edCard" aria-labelledby={id}>
      {onEdit ? (
        <div className="flex">
          <h2 id={id} className="grow">
            {title}
          </h2>
          <button type="button" onClick={onEdit}>
            <Icon name="edit" />
            {t('Last working day', 'آخر يوم عمل')}
          </button>
        </div>
      ) : (
        <h2 id={id}>{title}</h2>
      )}
      <dl>
        {items.map(({ label, value, kind }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value === null || value === undefined || value === '' ? (
                <span className="muted">{t('Not set', 'غير محدد')}</span>
              ) : kind === 'code' ? (
                <bdi dir="ltr">{value}</bdi>
              ) : kind === 'words' ? (
                <bdi className="words">{value}</bdi>
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The page's shape while the profile loads: header, then the three cards. */
export function DetailsSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="skeleton edHeadSkeleton" />
      <div className="edGrid">
        {['edSkLong', 'edSkLong', 'edSkShort'].map((size, i) => (
          <div key={i} className={'skeleton ' + size} />
        ))}
      </div>
    </div>
  );
}

function Profile({ person: p }: { person: EmployeeProfile }) {
  const { t, fields, states, date, dateTime } = useLabels();
  const department = p.department.name;
  const [end, setEnd] = useState<EndDate>({ endDate: p.endDate, status: p.status });
  const [idExpiry, setIdExpiry] = useState(p.idExpiryDate);
  const [editingEnd, setEditingEnd] = useState(false);
  return (
    <>
      <header className="box edHead">
        <div className="avatar edAvatar" aria-hidden="true">
          {initials(p.fullName)}
        </div>
        <div className="grow">
          <h1>
            <bdi className="words">{p.fullName}</bdi>
          </h1>
          <p className="edLine">
            <bdi dir="ltr">{p.code}</bdi>
            <span className="edSep" aria-hidden="true">
              ·
            </span>
            <bdi className="words">{p.jobTitle}</bdi>
            <span className="edSep" aria-hidden="true">
              ·
            </span>
            <bdi className="words">{department}</bdi>
          </p>
        </div>
        <StartPill status={end.status} />
      </header>
      <div className="edGrid">
        <DetailsCard
          title={t('Personal', 'البيانات الشخصية')}
          items={[
            { label: t('Full name', 'الاسم الكامل'), value: p.fullName, kind: 'words' },
            { label: fields.nationalId, value: p.nationalId, kind: 'code' },
            { label: fields.birthDate, value: date(p.birthDate) },
            { label: fields.age, value: <bdi>{p.age}</bdi> },
            { label: t("Mother's name", 'اسم الأم'), value: p.motherName, kind: 'words' },
            {
              label: t('ID expiry date', 'تاريخ انتهاء البطاقة'),
              value: idExpiry && date(idExpiry),
            },
          ]}
        />
        <DetailsCard
          title={t('Job', 'الوظيفة')}
          onEdit={() => setEditingEnd(true)}
          items={[
            { label: fields.code, value: p.code, kind: 'code' },
            { label: fields.department, value: department, kind: 'words' },
            { label: fields.jobTitle, value: p.jobTitle, kind: 'words' },
            { label: fields.startDate, value: date(p.startDate) },
            ...(end.endDate
              ? [{ label: t('Last working day', 'آخر يوم عمل'), value: date(end.endDate) }]
              : []),
            { label: fields.status, value: states[end.status] },
          ]}
        />
        <DetailsCard
          title={t('Record', 'السجل')}
          items={[
            { label: t('Created by', 'أنشأه'), value: p.createdBy, kind: 'words' },
            {
              label: t('Created at', 'تاريخ الإنشاء'),
              value: p.createdAt && dateTime(p.createdAt),
            },
          ]}
        />
        <PayCard employeeId={p.id} pay={p.pay} level={p.level} />
      </div>
      <section className="box edCard edDocs" aria-labelledby="ed-docs">
        <h2 id="ed-docs">{t('Documents', 'المستندات')}</h2>
        <Documents
          employeeId={p.id}
          code={p.code}
          onChange={(next) => setIdExpiry(next.expiry.idCardBack)}
        />
      </section>
      {editingEnd ? (
        <EndDateDialog
          employeeId={p.id}
          startDate={p.startDate}
          endDate={end.endDate}
          onClose={() => setEditingEnd(false)}
          onSaved={(next) => {
            setEnd(next);
            setEditingEnd(false);
          }}
        />
      ) : null}
    </>
  );
}

/** An employee's full profile (§2), with HR's pay and last working day: opened from the directory, HR only. */
export function EmployeeDetails({ id }: { id: string }) {
  const { t, ar } = useLabels();
  const {
    record: person,
    error,
    again,
  } = useRecord<EmployeeProfile>(employeesPath + '/' + encodeURIComponent(id));
  usePageTitle(person?.fullName);
  // Back to the search, page and filters the directory was left with (§1).
  const back = {
    href: '/' + (ar ? 'ar' : 'en') + '/hr/employees' + useDirectoryAddress(),
    label: t('Back to employees', 'العودة للموظفين'),
  };
  // An unknown or malformed id, or a refused one, reads as not found (§2).
  if (error instanceof ApiError && [400, 403, 404].includes(error.status))
    return <NotFound back={back} />;
  return (
    <div className="edPage">
      {/* The workspace breadcrumb hides on narrow screens; this link takes its place there. */}
      <Link className="nhBackLink edBack" href={back.href}>
        <Icon name={ar ? 'caretRight' : 'caretLeft'} />
        {back.label}
      </Link>
      <section aria-busy={!person && !error} aria-live="polite">
        {error ? (
          <Failure again={again} />
        ) : person ? (
          <Profile person={person} />
        ) : (
          <DetailsSkeleton />
        )}
      </section>
    </div>
  );
}
