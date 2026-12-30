'use client';
import { useState } from 'react';
import Link from 'next/link';
import {
  attendanceFields,
  type DailyAttendanceRow,
  type NoPunchReason,
  type SearchFilters,
} from '@cottonil/shared';
import { DatePicker } from '@/shared/date-picker';
import { minutesText, shortDate, today, weekdayName } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { localName, useText } from '@/shared/locale';
import { Pagination } from '@/shared/pagination';
import { useData } from '@/shared/use-data';
import { Filters } from '../employees/filters';

const SIZE = 50;
type Search = SearchFilters<(typeof attendanceFields)[number]>;
const everyone: Search = { q: '', match: 'all', rules: [] };

const utc = (date: string) => new Date(date + 'T00:00:00Z');
/** A real `YYYY-MM-DD` date: the field also holds one still being typed. */
const isDate = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) &&
  !Number.isNaN(utc(text).getTime()) &&
  utc(text).toISOString().startsWith(text);
const step = (date: string, days: number) =>
  new Date(utc(date).getTime() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * HR → Attendance: who came in on the chosen day, with their first punch in and last punch out,
 * earliest arrival first. Read live from the fingerprint punches; the month sheet payroll uses is
 * a screen of its own. The search and filters are the employee directory's with the day's own
 * columns, and stay when the day changes.
 */
export function DailyAttendance() {
  const { t, ar } = useText();
  const [typed, setTyped] = useState(today);
  const [date, setDate] = useState(typed);
  const [filters, setFilters] = useState(everyone);
  const [page, setPage] = useState(1);

  function choose(next: string) {
    setTyped(next);
    if (!isDate(next) || next > today()) return;
    setDate(next);
    setPage(1);
  }

  const list = useData<DailyAttendanceRow[]>('hr/attendance/daily', {
    date,
    ...filters,
    page,
    limit: SIZE,
  });
  const searched = Boolean(filters.q) || filters.rules.length > 0;
  function search(next: Search) {
    // The same search again asks again: someone may have come in since.
    const same = JSON.stringify(next) === JSON.stringify(filters);
    if (page === 1 && same) return list.reload();
    setFilters(next);
    setPage(1);
  }
  const rows = list.data;
  const lang = ar ? '/ar' : '/en';
  const reasons: Record<NoPunchReason, string> = {
    PAID_LEAVE: t('Paid leave', 'إجازة مدفوعة'),
    UNPAID_LEAVE: t('Unpaid leave', 'إجازة بدون أجر'),
    REST_DAY: t('Rest day', 'يوم راحة'),
    NOT_ENROLLED: t('No fingerprint ID', 'ليس له رقم بصمة'),
    NO_PUNCH: t('No punch', 'لا توجد بصمة'),
  };

  return (
    <>
      <div className="flex head prHead">
        <div className="grow">
          <h1>{t('Attendance', 'الحضور والانصراف')}</h1>
          <p>
            {t(
              'Who came in each day, with the first punch in and the last punch out.',
              'من حضر كل يوم، مع أول بصمة حضور وآخر بصمة انصراف.',
            )}
          </p>
        </div>
        <Link className="nhBackLink" href={`${lang}/hr/attendance/month`}>
          <Icon name="calendar" />
          {t('Month sheet', 'كشف الشهر')}
        </Link>
        <Link className="nhBackLink" href={`${lang}/hr/attendance/devices`}>
          <Icon name="idCard" />
          {t('Fingerprint machines', 'أجهزة البصمة')}
        </Link>
      </div>
      <Filters columns={attendanceFields} first="fullName" applied={filters} apply={search} />
      <section className="box lmPanel" aria-busy={list.loading}>
        <div className="lmTools atTools">
          <div className="atDay">
            <button
              type="button"
              aria-label={t('Previous day', 'اليوم السابق')}
              onClick={() => choose(step(date, -1))}
            >
              <Icon name={ar ? 'caretRight' : 'caretLeft'} />
            </button>
            <DatePicker
              value={typed}
              onChange={choose}
              placeholder="YYYY-MM-DD"
              ariaLabel={t('Day', 'اليوم')}
              max={today()}
              ariaInvalid={typed !== date}
            />
            <button
              type="button"
              aria-label={t('Next day', 'اليوم التالي')}
              disabled={date >= today()}
              onClick={() => choose(step(date, 1))}
            >
              <Icon name={ar ? 'caretLeft' : 'caretRight'} />
            </button>
          </div>
          <h2 className="atDate">
            {weekdayName(utc(date).getUTCDay(), ar)} · {shortDate(date, ar)}
          </h2>
          <button type="button" disabled={list.loading} onClick={list.reload}>
            <Icon name="retry" />
            {t('Refresh', 'تحديث')}
          </button>
        </div>
        {list.failed ? (
          <LoadFailure
            text={t('Could not load attendance.', 'تعذر تحميل الحضور.')}
            again={list.reload}
          />
        ) : rows && rows.length === 0 ? (
          <div className="empty">
            {searched ? (
              <>
                <h3>{t('No matching employees', 'لا توجد نتائج مطابقة')}</h3>
                <button type="button" onClick={() => search(everyone)}>
                  {t('Clear search and filters', 'مسح البحث والشروط')}
                </button>
              </>
            ) : (
              <h3>{t('No employees for this day', 'لا يوجد موظفون لهذا اليوم')}</h3>
            )}
          </div>
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className={'lmTable prTable atTable' + (list.loading && rows ? ' lmDim' : '')}>
              <caption className="srOnly">{t('Attendance', 'الحضور والانصراف')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Employee', 'الموظف')}</th>
                  <th scope="col">{t('Department', 'القسم')}</th>
                  <th scope="col" className="num">
                    {t('First punch in', 'أول بصمة حضور')}
                  </th>
                  <th scope="col" className="num">
                    {t('Last punch out', 'آخر بصمة انصراف')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map(
                  ({
                    employee,
                    fingerprintId,
                    firstIn,
                    lastOut,
                    lateMinutes,
                    earlyMinutes,
                    reason,
                  }) => (
                    <tr key={employee.id}>
                      <td>
                        <bdi className="words prName">{employee.fullName}</bdi>
                        <bdi dir="ltr" className="prCode">
                          {employee.code}
                          {fingerprintId ? ` · #${fingerprintId}` : ''}
                        </bdi>
                      </td>
                      <td>
                        <bdi className="words">{localName(employee.department, ar)}</bdi>
                      </td>
                      {reason ? (
                        <td colSpan={2} className="num muted">
                          {reasons[reason]}
                        </td>
                      ) : (
                        <>
                          <td className="num">
                            <span className="atLabel">{t('In', 'حضور')}</span>
                            <strong dir="ltr">{firstIn}</strong>
                            {lateMinutes > 0 ? (
                              <small className="atLate">
                                {t('Late', 'متأخر')} {minutesText(lateMinutes, ar)}
                              </small>
                            ) : null}
                          </td>
                          <td className="num">
                            <span className="atLabel">{t('Out', 'انصراف')}</span>
                            {lastOut ? <strong dir="ltr">{lastOut}</strong> : '—'}
                            {earlyMinutes > 0 ? (
                              <small className="atLate">
                                {t('Early', 'مبكر')} {minutesText(earlyMinutes, ar)}
                              </small>
                            ) : null}
                          </td>
                        </>
                      )}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={page}
          size={SIZE}
          total={list.meta?.total ?? null}
          busy={list.loading}
          onPage={setPage}
        />
      </section>
    </>
  );
}
