'use client';
import { useId, useState } from 'react';
import {
  employeePayProblem,
  INSURANCE_NUMBER_RE,
  type EmployeeLevel,
  type EmployeePay,
  type InsuranceStatus,
  type ListItemRef,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { DatePicker } from '@/shared/date-picker';
import { Field, FormDialog } from '@/shared/form-dialog';
import { shortDate } from '@/shared/format';
import { Icon } from '@/shared/icon';
import { localName, useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import { Choice } from '@/shared/select';
import { errorCode, useData } from '@/shared/use-data';

/**
 * The employee's pay and social insurance (HR): the basic salary and fixed allowances payroll
 * pays, and the insurance status. An insured employee must have an insurance number, the insured
 * wage registered with the authority and the date the insurance period began.
 */
export function PayCard({
  employeeId,
  pay: initial,
  level: initialLevel,
}: {
  employeeId: string;
  pay: EmployeePay;
  level: ListItemRef | null;
}) {
  const { t, ar } = useText();
  const id = useId();
  const [pay, setPay] = useState(initial);
  const [level, setLevel] = useState(initialLevel);
  const [editing, setEditing] = useState(false);
  const insured = pay.insuranceStatus === 'INSURED';
  const rows: [string, React.ReactNode][] = [
    [
      t('Level', 'المستوى'),
      level ? (
        <bdi key="l" className="words">
          {localName(level, ar)}
        </bdi>
      ) : (
        <span key="l" className="muted">
          {t('None — company rules', 'بدون — قواعد الشركة')}
        </span>
      ),
    ],
    [
      t('Fingerprint ID', 'رقم البصمة'),
      pay.fingerprintId ? (
        <bdi key="f" dir="ltr">
          {pay.fingerprintId}
        </bdi>
      ) : (
        <span key="f" className="muted">
          {t('Not enrolled', 'غير مسجل')}
        </span>
      ),
    ],
    [t('Basic salary', 'الأجر الأساسي'), <Money key="b" value={pay.basicSalary} />],
    [t('Fixed allowances', 'البدلات الثابتة'), <Money key="a" value={pay.allowances} />],
    [
      t('Social insurance', 'التأمينات الاجتماعية'),
      <span key="s" className="prPill" data-status={insured ? 'APPROVED' : 'PENDING'}>
        {insured ? t('Insured', 'مؤمن عليه') : t('Not insured', 'غير مؤمن عليه')}
      </span>,
    ],
    ...(insured
      ? ([
          [
            t('Insurance number', 'الرقم التأميني'),
            <bdi key="n" dir="ltr">
              {pay.insuranceNumber}
            </bdi>,
          ],
          [t('Insured wage', 'الأجر التأميني'), <Money key="w" value={pay.insuredWage} />],
          [
            t('Insurance period starts', 'بداية مدة التأمين'),
            pay.insuranceStartDate && shortDate(pay.insuranceStartDate, ar),
          ],
        ] as [string, React.ReactNode][])
      : []),
  ];
  return (
    <section className="box edCard" aria-labelledby={id}>
      <div className="flex">
        <h2 id={id} className="grow">
          {t('Pay & insurance', 'الأجر والتأمينات')}
        </h2>
        <button type="button" onClick={() => setEditing(true)}>
          <Icon name="edit" />
          {t('Edit', 'تعديل')}
        </button>
      </div>
      {pay.basicSalary === null ? (
        <p className="prNotice" role="status">
          <Icon name="alert" />
          {t(
            'No salary yet: payroll leaves this employee out.',
            'لا يوجد أجر بعد: لن يدخل هذا الموظف في مسير الرواتب.',
          )}
        </p>
      ) : null}
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? <span className="muted">{t('Not set', 'غير محدد')}</span>}</dd>
          </div>
        ))}
      </dl>
      {editing ? (
        <PayDialog
          employeeId={employeeId}
          pay={pay}
          level={level}
          onClose={() => setEditing(false)}
          onSaved={(next, nextLevel) => {
            setPay(next);
            setLevel(nextLevel);
            setEditing(false);
          }}
        />
      ) : null}
    </section>
  );
}

