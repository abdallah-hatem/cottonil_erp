'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { AccountingPayrollMonth, PayrollTotals } from '@cottonil/shared';
import { api } from '@/lib/api';
import { Field, FormDialog } from '@/shared/form-dialog';
import { monthName, shortDate } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { usePayrollWords } from '@/shared/payroll-words';
import { TotalsBand } from '@/shared/totals-band';
import { errorCode, useData } from '@/shared/use-data';

interface MonthHeader {
  month: string;
  status: 'APPROVED' | 'PAID';
  approvedAt: string | null;
  paidAt: string | null;
  totals: PayrollTotals;
}

/** Accounting → Payroll review: every month payroll approved, newest first. */
export function AccountingPayrollList() {
  const { t, ar } = useText();
  const words = usePayrollWords();
  const list = useData<MonthHeader[]>('accounting/payroll');
  const lang = ar ? '/ar' : '/en';
  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Payroll review', 'مراجعة الرواتب')}</h1>
          <p>
            {t(
              'Months payroll approved. Review the insurance and taxes, then return a month to payroll with a reason or mark it paid.',
              'الشهور التي اعتمدها قسم الرواتب. راجع التأمينات والضرائب، ثم أعد الشهر للرواتب مع ذكر السبب أو سجّل صرفه.',
            )}
          </p>
        </div>
      </div>
      <section className="box lmPanel" aria-busy={list.loading}>
        {list.failed ? (
          <LoadFailure
            text={t('Could not load the months.', 'تعذر تحميل الشهور.')}
            again={list.reload}
          />
        ) : list.data && list.data.length === 0 ? (
          <div className="empty">
            <h3>{t('Nothing approved yet', 'لا يوجد شيء معتمد بعد')}</h3>
            <p>
              {t(
                'Months appear here once payroll approves them.',
                'تظهر الشهور هنا بعد اعتمادها من قسم الرواتب.',
              )}
            </p>
          </div>
        ) : (
          <div className="lmScroll scrollbar-clean">
            <table className="lmTable prTable">
              <caption className="srOnly">{t('Payroll review', 'مراجعة الرواتب')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('Month', 'الشهر')}</th>
                  <th scope="col">{t('Status', 'الحالة')}</th>
                  <th scope="col" className="num">
                    {t('Employees', 'الموظفون')}
                  </th>
                  <th scope="col" className="num">
                    {t('Gross', 'الإجمالي')}
                  </th>
                  <th scope="col" className="num">
                    {t('Insurance (both shares)', 'التأمينات (الحصتان)')}
                  </th>
                  <th scope="col" className="num">
                    {t('Salary tax', 'ضريبة كسب العمل')}
                  </th>
                  <th scope="col" className="num">
                    {t('Net', 'الصافي')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(list.data ?? []).map((m) => (
                  <tr key={m.month}>
                    <td>
                      <Link className="prName" href={`${lang}/accounting/payroll/${m.month}`}>
                        {monthName(m.month, ar)}
                      </Link>
                    </td>
                    <td>
                      <span className="prPill" data-status={m.status}>
                        {words.statuses[m.status]}
                      </span>
                    </td>
                    <td className="num">{m.totals.employees}</td>
                    <td className="num">
                      <Money value={m.totals.gross} />
                    </td>
                    <td className="num">
                      <Money value={m.totals.employeeInsurance + m.totals.employerInsurance} />
                    </td>
                    <td className="num">
                      <Money value={m.totals.incomeTax} />
                    </td>
                    <td className="num">
                      <strong>
                        <Money value={m.totals.net} />
                      </strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/** Accounting → one approved month: totals, each line's taxes, the entry, and the actions. */
export function AccountingPayrollMonthScreen({ month }: { month: string }) {
  const { t, ar } = useText();
  const words = usePayrollWords();
  const data = useData<AccountingPayrollMonth>(`accounting/payroll/${month}`);
  const [busy, setBusy] = useState<'pay' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  const [returned, setReturned] = useState(false);
  const lang = ar ? '/ar' : '/en';

  async function act(kind: 'pay') {
    setBusy(kind);
    setFailure(null);
    try {
      data.set((await api<AccountingPayrollMonth>(`accounting/payroll/${month}/${kind}`, {})).data);
    } catch (err) {
      setFailure(
        errorCode(err) === 'RUN_STATUS'
          ? t('The month changed meanwhile. Reload it.', 'تغير الشهر في هذه الأثناء. أعد تحميله.')
          : t('Could not complete. Please retry.', 'تعذر الإتمام. حاول مرة أخرى.'),
      );
    } finally {
      setBusy(null);
    }
  }

  const m = data.data;
  if (returned)
    return (
      <div className="box empty">
        <h3>{t('Returned to payroll', 'أُعيد إلى قسم الرواتب')}</h3>
        <p>
          {t(
            'Payroll can correct and approve it again.',
            'يمكن لقسم الرواتب تصحيحه واعتماده مرة أخرى.',
          )}
        </p>
        <Link className="actionLink primary" href={`${lang}/accounting/payroll`}>
          {t('Back to payroll review', 'العودة إلى مراجعة الرواتب')}
        </Link>
      </div>
    );
  return (
    <>
      <div className="flex head">
        <div className="grow">
          <Link className="prBack" href={`${lang}/accounting/payroll`}>
            <Icon name={ar ? 'caretRight' : 'caretLeft'} />
            {t('Payroll review', 'مراجعة الرواتب')}
          </Link>
          <h1>
            {monthName(month, ar)}{' '}
            {m ? (
              <span className="prPill" data-status={m.status}>
                {words.statuses[m.status]}
              </span>
            ) : null}
          </h1>
          {m ? (
            <p>
              {t('Approved', 'اعتمد')} {shortDate(m.approvedAt.slice(0, 10), ar)}
              {m.paidAt ? ` · ${t('paid', 'صُرف')} ${shortDate(m.paidAt.slice(0, 10), ar)}` : ''}
            </p>
          ) : null}
        </div>
        {m?.status === 'APPROVED' ? (
          <>
            <button
              type="button"
              className="prDanger"
              disabled={busy !== null}
              onClick={() => setReturning(true)}
            >
              <Icon name="caretLeft" />
              {t('Return to payroll', 'إعادة إلى الرواتب')}
            </button>
            <button
              type="button"
              className="primary actionLink"
              disabled={busy !== null}
              onClick={() => act('pay')}
            >
              <Icon name="bank" />
              {busy === 'pay' ? t('Recording…', 'جار التسجيل…') : t('Mark paid', 'تسجيل الصرف')}
            </button>
          </>
        ) : null}
      </div>
      {failure ? (
        <p role="alert" className="nhAlert lmAlert">
          {failure}
        </p>
      ) : null}
      {data.failed ? (
        <LoadFailure
          text={t('Could not load the month.', 'تعذر تحميل الشهر.')}
          again={data.reload}
        />
      ) : !m ? (
        <div className="skeleton edSkLong" aria-hidden="true" />
      ) : (
        <>
          <TotalsBand totals={m.totals} />
          <section className="box lmPanel">
            <div className="lmScroll scrollbar-clean">
              <table className="lmTable prTable">
                <caption className="srOnly">
                  {t('Tax and insurance by employee', 'الضرائب والتأمينات لكل موظف')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t('Employee', 'الموظف')}</th>
                    <th scope="col">{t('Insurance number', 'الرقم التأميني')}</th>
                    <th scope="col" className="num">
                      {t('Insured wage', 'الأجر التأميني')}
                    </th>
                    <th scope="col" className="num">
                      {t('Gross', 'الإجمالي')}
                    </th>
                    <th scope="col" className="num">
                      {t('Employee share', 'حصة العامل')}
                    </th>
                    <th scope="col" className="num">
                      {t('Company share', 'حصة الشركة')}
                    </th>
                    <th scope="col" className="num">
                      {t('Taxable', 'الوعاء')}
                    </th>
                    <th scope="col" className="num">
                      {t('Salary tax', 'الضريبة')}
                    </th>
                    <th scope="col" className="num">
                      {t('Fund', 'الصندوق')}
                    </th>
                    <th scope="col" className="num">
                      {t('Net', 'الصافي')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {m.lines.map((l) => (
                    <tr key={l.employee.id}>
                      <td>
                        <bdi className="words prName">{l.employee.fullName}</bdi>
                        <bdi dir="ltr" className="prCode">
                          {l.employee.code}
                        </bdi>
                      </td>
                      <td>
                        {l.insuranceNumber ? (
                          <bdi dir="ltr">{l.insuranceNumber}</bdi>
                        ) : (
                          <span className="muted">{t('Not insured', 'غير مؤمن')}</span>
                        )}
                      </td>
                      <td className="num">
                        {l.insuredWage ? <Money value={l.insuredWage} /> : '—'}
                      </td>
                      <td className="num">
                        <Money value={l.gross} />
                      </td>
                      <td className="num">
                        <Money value={l.employeeInsurance} />
                      </td>
                      <td className="num">
                        <Money value={l.employerInsurance} />
                      </td>
                      <td className="num">
                        <Money value={l.taxable} />
                      </td>
                      <td className="num">
                        <Money value={l.incomeTax} />
                      </td>
                      <td className="num">
                        <Money value={l.martyrFund} />
                      </td>
                      <td className="num">
                        <strong>
                          <Money value={l.net} />
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {returning ? (
        <ReturnDialog
          month={month}
          onClose={() => setReturning(false)}
          onSaved={() => {
            setReturning(false);
            setReturned(true);
          }}
        />
      ) : null}
    </>
  );
}

function ReturnDialog({
  month,
  onClose,
  onSaved,
}: {
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, ar } = useText();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    try {
      await api(`accounting/payroll/${month}/return`, { reason: reason.trim() });
      onSaved();
    } catch {
      setError(t('Could not return the month. Please retry.', 'تعذرت إعادة الشهر. حاول مرة أخرى.'));
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={t(
        `Return ${monthName(month, false)} to payroll`,
        `إعادة ${monthName(month, ar)} إلى الرواتب`,
      )}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={reason.trim().length > 0}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Return', 'إعادة')}
    >
      <p className="ptNote">
        {t(
          'The month becomes a draft again and HR’s records of it unlock. Payroll sees your reason.',
          'يعود الشهر مسودة وتُفتح سجلات الموارد البشرية الخاصة به. يرى قسم الرواتب السبب.',
        )}
      </p>
      <Field label={t('Reason', 'السبب')} htmlFor="ret-reason">
        <textarea
          id="ret-reason"
          placeholder={t(
            'Overtime of the Cutting department is missing',
            'العمل الإضافي لقسم القص غير مسجل',
          )}
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
