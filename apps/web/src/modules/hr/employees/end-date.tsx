'use client';
import { useState } from 'react';
import type { EmployeeProfile } from '@cottonil/shared';
import { api } from '@/lib/api';
import { DatePicker } from '@/shared/date-picker';
import { Field, FormDialog } from '@/shared/form-dialog';
import { errorCode } from '@/shared/use-data';
import { useLabels } from './labels';

export type EndDate = Pick<EmployeeProfile, 'endDate' | 'status'>;

/** HR records the employee's last working day, or clears it when they stay or come back. */
export function EndDateDialog({
  employeeId,
  startDate,
  endDate,
  onClose,
  onSaved,
}: {
  employeeId: string;
  startDate: string;
  endDate: string | null;
  onClose: () => void;
  onSaved: (next: EndDate) => void;
}) {
  const { t } = useLabels();
  const [value, setValue] = useState(endDate ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const early = t(
    'The last working day cannot be before the hire date.',
    'لا يمكن أن يسبق آخر يوم عمل تاريخ التعيين.',
  );
  const dated = /^\d{4}-\d{2}-\d{2}$/.test(value);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<EndDate>(
        `hr/employees/${employeeId}/end-date`,
        { endDate: value || null },
        undefined,
        { method: 'PUT' },
      );
      onSaved(res.data);
    } catch (err) {
      setError(
        errorCode(err) === 'END_BEFORE_START'
          ? early
          : t('Could not save. Please retry.', 'تعذر الحفظ. حاول مرة أخرى.'),
      );
      setBusy(false);
    }
  }

  return (
    <FormDialog
      title={t('Last working day', 'آخر يوم عمل')}
      onClose={onClose}
      onSubmit={save}
      saving={busy}
      ready={value === '' || (dated && value >= startDate)}
      failure={error ?? (dated && value < startDate ? early : null)}
      busyLabel={t('Saving…', 'جار الحفظ…')}
      submitLabel={t('Save', 'حفظ')}
    >
      <Field
        label={t('Last working day', 'آخر يوم عمل')}
        htmlFor="end-date"
        hint={t(
          'Saving a date moves them to Archived. Pay stops after this day, and payroll leaves them out from the next month. Leave it empty if they stay or come back.',
          'حفظ التاريخ ينقل الموظف إلى الأرشيف. يتوقف الأجر بعد هذا اليوم، ولا يدخل الموظف في المسير من الشهر التالي. اتركه فارغًا إن كان مستمرًا أو عاد للعمل.',
        )}
      >
        <DatePicker
          id="end-date"
          value={value}
          onChange={setValue}
          min={startDate}
          placeholder={t('Choose a date', 'اختر تاريخًا')}
        />
      </Field>
    </FormDialog>
  );
}