function PayDialog({
  employeeId,
  pay,
  level,
  onClose,
  onSaved,
}: {
  employeeId: string;
  pay: EmployeePay;
  level: ListItemRef | null;
  onClose: () => void;
  onSaved: (pay: EmployeePay, level: ListItemRef | null) => void;
}) {
  const { t, ar } = useText();
  // Shown levels to choose from, and the employee's own even if it was hidden since.
  const levels = useData<EmployeeLevel[]>('hr/levels');
  const choices: ListItemRef[] = [
    ...(levels.data ?? []),
    ...(level && !levels.data?.some((l) => l.id === level.id) ? [level] : []),
  ];
  const [value, setValue] = useState(pay);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const insured = value.insuranceStatus === 'INSURED';
  const numberOk = !insured || INSURANCE_NUMBER_RE.test(value.insuranceNumber ?? '');
  const valid = employeePayProblem(value) === null && numberOk;
  const set = (patch: Partial<EmployeePay>) => setValue((v) => ({ ...v, ...patch }));

  function changeStatus(status: InsuranceStatus) {
    set(
      status === 'INSURED'
        ? { insuranceStatus: status, insuredWage: value.insuredWage ?? value.basicSalary }
        : {
            insuranceStatus: status,
            insuranceNumber: null,
            insuredWage: null,
            insuranceStartDate: null,
          },
    );
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<EmployeePay>(`hr/employees/${employeeId}/pay`, value, undefined, {
        method: 'PUT',
      });
      onSaved(res.data, choices.find((l) => l.id === res.data.levelId) ?? null);
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'DUPLICATE_INSURANCE_NUMBER'
          ? t('Another employee has this insurance number.', 'يوجد موظف آخر بهذا الرقم التأميني.')
          : code === 'DUPLICATE_FINGERPRINT_ID'
            ? t('Another employee has this fingerprint ID.', 'يوجد موظف آخر برقم البصمة هذا.')
            : code === 'INSURANCE_NUMBER_REQUIRED'
              ? t(
                  'An insured employee needs an insurance number, insured wage and start date.',
                  'يلزم للمؤمن عليه رقم تأميني وأجر تأميني وتاريخ اشتراك.',
                )
              : t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'),
      );
      setBusy(false);
    }
  }

  return (
    <FormDialog
      title={t('Pay & insurance', 'الأجر والتأمينات')}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={valid}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Save', 'حفظ')}
    >
      <Field
        label={t('Level', 'المستوى')}
        hint={t(
          'Its attendance, penalty and incentive rules apply to this employee.',
          'تُطبق على هذا الموظف قواعد الحضور والجزاءات والحوافز الخاصة بالمستوى.',
        )}
      >
        <Choice
          label={t('Level', 'المستوى')}
          value={value.levelId ?? ''}
          onChange={(next) => set({ levelId: next || null })}
          options={[
            ['', t('None — company rules', 'بدون — قواعد الشركة')],
            ...choices.map((l) => [l.id, localName(l, ar)] as const),
          ]}
        />
      </Field>
      <Field
        label={t('Fingerprint ID', 'رقم البصمة')}
        htmlFor="pay-fp"
        hint={t(
          'The employee’s user number on the ZK machines; their punches carry it.',
          'رقم المستخدم للموظف على أجهزة ZK؛ تحمله بصماته.',
        )}
      >
        <input
          id="pay-fp"
          dir="ltr"
          inputMode="numeric"
          placeholder="1024"
          maxLength={9}
          value={value.fingerprintId ?? ''}
          disabled={busy}
          onChange={(e) =>
            set({
              fingerprintId:
                e.target.value
                  .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
                  .replace(/\D/g, '') || null,
            })
          }
        />
      </Field>
      <Field label={t('Basic salary (monthly)', 'الأجر الأساسي (شهريًا)')} htmlFor="pay-basic">
        <MoneyInput
          id="pay-basic"
          value={value.basicSalary}
          placeholder="8,000.00"
          disabled={busy}
          onChange={(n) => set({ basicSalary: n })}
        />
      </Field>
      <Field
        label={t('Fixed allowances (monthly)', 'البدلات الثابتة (شهريًا)')}
        htmlFor="pay-allow"
        hint={t(
          'Paid and taxed with the salary every month.',
          'تُصرف وتخضع للضريبة مع الأجر كل شهر.',
        )}
      >
        <MoneyInput
          id="pay-allow"
          value={value.allowances}
          placeholder="0.00"
          disabled={busy}
          onChange={(n) => set({ allowances: n ?? 0 })}
        />
      </Field>
      <Field label={t('Social insurance', 'التأمينات الاجتماعية')}>
        <Choice<InsuranceStatus>
          label={t('Social insurance', 'التأمينات الاجتماعية')}
          value={value.insuranceStatus}
          onChange={changeStatus}
          options={[
            ['INSURED', t('Insured', 'مؤمن عليه')],
            ['NOT_INSURED', t('Not insured', 'غير مؤمن عليه')],
          ]}
        />
      </Field>
      {insured ? (
        <>
          <Field
            label={t('Insurance number (required)', 'الرقم التأميني (إلزامي)')}
            htmlFor="pay-number"
            hint={t(
              '6 to 15 digits, as on the insurance record.',
              'من 6 إلى 15 رقمًا كما في السجل التأميني.',
            )}
          >
            <input
              id="pay-number"
              placeholder="12345678"
              dir="ltr"
              inputMode="numeric"
              maxLength={15}
              aria-invalid={!numberOk || undefined}
              value={value.insuranceNumber ?? ''}
              disabled={busy}
              onChange={(e) =>
                set({
                  insuranceNumber:
                    e.target.value
                      .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
                      .replace(/\D/g, '') || null,
                })
              }
            />
          </Field>
          <Field
            label={t('Insured wage (monthly)', 'الأجر التأميني (شهريًا)')}
            htmlFor="pay-wage"
            hint={t(
              'Insurance is taken on it, held between the legal minimum and maximum.',
              'تُحسب عليه التأمينات في حدود الحد الأدنى والأقصى القانوني.',
            )}
          >
            <MoneyInput
              id="pay-wage"
              value={value.insuredWage}
              placeholder="6,000.00"
              disabled={busy}
              onChange={(n) => set({ insuredWage: n })}
            />
          </Field>
          <Field
            label={t('Insurance period starts', 'بداية مدة التأمين')}
            htmlFor="pay-since"
            hint={t(
              'Usually the first of a month. Insurance is taken from that whole month on.',
              'عادةً أول يوم في الشهر. تُخصم التأمينات عن هذا الشهر كاملًا وما بعده.',
            )}
          >
            <DatePicker
              id="pay-since"
              value={value.insuranceStartDate ?? ''}
              onChange={(d) => set({ insuranceStartDate: d || null })}
              placeholder={t('Choose a date', 'اختر تاريخًا')}
            />
          </Field>
        </>
      ) : null}
    </FormDialog>
  );
}
