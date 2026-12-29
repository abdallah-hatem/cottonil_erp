'use client';
import type { PayrollEmployeeOption } from '@cottonil/shared';
import { localName, useText } from './locale';
import { SearchPicker } from './search-picker';

/*
 * Picks one employee for payroll (`GET /hr/payroll/employees`). Each row shows the name and the
 * department in the current language; the code is searchable but not shown (owner, 2026-12-19).
 */

function OptionText({ option, ar }: { option: PayrollEmployeeOption; ar: boolean }) {
  return (
    <>
      <bdi className="words epName">{option.fullName}</bdi>
      <bdi className="words epDept">{localName(option.department, ar)}</bdi>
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
  ariaDescribedBy?: string;
  required?: boolean;
  disabled?: boolean;
  /** The lookup route: payroll's by default, HR's (`hr/employees/options`) on HR screens. */
  path?: string;
}) {
  const { ar, t } = useText();
  return (
    <SearchPicker
      {...props}
      path={props.path ?? 'hr/payroll/employees'}
      render={(option) => <OptionText option={option} ar={ar} />}
      describe={(option) => option.fullName}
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
