import type { Condition, EmployeeField, StartState } from '@cottonil/shared';
import { useText } from '@/shared/locale';
export function useLabels() {
  const { t, ar } = useText();
  const fields: Record<EmployeeField, string> = {
    nationalId: t('National ID', 'الرقم القومي'),
    fullName: t('Employee name', 'اسم الموظف'),
    code: t('Employee code', 'كود الموظف'),
    department: t('Department', 'القسم'),
    jobTitle: t('Job title', 'المسمى الوظيفي'),
    startDate: t('Hire date', 'تاريخ التعيين'),
    birthDate: t('Date of birth', 'تاريخ الميلاد'),
    age: t('Age', 'العمر'),
    status: t('Status', 'الحالة'),
  };
  const ops: Record<Condition, string> = {
    equals: t('Equals', 'يساوي'),
    notEquals: t('Does not equal', 'لا يساوي'),
    startsWith: t('Starts with', 'يبدأ بـ'),
    endsWith: t('Ends with', 'ينتهي بـ'),
    contains: t('Contains', 'يحتوي على'),
    oneOf: t('Is one of', 'واحد من'),
    less: t('Less than', 'أقل من'),
    greater: t('Greater than', 'أكبر من'),
    before: t('Before', 'قبل'),
    after: t('After', 'بعد'),
    between: t('Between', 'بين'),
  };
  const states: Record<StartState, string> = {
    started: t('Started', 'باشر العمل'),
    upcoming: t('Upcoming', 'لم يبدأ بعد'),
  };
  const date = (value: string) =>
    new Date(value).toLocaleDateString(ar ? 'ar-EG' : 'en-GB', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  return { ar, t, fields, ops, states, date };
}
