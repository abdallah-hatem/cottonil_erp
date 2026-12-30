'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { PayItemType, PayrollLine, PayrollMonth, PayrollRun } from '@cottonil/shared';
import { api } from '@/lib/api';
import { Field, FormDialog } from '@/shared/form-dialog';
import { monthName, shortDate, thisMonth } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { LoadFailure } from '@/shared/load-failure';
import { localName, useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import { usePayrollWords } from '@/shared/payroll-words';
import { TotalsBand } from '@/shared/totals-band';
import { Choice } from '@/shared/select';
import { errorCode, useData } from '@/shared/use-data';

/** Payroll → Monthly payroll: the year's twelve months and where each run stands. */
export function PayrollYear() {
  const { t, ar } = useText();
  const words = usePayrollWords();
  const [year, setYear] = useState(Number(thisMonth().slice(0, 4)));
  const months = useData<PayrollMonth[]>(`payroll/runs?year=${year}`);
  const lang = ar ? '/ar' : '/en';
  const current = thisMonth();
  return (
    <>
      <div className="flex head">
        <div className="grow">
          <h1>{t('Monthly payroll', 'مسير الرواتب الشهري')}</h1>
          <p>
            {t(
              'Calculate each month from HR’s attendance, penalties and incentives, with salary tax and social insurance. Approve it to hand it to accounting.',
              'احسب كل شهر من حضور الموارد البشرية وجزاءاتها وحوافزها مع ضريبة كسب العمل والتأمينات الاجتماعية. اعتمده لتسليمه إلى الحسابات.',
            )}
          </p>
        </div>
        <div className="flex prYear">
          <button
            type="button"
            aria-label={t('Previous year', 'السنة السابقة')}
            onClick={() => setYear(year - 1)}
          >
            <Icon name={ar ? 'caretRight' : 'caretLeft'} />
          </button>
          <strong dir="ltr">{year}</strong>
          <button
            type="button"
            aria-label={t('Next year', 'السنة التالية')}
            onClick={() => setYear(year + 1)}
          >
            <Icon name={ar ? 'caretLeft' : 'caretRight'} />
          </button>
        </div>
      </div>
      {months.failed ? (
        <LoadFailure
          text={t('Could not load the year.', 'تعذر تحميل السنة.')}
          again={months.reload}
        />
      ) : (
        <div className="prMonths" aria-busy={months.loading}>
          {(months.data ?? []).map((m) => {
            const future = m.month > current;
            const body = (
              <>
                <span className="prMonthName">{monthName(m.month, ar)}</span>
                <span className="prPill" data-status={m.status}>
                  {words.statuses[m.status]}
                </span>
                {m.totals ? (
                  <span className="prMonthNet">
                    <span className="muted">{t('Net', 'الصافي')}</span>{' '}
                    <Money value={m.totals.net} />
                    <span className="muted">
                      {' · '}
                      {t(`${m.totals.employees} employees`, `${m.totals.employees} موظف`)}
                    </span>
                  </span>
                ) : (
                  <span className="muted">
                    {future ? t('Not yet', 'لم يحن بعد') : t('Open to calculate', 'افتح للحساب')}
                  </span>
                )}
              </>
            );
            return future ? (
              <div key={m.month} className="box prMonthCard" data-future>
                {body}
              </div>
            ) : (
              <Link
                key={m.month}
                href={`${lang}/payroll/runs/${m.month}`}
                className="box prMonthCard"
              >
                {body}
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}

function problemText(code: string, t: (en: string, ar: string) => string) {
  switch (code) {
    case 'PENDING_RECORDS':
      return t(
        'Penalties or incentives of this month await a decision. Approve or cancel them in HR first.',
        'توجد جزاءات أو حوافز لهذا الشهر بانتظار القرار. اعتمدها أو ألغها من الموارد البشرية أولًا.',
      );
    case 'ATTENDANCE_MISSING':
      return t(
        'Some employees have no attendance recorded. HR must record it before the month is approved.',
        'يوجد موظفون بلا حضور مسجل. يجب أن تسجله الموارد البشرية قبل اعتماد الشهر.',
      );
    case 'MISSING_PUNCHES':
      return t(
        'Some days have a single punch. HR must check and fix them before the month is approved.',
        'توجد أيام ببصمة واحدة. يجب أن تراجعها الموارد البشرية وتصححها قبل اعتماد الشهر.',
      );
    case 'MONTH_NOT_OVER':
      return t(
        'This month is not over yet. Approve it once it ends.',
        'لم ينته هذا الشهر بعد. اعتمده بعد نهايته.',
      );
    case 'RUN_EMPTY':
      return t('No employee has a salary yet.', 'لا يوجد موظف له أجر بعد.');
    case 'RUN_NOT_DRAFT':
      return t(
        'This month is approved: it can no longer change.',
        'هذا الشهر معتمد: لم يعد قابلًا للتعديل.',
      );
    case 'MONTH_IN_FUTURE':
      return t('This month has not started yet.', 'لم يبدأ هذا الشهر بعد.');
    default:
      return t('Something went wrong. Please retry.', 'حدث خطأ. حاول مرة أخرى.');
  }
}

/** Payroll → one month: calculate, review the lines, add one-off lines, approve. */
export function PayrollRunScreen({ month }: { month: string }) {
  const { t, ar } = useText();
  const words = usePayrollWords();
  const run = useData<PayrollRun>(`payroll/runs/${month}`);
  const [busy, setBusy] = useState<'calc' | 'approve' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const lang = ar ? '/ar' : '/en';
  const missing = run.status === 404;

  async function act(kind: 'calc' | 'approve') {
    setBusy(kind);
    setFailure(null);
    try {
      const res = await api<PayrollRun>(
        `payroll/runs/${month}/${kind === 'calc' ? 'calculate' : 'approve'}`,
        {},
      );
      if (missing) run.reload();
      else run.set(res.data);
      setConfirming(false);
    } catch (err) {
      setFailure(problemText(errorCode(err), t));
      setConfirming(false);
    } finally {
      setBusy(null);
    }
  }

  async function removeAdjustment(id: string) {
    setFailure(null);
    try {
      run.set(
        (
          await api<PayrollRun>(`payroll/runs/${month}/adjustments/${id}`, undefined, undefined, {
            method: 'DELETE',
          })
        ).data,
      );
    } catch (err) {
      setFailure(problemText(errorCode(err), t));
    }
  }

  const r = run.data;
  const draft = r?.status === 'DRAFT';
  const flagged = r?.lines.filter((l) => l.flags.length > 0) ?? [];

  return (
    <>
      <div className="flex head">
        <div className="grow">
          <Link className="prBack" href={`${lang}/payroll/runs`}>
            <Icon name={ar ? 'caretRight' : 'caretLeft'} />
            {t('Monthly payroll', 'مسير الرواتب الشهري')}
          </Link>
          <h1>
            {t(`Payroll · ${monthName(month, false)}`, `مسير رواتب ${monthName(month, true)}`)}{' '}
            <span className="prPill" data-status={r?.status ?? 'NONE'}>
              {words.statuses[r?.status ?? 'NONE']}
            </span>
          </h1>
          {r ? (
            <p>
              {t('Calculated', 'آخر حساب')} {shortDate(r.calculatedAt.slice(0, 10), ar)}
              {r.approvedAt
                ? ` · ${t('approved', 'اعتمد')} ${shortDate(r.approvedAt.slice(0, 10), ar)}`
                : ''}
            </p>
          ) : null}
        </div>
        {(missing || draft) && (
          <button type="button" disabled={busy !== null} onClick={() => act('calc')}>
            <Icon name="retry" />
            {busy === 'calc'
              ? t('Calculating…', 'جار الحساب…')
              : missing
                ? t('Calculate', 'احسب')
                : t('Recalculate', 'أعد الحساب')}
          </button>
        )}
        {draft ? (
          <button
            type="button"
            className="primary actionLink"
            disabled={busy !== null}
            onClick={() => setConfirming(true)}
          >
            <Icon name="check" />
            {t('Approve', 'اعتماد')}
          </button>
        ) : null}
      </div>
      {failure ? (
        <p role="alert" className="nhAlert lmAlert">
          {failure}
        </p>
      ) : null}
      {r?.returnReason && draft ? (
        <p className="prNotice" data-tone="warn" role="status">
          <Icon name="alert" />
          {t('Accounting returned this month:', 'أعادت الحسابات هذا الشهر:')}{' '}
          <bdi>{r.returnReason}</bdi>
        </p>
      ) : null}
      {missing ? (
        <div className="box empty">
          <h3>{t('Not calculated yet', 'لم يُحسب بعد')}</h3>
          <p>
            {t(
              'Calculate the month to see every employee’s pay. You can recalculate it as often as needed until it is approved.',
              'احسب الشهر لعرض أجر كل موظف. يمكنك إعادة الحساب كلما لزم حتى الاعتماد.',
            )}
          </p>
        </div>
      ) : run.failed ? (
        <LoadFailure
          text={t('Could not load the month.', 'تعذر تحميل الشهر.')}
          again={run.reload}
        />
      ) : !r ? (
        <div className="skeleton edSkLong" aria-hidden="true" />
      ) : (
        <>
          <TotalsBand totals={r.totals} />
          {flagged.length || r.skipped.length ? (
            <div className="prNotice" data-tone="warn" role="status">
              <Icon name="alert" />
              <div>
                {flagged.length ? (
                  <p>
                    {t(
                      `${flagged.length} lines need a look:`,
                      `${flagged.length} سطر تحتاج إلى مراجعة:`,
                    )}{' '}
                    {[...new Set(flagged.flatMap((l) => l.flags))]
                      .map((f) => words.flags[f])
                      .join(' · ')}
                  </p>
                ) : null}
                {r.skipped.length ? (
                  <p>
                    {t('Left out, no salary set:', 'مستبعدون لعدم تحديد أجر:')}{' '}
                    {r.skipped.map((s) => `${s.fullName} (${s.code})`).join('، ')}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
          <section className="box lmPanel">
            <div className="lmScroll scrollbar-clean">
              <table className="lmTable prTable prLines">
                <caption className="srOnly">{t('Payroll lines', 'سطور المسير')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('Employee', 'الموظف')}</th>
                    <th scope="col" className="num">
                      {t('Days', 'الأيام')}
                    </th>
                    <th scope="col" className="num">
                      {t('Salary', 'الأجر')}
                    </th>
                    <th scope="col" className="num">
                      {t('Deductions', 'الخصومات')}
                    </th>
                    <th scope="col" className="num">
                      {t('Overtime & incentives', 'إضافي وحوافز')}
                    </th>
                    <th scope="col" className="num">
                      {t('Gross', 'الإجمالي')}
                    </th>
                    <th scope="col" className="num">
                      {t('Insurance', 'التأمينات')}
                    </th>
                    <th scope="col" className="num">
                      {t('Tax & fund', 'الضريبة والصندوق')}
                    </th>
                    <th scope="col" className="num">
                      {t('Other', 'أخرى')}
                    </th>
                    <th scope="col" className="num">
                      {t('Net', 'الصافي')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l) => (
                    <LineRow
                      key={l.id}
                      line={l}
                      href={`${lang}/payroll/runs/${month}/${l.employee.id}`}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="box prCard prAdjust">
            <div className="flex">
              <h2 className="grow">
                {t('One-off additions & deductions', 'إضافات وخصومات لمرة واحدة')}
              </h2>
              {draft ? (
                <button type="button" onClick={() => setAdding(true)}>
                  <Icon name="plus" />
                  {t('Add line', 'إضافة سطر')}
                </button>
              ) : null}
            </div>
            {r.adjustments.length === 0 ? (
              <p className="muted">
                {t(
                  'None. Additions (bonus, transport) are taxed with the salary; deductions (advances, loans) come off the net.',
                  'لا يوجد. الإضافات (مكافأة، انتقال) تخضع للضريبة مع الأجر؛ والخصومات (سلف، قروض) تُخصم من الصافي.',
                )}
              </p>
            ) : (
              <ul className="prAdjList">
                {r.adjustments.map((a) => {
                  const who = r.lines.find((l) => l.employee.id === a.employeeId)?.employee;
                  return (
                    <li key={a.id} className="flex">
                      <span className="grow">
                        <bdi className="words prName">{who?.fullName ?? '—'}</bdi>{' '}
                        <span className="prSub">
                          {localName(a.type, ar)}
                          {a.note ? ` · ${a.note}` : ''}
                        </span>
                      </span>
                      <span data-tone={a.type.kind === 'DEDUCTION' ? 'danger' : undefined}>
                        {a.type.kind === 'DEDUCTION' ? '−' : '+'}
                        <Money value={a.amount} />
                      </span>
                      {draft ? (
                        <button
                          type="button"
                          className="prDanger"
                          aria-label={t('Remove', 'حذف')}
                          onClick={() => removeAdjustment(a.id)}
                        >
                          <Icon name="trash" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
      {adding && r ? (
        <AdjustmentDialog
          run={r}
          onClose={() => setAdding(false)}
          onSaved={(next) => {
            run.set(next);
            setAdding(false);
          }}
        />
      ) : null}
      {confirming && r ? (
        <FormDialog
          title={t(`Approve ${monthName(month, false)}?`, `اعتماد ${monthName(month, true)}؟`)}
          onClose={() => setConfirming(false)}
          onSubmit={() => act('approve')}
          saving={busy === 'approve'}
          busyLabel={t('Saving…', 'جار الحفظ…')}
          submitLabel={t('Approve and send to accounting', 'اعتماد وإرسال إلى الحسابات')}
        >
          <p>
            {t(
              'The month is recalculated one last time and locked: HR can no longer change its attendance, penalties or incentives, and accounting receives it to post. Only accounting can return it.',
              'يُعاد حساب الشهر مرة أخيرة ثم يُقفل: لا يمكن للموارد البشرية تعديل حضوره أو جزاءاته أو حوافزه، وتستلمه الحسابات للترحيل. لا يعيده إلا قسم الحسابات.',
            )}
          </p>
          <p>
            <strong>{t('Net pay', 'صافي الأجر')}: </strong>
            <Money value={r.totals.net} /> ·{' '}
            {t(`${r.totals.employees} employees`, `${r.totals.employees} موظف`)}
          </p>
        </FormDialog>
      ) : null}
    </>
  );
}

function LineRow({ line: l, href }: { line: PayrollLine; href: string }) {
  const { t, ar } = useText();
  const words = usePayrollWords();
  const deductions =
    l.beforeStartAmount +
    l.afterEndAmount +
    l.absenceAmount +
    l.unpaidLeaveAmount +
    l.latenessAmount +
    l.earlyLeaveAmount +
    l.penaltyAmount;
  return (
    <tr data-flagged={l.flags.length > 0 || undefined}>
      <td>
        <Link href={href} className="prName">
          <bdi className="words">{l.employee.fullName}</bdi>
        </Link>
        <span className="prSub">
          <bdi dir="ltr">{l.employee.code}</bdi> ·{' '}
          <bdi className="words">{localName(l.employee.department, ar)}</bdi>
          {l.employee.level ? ` · ${localName(l.employee.level, ar)}` : ''}
          {l.insuranceStatus === 'INSURED' ? '' : ` · ${t('not insured', 'غير مؤمن')}`}
        </span>
        {l.flags.length ? (
          <span className="prSub prFlag">
            <Icon name="alert" size={14} />
            {l.flags.map((f) => words.flags[f]).join(' · ')}
          </span>
        ) : null}
      </td>
      <td className="num prNowrap">
        {l.presentDays === null ? '—' : `${l.presentDays}/${l.workDays}`}
      </td>
      <td className="num">
        <Money value={l.monthSalary} />
      </td>
      <td className="num">{deductions ? <Money value={-deductions} /> : '—'}</td>
      <td className="num">
        {l.overtimeAmount + l.incentiveAmount + l.additions ? (
          <Money value={l.overtimeAmount + l.incentiveAmount + l.additions} />
        ) : (
          '—'
        )}
      </td>
      <td className="num">
        <Money value={l.gross} />
      </td>
      <td className="num">{l.employeeInsurance ? <Money value={-l.employeeInsurance} /> : '—'}</td>
      <td className="num">
        {l.incomeTax + l.martyrFund ? <Money value={-(l.incomeTax + l.martyrFund)} /> : '—'}
      </td>
      <td className="num">{l.otherDeductions ? <Money value={-l.otherDeductions} /> : '—'}</td>
      <td className="num">
        <strong>
          <Money value={l.net} />
        </strong>
      </td>
    </tr>
  );
}

function AdjustmentDialog({
  run,
  onClose,
  onSaved,
}: {
  run: PayrollRun;
  onClose: () => void;
  onSaved: (run: PayrollRun) => void;
}) {
  const { t, ar } = useText();
  const types = useData<PayItemType[]>('hr/payroll/item-types');
  const [employeeId, setEmployeeId] = useState('');
  const [typeId, setTypeId] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kindWord = (k: PayItemType['kind']) =>
    k === 'ADDITION' ? t('Addition', 'إضافة') : t('Deduction', 'خصم');

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<PayrollRun>(`payroll/runs/${run.month}/adjustments`, {
        employeeId,
        typeId,
        amount,
        note: note.trim() || null,
      });
      onSaved(res.data);
    } catch (err) {
      setError(problemText(errorCode(err), t));
      setBusy(false);
    }
  }

  return (
    <FormDialog
      title={t('One-off line', 'سطر لمرة واحدة')}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={!!employeeId && !!typeId && !!amount && amount > 0}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Add', 'إضافة')}
    >
      <Field label={t('Employee', 'الموظف')}>
        <Choice
          label={t('Employee', 'الموظف')}
          value={employeeId}
          onChange={setEmployeeId}
          options={[
            ['', t('Choose an employee', 'اختر موظفًا')],
            ...run.lines.map(
              (l) => [l.employee.id, `${l.employee.fullName} · ${l.employee.code}`] as const,
            ),
          ]}
        />
      </Field>
      <Field label={t('Type', 'النوع')}>
        <Choice
          label={t('Type', 'النوع')}
          value={typeId}
          onChange={(id) => {
            setTypeId(id);
            const chosen = types.data?.find((x) => x.id === id);
            if (chosen?.defaultAmount && amount === null) setAmount(chosen.defaultAmount);
          }}
          options={[
            ['', t('Choose a type', 'اختر نوعًا')],
            ...(types.data ?? []).map(
              (x) => [x.id, `${kindWord(x.kind)} · ${localName(x, ar)}`] as const,
            ),
          ]}
        />
      </Field>
      <Field label={t('Amount', 'المبلغ')} htmlFor="adj-amount">
        <MoneyInput
          id="adj-amount"
          value={amount}
          placeholder="300.00"
          disabled={busy}
          onChange={setAmount}
        />
      </Field>
      <Field label={t('Note (optional)', 'ملاحظة (اختياري)')} htmlFor="adj-note">
        <input
          id="adj-note"
          placeholder={t('Advance of 1 November', 'سلفة 1 نوفمبر')}
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
