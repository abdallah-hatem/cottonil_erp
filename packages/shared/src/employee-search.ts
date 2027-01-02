import { normalizeDigits } from './new-hire';
import { searchKey, typedQuery } from './search';

export const employeeFields = [
  'nationalId',
  'fullName',
  'code',
  // The department's name as text, or the department itself by id: the screen picks one from the list.
  'department',
  'departmentId',
  'jobTitle',
  'startDate',
  'birthDate',
  'age',
  'status',
  // The employee's level by id (attendance only).
  'levelId',
] as const;
export type EmployeeField = (typeof employeeFields)[number];
/** The fields the directory offers: a department is chosen from the list (§1), not typed. */
export const directoryFields = employeeFields.filter(
  (field) => field !== 'department' && field !== 'levelId',
);
/** What only a day of attendance answers yes or no. */
export const dayFlags = [
  'absent',
  'late',
  'missingPunchOut',
  'leftEarly',
  'onLeave',
  'noFingerprintId',
] as const;
export const dayMinutes = ['lateMinutes', 'earlyMinutes'] as const;
export const dayFields = [...dayFlags, ...dayMinutes] as const;
export type DayField = (typeof dayFields)[number];
/** The fields daily attendance offers: the day's own first, then the directory's and the level. */
export const attendanceFields = [
  'absent',
  'late',
  'lateMinutes',
  'missingPunchOut',
  'leftEarly',
  'earlyMinutes',
  'onLeave',
  'noFingerprintId',
  'levelId',
  ...directoryFields,
] as const;
/** Every column a filter may be on. */
export type FilterField = EmployeeField | DayField;
const isOneOf = <T extends string>(list: readonly T[], field: string): field is T =>
  list.some((f) => f === field);
export const isDayFlag = (field: FilterField) => isOneOf(dayFlags, field);
export const isDayMinutes = (field: FilterField) => isOneOf(dayMinutes, field);
export const isDayRule = (rule: FilterRule): rule is FilterRule<DayField> =>
  isOneOf(dayFields, rule.field);
const text = ['equals', 'notEquals', 'startsWith', 'endsWith', 'contains', 'oneOf'] as const;
const dates = ['equals', 'before', 'after', 'between'] as const;
const numbers = ['equals', 'notEquals', 'less', 'greater', 'between', 'oneOf'] as const;
const minutes = ['atLeast', 'between'] as const;
export type Condition = (typeof text | typeof dates | typeof numbers | typeof minutes)[number];
export function conditions(field: FilterField): readonly Condition[] {
  if (isDayFlag(field)) return ['equals'];
  if (isDayMinutes(field)) return minutes;
  if (field === 'age') return numbers;
  if (field === 'birthDate' || field === 'startDate') return dates;
  if (field === 'status' || field === 'departmentId' || field === 'levelId')
    return ['equals', 'notEquals'];
  return text;
}
/** Not started yet, employed, or gone: past their last working day. */
export type StartState = 'started' | 'upcoming' | 'left';
export const startStates: readonly StartState[] = ['started', 'upcoming', 'left'];
export interface FilterRule<F extends FilterField = FilterField> {
  field: F;
  condition: Condition;
  values: string[];
}
export type EmployeeRule = FilterRule<EmployeeField>;
/**
 * The directory's tabs: the current employees, those of them with papers missing or expiring, and the
 * archived, who have a last working day recorded.
 */
export const directoryViews = ['current', 'missingDocs', 'expiringDocs', 'archived'] as const;
export type DirectoryView = (typeof directoryViews)[number];
export interface EmployeeSearch {
  /** Name or code, matched as the payroll lookup does (§3); an employee must match the rules too. */
  q?: string;
  match: 'all' | 'any';
  rules: EmployeeRule[];
  /** One tab of the directory; left out, everyone. */
  view?: DirectoryView;
  page: number;
  limit: number;
}
export const maxRules = 12;
export const maxValues = 50;
/** Employees per page: whole rows of 3, 2 and 1 cards, as the school ERP's directory. */
export const employeesPageSize = 12;
/** Free text compared after the §3 fold (letter variants, marks, case, digit script, spaces). */
const folded = (field: FilterField) =>
  field === 'fullName' || field === 'department' || field === 'jobTitle';
