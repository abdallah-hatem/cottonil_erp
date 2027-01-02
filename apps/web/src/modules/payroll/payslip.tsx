'use client';
import Link from 'next/link';
import type { PayrollLine, PayslipItem } from '@cottonil/shared';
import { daysText, minutesText, monthName, shortDate } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { NotFound } from '@/shared/not-found';
import { usePayrollWords } from '@/shared/payroll-words';
import { useData } from '@/shared/use-data';

/** One employee's payslip for a month: attendance, earnings, deductions, insurance and tax. */
export function Payslip({ month, employeeId }: { month: string; employeeId: string }) {
  const { t, ar } = useText();
  const words = usePayrollWords();
  const line = useData<PayrollLine>(`payroll/runs/${month}/lines/${employeeId}`);
  const lang = ar ? '/ar' : '/en';
  if (line.status === 404) return <NotFound />;
  if (line.failed)
    return (
      <LoadFailure
        text={t('Could not load the payslip.', 'تعذر تحميل قسيمة الراتب.')}
        again={line.reload}
      />
    );
  const l = line.data;
  if (!l) return <div className="skeleton edSkLong" aria-hidden="true" />;
  const item = (i: PayslipItem) =>
    `${i.name}${i.half === undefined ? '' : ` (${i.half ? t('16th–end', 'من 16 حتى آخر الشهر') : t('1st–15th', 'من 1 إلى 15')})`}${i.date ? ` · ${shortDate(i.date, ar)}` : ''}${i.days ? ` · ${daysText(i.days, ar)}` : ''}`;

  const earnings: [string, number][] = [
    [t('Basic salary', 'الأجر الأساسي'), l.basicSalary],
    ...(l.allowances
      ? [[t('Fixed allowances', 'البدلات الثابتة'), l.allowances] as [string, number]]
      : []),
    ...(l.overtimeAmount
      ? [
          [
            `${t('Overtime', 'العمل الإضافي')} · ${t(`${l.overtimeDaysCounted} days`, `${l.overtimeDaysCounted} أيام`)} (${minutesText(l.overtimeMinutes, ar)}) → ${daysText(l.overtimeDays, ar)}`,
            l.overtimeAmount,
          ] as [string, number],
        ]
      : []),
    ...l.details.incentives.map((i) => [item(i), i.amount] as [string, number]),
    ...l.details.adjustments
      .filter((a) => a.kind === 'ADDITION')
      .map((a) => [item(a), a.amount] as [string, number]),
  ];
  // What attendance and penalties took off the month's salary before the gross.
  const attendanceDeductions =
    l.beforeStartAmount +
    l.afterEndAmount +
    l.absenceAmount +
    l.unpaidLeaveAmount +
    l.latenessAmount +
    l.earlyLeaveAmount +
    l.penaltyAmount;
  const deductions: [string, number][] = [
    ...(l.beforeStartAmount
      ? [
          [
            `${t('Before the start date', 'قبل تاريخ الالتحاق')} · ${daysText(l.daysBeforeStart, ar)}`,
            l.beforeStartAmount,
          ] as [string, number],
        ]
      : []),
    ...(l.afterEndAmount
      ? [
          [
            `${t('After the last working day', 'بعد آخر يوم عمل')} · ${daysText(l.daysAfterEnd, ar)}`,
            l.afterEndAmount,
          ] as [string, number],
        ]
      : []),
    ...(l.absenceAmount
      ? [
          [`${t('Absence', 'الغياب')} · ${daysText(l.absentDays, ar)}`, l.absenceAmount] as [
            string,
            number,
          ],
        ]
      : []),
    ...(l.unpaidLeaveAmount
      ? [
          [
            `${t('Unpaid leave', 'إجازة بدون أجر')} · ${daysText(l.unpaidLeaveDays, ar)}`,
            l.unpaidLeaveAmount,
          ] as [string, number],
        ]
      : []),
    ...(l.latenessAmount
      ? [
          [
            `${t('Lateness', 'التأخير')} · ${t(`${l.lateDaysCounted} late days`, `${l.lateDaysCounted} أيام تأخير`)} (${minutesText(l.lateMinutes, ar)}) → ${daysText(l.latenessDays, ar)}`,
            l.latenessAmount,
          ] as [string, number],
        ]
      : []),
    ...(l.earlyLeaveAmount
      ? [
          [
            `${t('Early leave', 'الانصراف المبكر')} · ${t(`${l.earlyDaysCounted} days`, `${l.earlyDaysCounted} أيام`)} (${minutesText(l.earlyMinutes, ar)}) → ${daysText(l.earlyLeaveDays, ar)}`,
            l.earlyLeaveAmount,
          ] as [string, number],
        ]
      : []),
    ...l.details.penalties
      .filter((p) => p.amount)
      .map((p) => [item(p), p.amount] as [string, number]),
    [
      t('Social insurance (employee share)', 'التأمينات الاجتماعية (حصة العامل)'),
      l.employeeInsurance,
    ],
    [t('Salary tax', 'ضريبة كسب العمل'), l.incomeTax],
    [t('Martyrs’ fund', 'صندوق الشهداء'), l.martyrFund],
    ...l.details.adjustments
      .filter((a) => a.kind === 'DEDUCTION')
      .map((a) => [item(a), a.amount] as [string, number]),
  ];

  return (
    <>
      <div className="flex head prNoPrint">
        <div className="grow">
          <Link className="prBack" href={`${lang}/payroll/runs/${month}`}>
            <Icon name={ar ? 'caretRight' : 'caretLeft'} />
            {t(`Payroll · ${monthName(month, false)}`, `مسير رواتب ${monthName(month, true)}`)}
          </Link>
        </div>
        <button type="button" onClick={() => window.print()}>
          <Icon name="invoice" />
          {t('Print', 'طباعة')}
        </button>
      </div>
      <article className="box prSlip">
        <header className="flex">
          <div className="grow">
            <h1>
              {t('Payslip', 'قسيمة الراتب')} · {monthName(month, ar)}
            </h1>
            <p>
              <bdi className="words prName">{l.employee.fullName}</bdi> ·{' '}
              <bdi dir="ltr">{l.employee.code}</bdi> ·{' '}
              <bdi className="words">{l.employee.jobTitle}</bdi> ·{' '}
              {l.employee.level ? (
                <>
                  <bdi className="words">{l.employee.level.name}</bdi> ·{' '}
                </>
              ) : null}
              <bdi className="words">{l.employee.department.name}</bdi>
            </p>
            <p className="muted">
              {l.insuranceStatus === 'INSURED'
                ? `${t('Insurance number', 'الرقم التأميني')} ${l.insuranceNumber} · ${t('insured wage', 'الأجر التأميني')} `
                : t('Not insured', 'غير مؤمن عليه')}
              {l.insuranceStatus === 'INSURED' ? <Money value={l.insuredWage} /> : null}
            </p>
          </div>
        </header>
        <dl className="prSlipDays">
          <div>
            <dt>{t('Working days', 'أيام العمل')}</dt>
            <dd>{l.workDays ?? '—'}</dd>
          </div>
          <div>
            <dt>{t('Present', 'الحضور')}</dt>
            <dd>{l.presentDays ?? '—'}</dd>
          </div>
          <div>
            <dt>{t('Absent', 'الغياب')}</dt>
            <dd>{l.absentDays}</dd>
          </div>
          <div>
            <dt>{t('Paid leave', 'إجازة مدفوعة')}</dt>
            <dd>{l.paidLeaveDays}</dd>
          </div>
          <div>
            <dt>{t('Unpaid leave', 'إجازة بدون أجر')}</dt>
            <dd>{l.unpaidLeaveDays}</dd>
          </div>
          <div>
            <dt>{t('Day’s pay', 'أجر اليوم')}</dt>
            <dd>
              <Money value={l.dayValue} />
            </dd>
          </div>
        </dl>
        {l.flags.length ? (
          <p className="prNotice" data-tone="warn">
            <Icon name="alert" />
            {l.flags.map((f) => words.flags[f]).join(' · ')}
          </p>
        ) : null}
        <div className="prSlipCols">
          <SlipTable
            title={t('Earnings', 'الاستحقاقات')}
            rows={earnings}
            total={[t('Gross pay', 'إجمالي الأجر'), l.gross + attendanceDeductions]}
          />
          <SlipTable
            title={t('Deductions', 'الاستقطاعات')}
            rows={deductions}
            total={[
              t('Total deductions', 'إجمالي الاستقطاعات'),
              l.gross + attendanceDeductions - l.net,
            ]}
          />
        </div>
        <footer className="prSlipNet">
          <span>{t('Net pay', 'صافي الأجر')}</span>
          <strong>
            <Money value={l.net} />
          </strong>
        </footer>
        <p className="muted prSlipNote">
          {t('Taxable after insurance', 'الوعاء الضريبي بعد التأمينات')}:{' '}
          <Money value={l.taxable} /> · {t('Company insurance share', 'حصة الشركة في التأمينات')}:{' '}
          <Money value={l.employerInsurance} />
        </p>
      </article>
    </>
  );
}

function SlipTable({
  title,
  rows,
  total,
}: {
  title: string;
  rows: [string, number][];
  total: [string, number];
}) {
  return (
    <section>
      <h2>{title}</h2>
      <table className="lmTable prSlipTable">
        <tbody>
          {rows.map(([label, amount], i) => (
            <tr key={i}>
              <td>
                <bdi className="words">{label}</bdi>
              </td>
              <td className="num">
                <Money value={amount} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{total[0]}</th>
            <td className="num">
              <strong>
                <Money value={total[1]} />
              </strong>
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
