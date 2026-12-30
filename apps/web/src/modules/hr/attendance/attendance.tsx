'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  attendanceIssues,
  withDatedCounts,
  type AttendanceFigures,
  type AttendanceRow,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { Field, FormDialog, NumberInput } from '@/shared/form-dialog';
import { daysText, minutesText, monthName, thisMonth } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { localName, useText } from '@/shared/locale';
import { MonthPicker } from '@/shared/month-picker';
import { Pagination } from '@/shared/pagination';
import { SearchBox } from '@/shared/search-box';
import { errorCode, useData } from '@/shared/use-data';

const SIZE = 50;

/**
 * HR → Attendance → Month sheet: one row per employee for the chosen month — scheduled working days, days at
 * work, absence, paid and unpaid leave, lateness and overtime. Payroll reads these figures. Once
 * payroll approves the month the sheet is read-only until accounting returns it.
 */
export function AttendanceMonthSheet() {
  const { t, ar } = useText();
  const [month, setMonth] = useState(thisMonth());
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AttendanceRow | null>(null);
  const [filling, setFilling] = useState(false);
  const [building, setBuilding] = useState(false);
  const [built, setBuilt] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const path =
    `hr/attendance?` +
    new URLSearchParams({ month, page: String(page), limit: String(SIZE), ...(q ? { q } : {}) });
  const list = useData<AttendanceRow[]>(path);
  const rows = list.data;
  const locked = rows?.[0]?.locked ?? false;
  const lang = ar ? '/ar' : '/en';

  async function build() {
    setBuilding(true);
    setBuilt(null);
    try {
      const res = await api<{ built: number; notEnrolled: number; punches: number }>(
        `hr/attendance/${month}/build`,
        {},
      );
      const r = res.data;
      setBuilt({
        ok: true,
        text: t(
          `Built ${r.built} employees from ${r.punches} punches.${r.notEnrolled ? ` ${r.notEnrolled} have no fingerprint ID yet.` : ''}`,
          `تم احتساب ${r.built} موظف من ${r.punches} بصمة.${r.notEnrolled ? ` ${r.notEnrolled} ليس لهم رقم بصمة بعد.` : ''}`,
        ),
      });
      list.reload();
    } catch (err) {
      const code = errorCode(err);
      setBuilt({
        ok: false,
        text:
          code === 'MONTH_LOCKED'
            ? t(
                'Payroll approved this month: it is final.',
                'اعتمد قسم الرواتب هذا الشهر: أصبح نهائيًا.',
              )
            : code === 'MONTH_IN_FUTURE'
              ? t('This month has not started yet.', 'لم يبدأ هذا الشهر بعد.')
              : t('Could not build the month. Please retry.', 'تعذر احتساب الشهر. حاول مرة أخرى.'),
      });
    } finally {
      setBuilding(false);
    }
  }

  return (
    <>
      <div className="flex head prHead">
        <div className="grow">
          <Link className="prBack" href={`${lang}/hr/attendance`}>
            <Icon name={ar ? 'caretRight' : 'caretLeft'} />
            {t('Daily attendance', 'الحضور اليومي')}
          </Link>
          <h1>{t('Month sheet', 'كشف الشهر')}</h1>
          <p>
            {t(
              'Working days, absences, late arrival, early leave and overtime come from the ZK fingerprint machines, read against each level’s shift. Record leave, check missing punches and correct any day. Payroll calculates pay from these figures.',
              'تأتي أيام العمل والغياب والتأخير والانصراف المبكر والعمل الإضافي من أجهزة البصمة ZK مقارنة بوردية كل مستوى. سجّل الإجازات وراجع البصمات الناقصة وصحّح أي يوم. يحسب قسم الرواتب الأجر من هذه الأرقام.',
            )}
          </p>
        </div>
        <div className="prMonth">
          <MonthPicker
            value={month}
            onChange={(next) => {
              setMonth(next);
              setPage(1);
            }}
            placeholder={t('Choose a month', 'اختر شهرًا')}
            ariaLabel={t('Month', 'الشهر')}
          />
        </div>
        <button
          type="button"
          className="primary actionLink"
          disabled={locked || building}
          onClick={build}
        >
          <Icon name="retry" />
          {building
            ? t('Building…', 'جار الاحتساب…')
            : t('Build from fingerprints', 'احتساب من البصمة')}
        </button>
        <button type="button" disabled={locked} onClick={() => setFilling(true)}>
          <Icon name="check" />
          {t('Mark the rest present', 'تسجيل حضور كامل للباقين')}
        </button>
      </div>
      {built ? (
        <p
          role={built.ok ? 'status' : 'alert'}
          className={built.ok ? 'prNotice' : 'nhAlert lmAlert'}
        >
          {built.text}
        </p>
      ) : null}
      {locked ? (
        <p className="prNotice" role="status">
          <Icon name="alert" />
          {t(
            `Payroll approved ${monthName(month, false)}: the sheet is final until accounting returns the month.`,
            `اعتمد قسم الرواتب شهر ${monthName(month, true)}: الكشف نهائي حتى تعيده الحسابات.`,
          )}
        </p>
      ) : null}
      <section className="box lmPanel" aria-busy={list.loading}>
        <div className="lmTools">
          <SearchBox
            label={t('Search employees', 'البحث عن موظف')}
            placeholder={t('Name or code, like EMP-1001', 'الاسم أو الكود، مثل EMP-1001')}
            value={text}
            onChange={setText}
          />
        </div>
        {list.failed ? (
          <LoadFailure
            text={t('Could not load attendance.', 'تعذر تحميل الحضور.')}
            again={list.reload}
          />
        ) : rows && rows.length === 0 ? (
          <div className="empty">
            <h3>{t('No employees for this month', 'لا يوجد موظفون لهذا الشهر')}</h3>
            <p>
              {t(
                'Employees appear from the month they start.',
                'يظهر الموظفون بدءًا من شهر التحاقهم.',
              )}
            </p>
          </div>
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className={'lmTable prTable' + (list.loading && rows ? ' lmDim' : '')}>
              <caption className="srOnly">{t('Month sheet', 'كشف الشهر')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Employee', 'الموظف')}</th>
                  <th scope="col">{t('Department', 'القسم')}</th>
                  <th scope="col" className="num">
                    {t('Work days', 'أيام العمل')}
                  </th>
                  <th scope="col" className="num">
                    {t('Present', 'حضور')}
                  </th>
                  <th scope="col" className="num">
                    {t('Absent', 'غياب')}
                  </th>
                  <th scope="col" className="num">
                    {t('Paid leave', 'إجازة مدفوعة')}
                  </th>
                  <th scope="col" className="num">
                    {t('Unpaid leave', 'إجازة بدون أجر')}
                  </th>
                  <th scope="col" className="num">
                    {t('Late', 'تأخير')}
                  </th>
                  <th scope="col" className="num">
                    {t('Early leave', 'انصراف مبكر')}
                  </th>
                  <th scope="col" className="num">
                    {t('Overtime', 'عمل إضافي')}
                  </th>
                  <th scope="col">
                    <span className="srOnly">{t('Actions', 'إجراءات')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map((row) => {
                  const r = row.record;
                  return (
                    <tr key={row.employee.id}>
                      <td>
                        <bdi className="words prName">{row.employee.fullName}</bdi>
                        <bdi dir="ltr" className="prCode">
                          {row.employee.code}
                          {row.fingerprintId ? ` · #${row.fingerprintId}` : ''}
                        </bdi>
                        {r?.missingPunchDays.length ? (
                          <span className="prSub prFlag">
                            <Icon name="alert" size={13} />
                            {t(
                              `${r.missingPunchDays.length} missing punch`,
                              `${r.missingPunchDays.length} بصمة ناقصة`,
                            )}
                          </span>
                        ) : null}
                        {r?.fromPunches ? (
                          <span className="prSub prFromPunches">
                            <Icon name="idCard" size={13} />
                            {t('From fingerprints', 'من البصمة')}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <bdi className="words">{localName(row.employee.department, ar)}</bdi>
                      </td>
                      {r ? (
                        <>
                          <td className="num">{r.workDays}</td>
                          <td className="num">
                            <strong>{r.presentDays}</strong>
                          </td>
                          <td className="num" data-warn={r.absentDays > 0 || undefined}>
                            {r.absentDays}
                          </td>
                          <td className="num">{r.paidLeaveDays}</td>
                          <td className="num" data-warn={r.unpaidLeaveDays > 0 || undefined}>
                            {r.unpaidLeaveDays}
                          </td>
                          <EntriesCell entries={r.lateEntries} />
                          <EntriesCell entries={r.earlyEntries} />
                          <EntriesCell entries={r.overtimeEntries} />
                        </>
                      ) : (
                        <td colSpan={8} className="muted prNotRecorded">
                          {t(
                            'Not recorded — payroll counts a full month and flags the line.',
                            'غير مسجل — يحتسب قسم الرواتب شهرًا كاملًا ويميّز السطر.',
                          )}
                        </td>
                      )}
                      <td className="prActions">
                        <button
                          type="button"
                          disabled={row.locked}
                          onClick={() => setEditing(row)}
                          aria-label={t(
                            `Edit ${row.employee.fullName}`,
                            `تعديل ${row.employee.fullName}`,
                          )}
                        >
                          <Icon name="edit" />
                          {r ? t('Edit', 'تعديل') : t('Record', 'تسجيل')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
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
      {editing ? (
        <AttendanceDialog
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            list.reload();
          }}
        />
      ) : null}
      {filling ? (
        <FillDialog
          month={month}
          onClose={() => setFilling(false)}
          onSaved={() => {
            setFilling(false);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

/** A count of days and their minutes in all (late, early leave, overtime), or a dash. */
function EntriesCell({ entries }: { entries: readonly { minutes: number }[] }) {
  const { ar } = useText();
  if (!entries.length) return <td className="num">—</td>;
  return (
    <td className="num">
      {daysText(entries.length, ar)}
      <span className="prSub">
        {minutesText(
          entries.reduce((sum, e) => sum + e.minutes, 0),
          ar,
        )}
      </span>
    </td>
  );
}

function AttendanceDialog({
  row,
  onClose,
  onSaved,
}: {
  row: AttendanceRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, ar } = useText();
  const [workDays, setWorkDays] = useState<number | null>(row.record?.workDays ?? 26);
  // Absence and leave are dated, whole days (owner, 2026-12-30).
  const [absent, setAbsent] = useState<number[]>(row.record?.absentDates ?? []);
  const [paidLeave, setPaidLeave] = useState<number[]>(row.record?.paidLeaveDates ?? []);
  const [unpaidLeave, setUnpaidLeave] = useState<number[]>(row.record?.unpaidLeaveDates ?? []);
  const [overtime, setOvertime] = useState<DayMinutes[]>(row.record?.overtimeEntries ?? []);
  const [late, setLate] = useState<DayMinutes[]>(row.record?.lateEntries ?? []);
  const lastDay = new Date(
    Date.UTC(Number(row.month.slice(0, 4)), Number(row.month.slice(5, 7)), 0),
  ).getUTCDate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [early, setEarly] = useState<DayMinutes[]>(row.record?.earlyEntries ?? []);
  // Single-punch days HR has not marked fixed yet; marking one fixed removes it from the list.
  const [missing, setMissing] = useState<number[]>(row.record?.missingPunchDays ?? []);
  const filled = (list: DayMinutes[]) =>
    list.every((e) => e.day !== null && e.minutes !== null && e.day <= lastDay && e.minutes > 0);
  const complete = workDays !== null && filled(late) && filled(early) && filled(overtime);
  const figures = withDatedCounts({
    workDays: workDays ?? 0,
    absentDates: absent,
    paidLeaveDates: paidLeave,
    unpaidLeaveDates: unpaidLeave,
    earlyEntries: early,
    // Days without a punch stay as the fingerprints gave them.
    noPunchDays: row.record?.noPunchDays ?? [],
    missingPunchDays: missing,
    lateEntries: late,
    overtimeEntries: overtime,
  } as unknown as Omit<AttendanceFigures, 'absentDays' | 'paidLeaveDays' | 'unpaidLeaveDays'>);
  const issues = complete ? attendanceIssues(figures) : ['incomplete'];
  const over = issues.includes('DAYS_EXCEED_WORK_DAYS');
  const overlapping = issues.includes('OVERLAPPING_DATES');

  async function save() {
    setBusy(true);
    setError(null);
    try {
      // The counts follow from the dates on the server, so only the dates are sent.
      const body = {
        workDays: figures.workDays,
        absentDates: figures.absentDates,
        paidLeaveDates: figures.paidLeaveDates,
        unpaidLeaveDates: figures.unpaidLeaveDates,
        lateEntries: figures.lateEntries,
        earlyEntries: figures.earlyEntries,
        noPunchDays: figures.noPunchDays,
        missingPunchDays: figures.missingPunchDays,
        overtimeEntries: figures.overtimeEntries,
      };
      await api(`hr/attendance/${row.employee.id}/${row.month}`, body, undefined, {
        method: 'PUT',
      });
      onSaved();
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'MONTH_LOCKED'
          ? t(
              'Payroll approved this month: it can no longer change.',
              'اعتمد قسم الرواتب هذا الشهر: لم يعد قابلًا للتعديل.',
            )
          : t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'),
      );
      setBusy(false);
    }
  }

  const presents =
    complete && !over
      ? figures.workDays - absent.length - paidLeave.length - unpaidLeave.length
      : null;
  // A day is one of absence, paid leave or unpaid leave: adding it to one list takes it off the others.
  const taken = (list: number[]) =>
    [...absent, ...paidLeave, ...unpaidLeave].filter((d) => !list.includes(d));

  return (
    <FormDialog
      title={t(
        `${row.employee.fullName} · ${monthName(row.month, false)}`,
        `${row.employee.fullName} · ${monthName(row.month, true)}`,
      )}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={issues.length === 0}
      failure={
        error ??
        (over
          ? t(
              'Absence and leave cannot be more than the working days.',
              'لا يمكن أن يزيد الغياب والإجازات عن أيام العمل.',
            )
          : overlapping
            ? t(
                'A day can be absence, paid leave or unpaid leave, not two of them.',
                'لا يكون اليوم غيابًا وإجازة معًا.',
              )
            : null)
      }
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Save', 'حفظ')}
    >
      <div className="fdGrid">
        <Field label={t('Working days', 'أيام العمل المقررة')} htmlFor="at-work">
          <NumberInput
            id="at-work"
            value={workDays}
            max={31}
            disabled={busy}
            onChange={setWorkDays}
          />
        </Field>
        <Field label={t('Days present', 'أيام الحضور')}>
          <output className="fdOutput" dir="ltr">
            {presents === null ? '—' : daysText(presents, ar)}
          </output>
        </Field>
      </div>
      <DateList
        legend={t('Absent without leave', 'غياب بدون إذن')}
        note={t(
          'Whole days; each is deducted at the absence rate. A working day with no punch and no leave is an absence.',
          'أيام كاملة؛ يُخصم عن كل يوم حسب معدل الغياب. يوم العمل بلا بصمة ولا إجازة يُعد غيابًا.',
        )}
        dates={absent}
        taken={taken(absent)}
        onChange={setAbsent}
        lastDay={lastDay}
        disabled={busy}
      />
      <DateList
        legend={t('Paid leave', 'إجازة مدفوعة')}
        note={t(
          'Annual, sick or casual: whole days, not deducted.',
          'اعتيادية أو مرضية أو عارضة: أيام كاملة لا تُخصم.',
        )}
        dates={paidLeave}
        taken={taken(paidLeave)}
        onChange={setPaidLeave}
        lastDay={lastDay}
        disabled={busy}
      />
      <DateList
        legend={t('Unpaid leave', 'إجازة بدون أجر')}
        note={t('Whole days, deducted.', 'أيام كاملة تُخصم.')}
        dates={unpaidLeave}
        taken={taken(unpaidLeave)}
        onChange={setUnpaidLeave}
        lastDay={lastDay}
        disabled={busy}
      />
      {missing.length ? (
        <fieldset className="prLateDays">
          <legend>{t('Missing punches', 'بصمات ناقصة')}</legend>
          <p className="ptNote">
            {t(
              'Days with a single punch. Correct the day’s late, early-leave or overtime minutes if needed, then mark it fixed; an unfixed day breaks perfect attendance for its half of the month.',
              'أيام ببصمة واحدة. صحّح دقائق التأخير أو الانصراف المبكر أو العمل الإضافي لليوم عند الحاجة ثم علّمه كمُصحّح؛ اليوم غير المُصحّح يُسقط حافز الانتظام لنصف شهره.',
            )}
          </p>
          <ul className="prMissing">
            {missing.map((day) => (
              <li key={day} className="flex">
                <span className="grow">{t(`Day ${day}`, `يوم ${day}`)}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setMissing((list) => list.filter((d) => d !== day))}
                >
                  <Icon name="check" />
                  {t('Mark fixed', 'تم التصحيح')}
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
      <DayMinutesList
        legend={t('Late arrival', 'تأخير الحضور')}
        empty={t('No late days.', 'لا توجد أيام تأخير.')}
        add={t('Add a late day', 'إضافة يوم تأخير')}
        note={t(
          'Minutes from the shift start to the first punch, priced by the level’s grace and lateness bands.',
          'الدقائق من بداية الوردية حتى أول بصمة، وتُحتسب وفق سماح وشرائح التأخير للمستوى.',
        )}
        list={late}
        onChange={setLate}
        lastDay={lastDay}
        disabled={busy}
      />
      <DayMinutesList
        legend={t('Early leave', 'الانصراف المبكر')}
        empty={t('No early leave.', 'لا يوجد انصراف مبكر.')}
        add={t('Add an early-leave day', 'إضافة يوم انصراف مبكر')}
        note={t(
          'Minutes from the last punch to the shift end, priced by the level’s early-leave bands (no grace).',
          'الدقائق من آخر بصمة حتى نهاية الوردية، وتُحتسب وفق شرائح الانصراف المبكر للمستوى (بلا سماح).',
        )}
        list={early}
        onChange={setEarly}
        lastDay={lastDay}
        disabled={busy}
      />
      <DayMinutesList
        legend={t('Overtime', 'العمل الإضافي')}
        empty={t('No overtime.', 'لا يوجد عمل إضافي.')}
        add={t('Add an overtime day', 'إضافة يوم عمل إضافي')}
        note={t(
          'Minutes from the shift end to the last punch; the level’s hour bands turn each day into days of pay.',
          'الدقائق من نهاية الوردية حتى آخر بصمة؛ وتحوّل شرائح الساعات للمستوى كل يوم إلى أيام أجر.',
        )}
        list={overtime}
        onChange={setOvertime}
        lastDay={lastDay}
        disabled={busy}
      />
      <p className="ptNote">
        {t(
          'Building from fingerprints replaces these days.',
          'الاحتساب من البصمة يستبدل هذه الأيام.',
        )}
      </p>
    </FormDialog>
  );
}

type DayMinutes = { day: number | null; minutes: number | null };

/** Whole days of the month (absence or leave): each shown with a remove button, and one to add. */
function DateList({
  legend,
  note,
  dates,
  taken,
  onChange,
  lastDay,
  disabled,
}: {
  legend: string;
  note: string;
  dates: number[];
  /** Days already absence or another kind of leave. */
  taken: number[];
  onChange: (next: number[]) => void;
  lastDay: number;
  disabled: boolean;
}) {
  const { t } = useText();
  const [day, setDay] = useState<number | null>(null);
  const valid =
    day !== null && day >= 1 && day <= lastDay && !dates.includes(day) && !taken.includes(day);
  return (
    <fieldset className="prLateDays">
      <legend>{legend}</legend>
      {dates.length ? (
        <ul className="prDates">
          {dates.map((d) => (
            <li key={d}>
              <span>{t(`Day ${d}`, `يوم ${d}`)}</span>
              <button
                type="button"
                className="prDanger"
                aria-label={t(`Remove day ${d}`, `حذف يوم ${d}`)}
                disabled={disabled}
                onClick={() => onChange(dates.filter((x) => x !== d))}
              >
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t('None.', 'لا يوجد.')}</p>
      )}
      <div className="prDateAdd">
        <NumberInput
          ariaLabel={t(`${legend}: day of the month`, `${legend}: اليوم من الشهر`)}
          value={day}
          min={1}
          max={lastDay}
          placeholder={t('Day of the month', 'اليوم من الشهر')}
          disabled={disabled}
          onChange={setDay}
        />
        <button
          type="button"
          disabled={disabled || !valid}
          onClick={() => {
            onChange([...dates, day!].sort((a, b) => a - b));
            setDay(null);
          }}
        >
          <Icon name="plus" />
          {t('Add the day', 'إضافة اليوم')}
        </button>
      </div>
      {day !== null && taken.includes(day) ? (
        <p className="ptNote">
          {t(
            'That day is already absence or another leave.',
            'هذا اليوم مسجل غيابًا أو إجازة أخرى.',
          )}
        </p>
      ) : null}
      <p className="ptNote">{note}</p>
    </fieldset>
  );
}

/** Days of the month with their minutes: late arrival, early leave or overtime. */
function DayMinutesList({
  legend,
  empty,
  add,
  note,
  list,
  onChange,
  lastDay,
  disabled,
}: {
  legend: string;
  empty: string;
  add: string;
  note: string;
  list: DayMinutes[];
  onChange: (next: DayMinutes[]) => void;
  lastDay: number;
  disabled: boolean;
}) {
  const { t } = useText();
  const change = (index: number, patch: Partial<DayMinutes>) =>
    onChange(list.map((e, i) => (i === index ? { ...e, ...patch } : e)));
  return (
    <fieldset className="prLateDays">
      <legend>{legend}</legend>
      {list.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <div className="prLateRow prLateHead" aria-hidden="true">
          <span>{t('Day of the month', 'اليوم من الشهر')}</span>
          <span>{t('Minutes', 'الدقائق')}</span>
        </div>
      )}
      {list.map((entry, index) => (
        <div key={index} className="prLateRow">
          <NumberInput
            ariaLabel={t(
              `${legend} ${index + 1}: day of the month`,
              `${legend} ${index + 1}: اليوم`,
            )}
            value={entry.day}
            min={1}
            max={lastDay}
            placeholder={t('Day', 'اليوم')}
            disabled={disabled}
            onChange={(day) => change(index, { day })}
          />
          <NumberInput
            ariaLabel={t(`${legend} ${index + 1}: minutes`, `${legend} ${index + 1}: الدقائق`)}
            value={entry.minutes}
            min={1}
            max={1440}
            placeholder={t('Minutes', 'الدقائق')}
            disabled={disabled}
            onChange={(minutes) => change(index, { minutes })}
          />
          <button
            type="button"
            className="prDanger"
            aria-label={t('Remove this day', 'حذف هذا اليوم')}
            disabled={disabled}
            onClick={() => onChange(list.filter((_, i) => i !== index))}
          >
            <Icon name="trash" />
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={disabled || list.length >= lastDay}
        onClick={() => onChange([...list, { day: null, minutes: null }])}
      >
        <Icon name="plus" />
        {add}
      </button>
      <p className="ptNote">{note}</p>
    </fieldset>
  );
}

function FillDialog({
  month,
  onClose,
  onSaved,
}: {
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, ar } = useText();
  const [workDays, setWorkDays] = useState<number | null>(26);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    try {
      await api(`hr/attendance/${month}/fill`, { workDays });
      onSaved();
    } catch {
      setError(t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'));
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={t('Mark the rest present', 'تسجيل حضور كامل للباقين')}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={workDays !== null && workDays >= 1 && workDays <= 31}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Record', 'تسجيل')}
    >
      <p className="ptNote">
        {t(
          `Everyone without a record for ${monthName(month, false)} gets a full month: no absence, leave, lateness or overtime. Records already made stay as they are.`,
          `كل من ليس له سجل في ${monthName(month, ar)} يُسجّل له شهر كامل: بلا غياب أو إجازات أو تأخير أو عمل إضافي. السجلات الموجودة تبقى كما هي.`,
        )}
      </p>
      <Field label={t('Working days in the month', 'أيام العمل في الشهر')} htmlFor="fill-days">
        <NumberInput
          id="fill-days"
          value={workDays}
          max={31}
          disabled={busy}
          onChange={setWorkDays}
        />
      </Field>
    </FormDialog>
  );
}
