'use client';
import type { PayrollEmployeeOption } from '@cottonil/shared';
import { useText } from './locale';
import { SearchPicker } from './search-picker';

/*
 * Picks one employee (`GET /hr/employees/options`). Each row shows the name and the
 * department; the code is searchable but not shown (owner, 2026-12-19).
 */

function OptionText({ option }: { option: PayrollEmployeeOption }) {
  return (
    <>
      <bdi className="words epName">{option.fullName}</bdi>
      <bdi className="words epDept">{option.department.name}</bdi>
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
}) {
  const { t } = useText();
  return (
    <SearchPicker
      {...props}
      path="hr/employees/options"
      render={(option) => <OptionText option={option} />}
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
