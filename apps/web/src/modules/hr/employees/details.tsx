'use client';
import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import type { EmployeeProfile, Religion } from '@cottonil/shared';
import { ApiError } from '@/lib/api';
import { Icon } from '@/shared/icon';
import { localName } from '@/shared/locale';
import { NotFound } from '@/shared/not-found';
import { usePageTitle } from '@/shared/page-title';
import { useDirectoryAddress } from './directory-search';
import { useLabels } from './labels';
import { employeesPath, Failure, initials, StartPill, useRecord } from './parts';

/** A label and its value; `kind` picks how the value reads in either direction. */
interface Item {
  label: string;
  value: ReactNode;
  /** `code`: an LTR code or figure in the mono face; `words`: text that keeps its own direction. */
  kind?: 'code' | 'words';
}

function DetailsCard({ title, items }: { title: string; items: Item[] }) {
  const { t } = useLabels();
  const id = useId();
  return (
    <section className="box edCard" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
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
        {['edSkLong', 'edSkLong', 'edSkShort', 'edSkShort'].map((size, i) => (
          <div key={i} className={'skeleton ' + size} />
        ))}
      </div>
    </div>
  );
}

function Profile({ person: p }: { person: EmployeeProfile }) {
  const { t, ar, fields, states, date, dateTime } = useLabels();
  const department = localName(p.department, ar);
  const religions: Record<Religion, string> = {
    muslim: t('Muslim', 'مسلم'),
    christian: t('Christian', 'مسيحي'),
    jewish: t('Jewish', 'يهودي'),
    other: t('Other', 'أخرى'),
  };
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
        <StartPill status={p.status} />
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
            { label: t('Religion', 'الديانة'), value: p.religion && religions[p.religion] },
          ]}
        />
        <DetailsCard
          title={t('National ID card', 'بطاقة الرقم القومي')}
          items={[
            { label: t('Address', 'العنوان'), value: p.address, kind: 'words' },
            {
              label: t('ID expiry date', 'تاريخ انتهاء البطاقة'),
              value: p.idExpiryDate && date(p.idExpiryDate),
            },
          ]}
        />
        <DetailsCard
          title={t('Job', 'الوظيفة')}
          items={[
            { label: fields.code, value: p.code, kind: 'code' },
            { label: fields.department, value: department, kind: 'words' },
            { label: fields.jobTitle, value: p.jobTitle, kind: 'words' },
            { label: fields.startDate, value: date(p.startDate) },
            { label: fields.status, value: states[p.status] },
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
      </div>
    </>
  );
}

/** An employee's full profile, read-only (§2): opened from the directory, HR only. */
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
