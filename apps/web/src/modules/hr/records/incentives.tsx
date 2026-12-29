'use client';
import { useState } from 'react';
import {
  incentiveBases,
  incentiveTriggers,
  incentiveValueValid,
  type Incentive,
  type IncentiveBasis,
  type IncentiveTrigger,
  type IncentiveType,
  type PayrollEmployeeOption,
} from '@cottonil/shared';
import { api } from '@/lib/api';
import { DatePicker } from '@/shared/date-picker';
import { EmployeePicker } from '@/shared/employee-picker';
import { Field, FormDialog, NumberInput } from '@/shared/form-dialog';
import { daysText, today } from '@/shared/format';
import { ListManager, type ListForm } from '@/shared/list-manager';
import { localName, useText } from '@/shared/locale';
import { Money } from '@/shared/money';
import { MoneyInput } from '@/shared/money-input';
import type { NamesFieldProps } from '@/shared/names-dialog';
import { Choice } from '@/shared/select';
import { errorCode, useData } from '@/shared/use-data';
import { useRecordText } from './labels';
import { RecordsScreen } from './records';

/** What an incentive is worth, in words: "EGP 500.00", "1 day", "10% of basic". */
function Worth({ basis, value }: { basis: IncentiveBasis; value: number }) {
  const { t, ar } = useText();
  if (basis === 'FIXED') return <Money value={value} />;
  if (basis === 'DAYS') return <span>{daysText(value, ar)}</span>;
  return <span dir="ltr">{t(`${value}% of basic`, `${value}% من الأساسي`)}</span>;
}

/** HR → Incentives: grant a rule to an employee; approved ones add to that month's gross. */
export function Incentives() {
  const { t, ar } = useText();
  return (
    <RecordsScreen<Incentive>
      path="hr/incentives"
      title={t('Incentives', 'الحوافز')}
      description={t(
        'Grant an incentive by its rule. Once approved, payroll adds it to that month’s gross pay. Perfect attendance is granted by payroll itself.',
        'امنح الحافز وفق لائحته. بعد الاعتماد يضيفه قسم الرواتب إلى إجمالي أجر الشهر. حافز الانتظام يمنحه قسم الرواتب تلقائيًا.',
      )}
      addLabel={t('Grant incentive', 'منح حافز')}
      rulesHref="/hr/incentive-types"
      rulesLabel={t('Incentive rules', 'لائحة الحوافز')}
      emptyText={t('No incentives were granted this month.', 'لم تُمنح حوافز هذا الشهر.')}
      columns={[
        {
          header: t('Incentive', 'الحافز'),
          cell: (row) => <bdi className="words">{localName(row.type, ar)}</bdi>,
        },
        {
          header: t('Worth', 'القيمة'),
          cell: (row) => <Worth basis={row.basis} value={row.value} />,
        },
      ]}
      newDialog={(props) => <NewIncentive {...props} />}
    />
  );
}

