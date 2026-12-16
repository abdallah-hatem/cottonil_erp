export const employeeFields = [
  'nationalId',
  'fullName',
  'code',
  'department',
  'jobTitle',
  'startDate',
  'birthDate',
  'age',
  'status',
] as const;
export type EmployeeField = (typeof employeeFields)[number];
const text = ['equals', 'notEquals', 'startsWith', 'endsWith', 'contains', 'oneOf'] as const;
const dates = ['equals', 'before', 'after', 'between'] as const;
const numbers = ['equals', 'notEquals', 'less', 'greater', 'between', 'oneOf'] as const;
export type Condition = (typeof text | typeof dates | typeof numbers)[number];
export function conditions(field: EmployeeField): readonly Condition[] {
  if (field === 'age') return numbers;
  if (field === 'birthDate' || field === 'startDate') return dates;
  if (field === 'status') return ['equals', 'notEquals'];
  return text;
}
export type StartState = 'started' | 'upcoming';
export interface EmployeeRule {
  field: EmployeeField;
  condition: Condition;
  values: string[];
}
export interface EmployeeSearch {
  match: 'all' | 'any';
  rules: EmployeeRule[];
  page: number;
  limit: number;
}
export const maxRules = 12;
export const maxValues = 50;
export function normalizeValue(field: EmployeeField, value: string) {
  // Free text is stored verbatim, including the digit script used by HR.
  if (field === 'fullName' || field === 'department' || field === 'jobTitle') return value.trim();
  return value.trim().replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15));
}
export function validRule({ field, condition, values }: EmployeeRule) {
  if (!conditions(field).includes(condition) || !values.length || values.length > maxValues)
    return false;
  if (condition !== 'oneOf' && values.length !== (condition === 'between' ? 2 : 1)) return false;
  if (
    !values.every((v) => {
      if (!v || v.length > 150 || v.includes('\0')) return false;
      if (field === 'age') return /^\d{1,3}$/.test(v);
      if (field === 'nationalId') return /^\d{1,14}$/.test(v);
      if (field === 'status') return v === 'started' || v === 'upcoming';
      if (field === 'startDate' || field === 'birthDate') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000')) return false;
        const d = new Date(v);
        return Number.isFinite(d.valueOf()) && d.toISOString().slice(0, 10) === v;
      }
      return true;
    })
  )
    return false;
  return (
    condition !== 'between' ||
    (field === 'age' ? Number(values[0]) <= Number(values[1]) : values[0] <= values[1])
  );
}
