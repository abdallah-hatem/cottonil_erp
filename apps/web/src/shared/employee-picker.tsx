'use client';
import type { PayrollEmployeeOption } from '@cottonil/shared';
import { localName, useText } from './locale';
import { SearchPicker } from './search-picker';

/*
 * Picks one employee for payroll (`GET /hr/payroll/employees`). Each row shows the code, the name
 * and the department in the current language.
 */

function OptionText({ option, ar }: { option: PayrollEmployeeOption; ar: boolean }) {
  return (
    <>
      <bdi className="epCode">{option.code}</bdi>
      <span className="epName">
        <bdi className="words">{option.fullName}</bdi>
      </span>
      <span className="epDept">
        <bdi className="words">{localName(option.department, ar)}</bdi>
      </span>
    </>
  );
}

export function EmployeePicker(props: {
  value: PayrollEmployeeOption | null;
  onChange: (next: PayrollEmployeeOption) => void;
  /** Trigger text with nobody chosen, e.g. "Choose an employee". */
  placeholder: string;
  /** The search box's example, e.g. "Name or code, like EMP-1001". */
  searchPlaceholder: string;
  id?: string;
  ariaLabel?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const { ar, t } = useText();
  return (
    <SearchPicker
      {...props}
      path="hr/payroll/employees"
      render={(option) => <OptionText option={option} ar={ar} />}
      describe={(option) => `${option.code} ${option.fullName}`}
      copy={{
        failed: t('Could not load employees.', 'تعذر تحميل الموظفين.'),
        noMatch: t('No employees found', 'لم يتم العثور على موظفين'),
        emptyTitle: t('No employees yet', 'لا يوجد موظفون بعد'),
        emptyBody: t(
          'HR adds employees from New hire.',
          'تضيف الموارد البشرية الموظفين من صفحة تعيين موظف جديد.',
        ),
      }}
    />
  );
}