function NewIncentive({
  month,
  onClose,
  onSaved,
}: {
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, ar } = useText();
  const types = useData<IncentiveType[]>('hr/incentive-types');
  const [employee, setEmployee] = useState<PayrollEmployeeOption | null>(null);
  const [typeId, setTypeId] = useState('');
  const [date, setDate] = useState(today().startsWith(month) ? today() : `${month}-01`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manual = (types.data ?? []).filter((x) => x.trigger === 'MANUAL');
  const chosen = manual.find((x) => x.id === typeId);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api('hr/incentives', {
        employeeId: employee!.id,
        typeId,
        date,
        note: note.trim() || null,
      });
      onSaved();
    } catch (err) {
      setError(
        errorCode(err) === 'MONTH_LOCKED'
          ? t(
              'Payroll approved that month: no new records.',
              'اعتمد قسم الرواتب ذلك الشهر: لا سجلات جديدة.',
            )
          : t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'),
      );
      setBusy(false);
    }
  }

  return (
    <FormDialog
      title={t('Grant incentive', 'منح حافز')}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={!!employee && !!typeId && !!date}
      failure={error}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Grant', 'منح')}
    >
      <Field label={t('Employee', 'الموظف')} htmlFor="in-employee">
        <EmployeePicker
          id="in-employee"
          path="hr/employees/options"
          value={employee}
          onChange={setEmployee}
          placeholder={t('Choose an employee', 'اختر موظفًا')}
          searchPlaceholder={t('Name or code, like EMP-1001', 'الاسم أو الكود، مثل EMP-1001')}
        />
      </Field>
      <Field label={t('Incentive', 'الحافز')}>
        {manual.length ? (
          <Choice
            label={t('Incentive', 'الحافز')}
            value={typeId}
            onChange={setTypeId}
            options={[
              ['', t('Choose an incentive', 'اختر حافزًا')],
              ...manual.map((x) => [x.id, localName(x, ar)] as const),
            ]}
          />
        ) : (
          <p className="ptNote">{t('Add incentive rules first.', 'أضف لائحة الحوافز أولًا.')}</p>
        )}
      </Field>
      {chosen ? (
        <p className="prNotice" role="status">
          {t('Worth', 'القيمة')}: <Worth basis={chosen.basis} value={chosen.value} />
        </p>
      ) : null}
      <Field label={t('Date', 'التاريخ')} htmlFor="in-date">
        <DatePicker
          id="in-date"
          value={date}
          onChange={setDate}
          placeholder={t('Choose a date', 'اختر تاريخًا')}
        />
      </Field>
      <Field label={t('Note (optional)', 'ملاحظة (اختياري)')} htmlFor="in-note">
        <textarea
          id="in-note"
          placeholder={t('Best line of the month', 'أفضل خط إنتاج في الشهر')}
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

// ── Incentive rules ─────────────────────────────────────────────────────────

interface TypeValue {
  nameEn: string;
  nameAr: string;
  basis: IncentiveBasis;
  value: number | null;
  trigger: IncentiveTrigger;
}

/** HR → Incentive rules: what each incentive is worth and whether payroll grants it itself. */
export function IncentiveTypes() {
  const { t } = useText();
  const words = useRecordText();
  const form: ListForm<IncentiveType, TypeValue> = {
    blank: { nameEn: '', nameAr: '', basis: 'FIXED', value: null, trigger: 'MANUAL' },
    fromItem: (item) => ({
      nameEn: item.nameEn,
      nameAr: item.nameAr,
      basis: item.basis,
      value: item.value,
      trigger: item.trigger,
    }),
    fields: {
      after: (props) => <WorthField {...props} />,
      valid: (v) => v.value !== null && incentiveValueValid(v.basis, v.value),
    },
  };
  return (
    <ListManager<IncentiveType, TypeValue>
      path="hr/incentive-types"
      code="INCENTIVE_TYPE"
      form={form}
      columns={{
        trailing: [
          {
            key: 'worth',
            header: t('Worth', 'القيمة'),
            cell: (item) => <Worth basis={item.basis} value={item.value} />,
          },
          {
            key: 'trigger',
            header: t('Granted', 'طريقة المنح'),
            cell: (item) => <span className="prSub">{words.triggers[item.trigger]}</span>,
          },
        ],
      }}
      copy={{
        title: t('Incentive rules', 'لائحة الحوافز'),
        description: t(
          'The incentives HR grants: a fixed amount, days of pay or a percent of the basic salary. A perfect-attendance rule is added by payroll to every month with no absence, unpaid leave or lateness.',
          'الحوافز التي تمنحها الموارد البشرية: مبلغ ثابت أو أيام من الأجر أو نسبة من الأجر الأساسي. حافز الانتظام يضيفه قسم الرواتب لكل شهر بلا غياب أو إجازة بدون أجر أو تأخير.',
        ),
        add: t('Add incentive', 'إضافة حافز'),
        edit: (name) => t(`Edit ${name}`, `تعديل ${name}`),
        search: t('Search incentives', 'البحث في الحوافز'),
        searchPlaceholder: t('Name, like Quality award', 'الاسم، مثل مكافأة الجودة'),
        noMatch: t('No matching incentives', 'لا توجد حوافز مطابقة'),
        emptyTitle: t('No incentive rules yet', 'لا توجد لائحة حوافز بعد'),
        emptyBody: t('Add the first incentive rule.', 'أضف أول حافز.'),
        taken: t('Another incentive already has this name.', 'يوجد حافز آخر بهذا الاسم.'),
        placeholders: { en: 'Quality award', ar: 'مكافأة الجودة' },
        failed: t('Could not load the incentive rules.', 'تعذر تحميل لائحة الحوافز.'),
      }}
    />
  );
}

function WorthField({ value, set, disabled, id }: NamesFieldProps<TypeValue>) {
  const { t } = useText();
  const words = useRecordText();
  return (
    <>
      <div className="nhField">
        <label>{t('Worth', 'القيمة')}</label>
        <Choice<IncentiveBasis>
          label={t('Worth', 'القيمة')}
          value={value.basis}
          onChange={(basis) => set({ basis, value: null })}
          options={incentiveBases.map((b) => [b, words.bases[b]] as const)}
        />
      </div>
      <div className="nhField">
        <label htmlFor={`${id}-value`}>
          {value.basis === 'FIXED'
            ? t('Amount', 'المبلغ')
            : value.basis === 'DAYS'
              ? t('Days of pay', 'أيام من الأجر')
              : t('Percent of basic salary', 'النسبة من الأجر الأساسي')}
        </label>
        {value.basis === 'FIXED' ? (
          <MoneyInput
            id={`${id}-value`}
            value={value.value}
            disabled={disabled}
            placeholder="500.00"
            onChange={(next) => set({ value: next })}
          />
        ) : (
          <NumberInput
            id={`${id}-value`}
            value={value.value}
            step={value.basis === 'DAYS' ? 0.25 : 0.01}
            max={value.basis === 'DAYS' ? 30 : 100}
            disabled={disabled}
            onChange={(next) => set({ value: next })}
          />
        )}
      </div>
      <div className="nhField">
        <label>{t('Granted', 'طريقة المنح')}</label>
        <Choice<IncentiveTrigger>
          label={t('Granted', 'طريقة المنح')}
          value={value.trigger}
          onChange={(trigger) => set({ trigger })}
          options={incentiveTriggers.map((x) => [x, words.triggers[x]] as const)}
        />
      </div>
    </>
  );
}