export function normalizeValue(field: FilterField, value: string) {
  // Free text keeps the digit script HR typed; the fold evens it out when it is compared.
  return folded(field) ? value.trim() : normalizeDigits(value.trim());
}
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function validRule({ field, condition, values }: FilterRule) {
  if (!conditions(field).includes(condition) || !values.length || values.length > maxValues)
    return false;
  if (condition !== 'oneOf' && values.length !== (condition === 'between' ? 2 : 1)) return false;
  if (
    !values.every((v) => {
      if (!v || v.length > 150 || v.includes('\0')) return false;
      if (field === 'age') return /^\d{1,3}$/.test(v);
      if (field === 'nationalId') return /^\d{1,14}$/.test(v);
      if (field === 'status') return startStates.some((state) => state === v);
      if (field === 'departmentId' || field === 'levelId') return uuid.test(v);
      if (isDayFlag(field)) return v === 'yes' || v === 'no';
      if (isDayMinutes(field)) return /^\d{1,4}$/.test(v) && Number(v) >= 1 && Number(v) <= 1440;
      // Only marks or zero-width characters: nothing to compare, and "contains" would match everyone.
      if (folded(field)) return searchKey(v) !== '';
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
    (field === 'age' || isDayMinutes(field)
      ? Number(values[0]) <= Number(values[1])
      : values[0] <= values[1])
  );
}

/** A filter with nothing typed in any of its boxes: it is ignored (§1). */
export function blankRule({ values }: FilterRule) {
  return values.every((v) => !searchKey(v));
}
/** A filter as typed → as it is sent: a list is split at its commas, every value normalized. */
export function cleanRule<F extends FilterField>({
  field,
  condition,
  values,
}: FilterRule<F>): FilterRule<F> {
  const parts = condition === 'oneOf' ? values.join(',').split(/[,،;؛]/) : values;
  return { field, condition, values: parts.map((v) => normalizeValue(field, v)) };
}

/*
 * The directory's search in the page's address (§1): `?q=&match=any&f=<field>.<condition>.<values>`,
 * so Back and a reload restore it. National IDs and birth dates never go there. They, and filters
 * too long for an address, are "kept": the caller holds them in the browser tab only.
 */

/** A directory search without its page. */
export type DirectoryFilters = SearchFilters<EmployeeField>;
/** The same, for a screen whose filters are on the columns `F`. */
export interface SearchFilters<F extends FilterField> {
  q: string;
  match: 'all' | 'any';
  rules: FilterRule<F>[];
}
/** What stays out of the address: the typed text, and filters with their place among the others. */
export interface KeptFilters {
  q?: string;
  rules: [place: number, rule: string][];
}
/** Longer than this, an address may be refused on reload; the rest of the filters are kept. */
const addressMax = 2000;
/**
 * Six digits or more in a text box read as (part of) a national ID or a date, not a name or code:
 * no page puts such a text in its address.
 */
export const looksPersonal = (text: string) => normalizeDigits(text).replace(/\D/g, '').length >= 6;
function personal({ field, values }: EmployeeRule) {
  if (field === 'nationalId' || field === 'birthDate') return true;
  return (field === 'code' || folded(field)) && values.some(looksPersonal);
}
const several = (condition: string) => condition === 'oneOf' || condition === 'between';
function ruleText({ field, condition, values }: EmployeeRule) {
  // Values of a list or a range never hold a comma (`cleanRule`); a single value may.
  return [field, condition, values.join(',')].join('.');
}
function readRule(text: unknown): EmployeeRule | null {
  const parts = typeof text === 'string' ? /^(\w+)\.(\w+)\.([^]*)$/.exec(text) : null;
  const field = directoryFields.find((f) => f === parts?.[1]);
  if (!parts || !field) return null;
  const condition = parts[2] as Condition;
  const values = several(condition) ? parts[3].split(',') : [parts[3]];
  const rule = cleanRule({ field, condition, values });
  return validRule(rule) ? rule : null;
}

export function writeFilters({ q, match, rules }: DirectoryFilters): {
  params: URLSearchParams;
  kept: KeptFilters | null;
} {
  const params = new URLSearchParams();
  const kept: KeptFilters = { rules: [] };
  if (looksPersonal(q)) kept.q = q;
  else if (q) params.set('q', q);
  if (match === 'any') params.set('match', 'any');
  rules.forEach((rule, place) => {
    const text = ruleText(rule);
    const length = params.toString().length + encodeURIComponent(text).length;
    if (personal(rule) || length > addressMax) kept.rules.push([place, text]);
    else params.append('f', text);
  });
  return { params, kept: kept.q || kept.rules.length ? kept : null };
}

/**
 * The search an address and the tab's kept part describe. Anything malformed, or personal and typed
 * into the address by hand, is dropped: the worst address is the plain directory, never an error.
 */
export function readFilters(params: URLSearchParams, kept: KeptFilters | null): DirectoryFilters {
  const q = typedQuery(params.get('q'));
  const rules = params
    .getAll('f')
    .map(readRule)
    .filter((rule): rule is EmployeeRule => rule !== null && !personal(rule));
  for (const [place, text] of kept?.rules ?? []) {
    const rule = readRule(text);
    if (rule) rules.splice(place, 0, rule);
  }
  return {
    q: kept?.q ? typedQuery(kept.q) : looksPersonal(q) ? '' : q,
    match: params.get('match') === 'any' ? 'any' : 'all',
    rules: rules.slice(0, maxRules),
  };
}
