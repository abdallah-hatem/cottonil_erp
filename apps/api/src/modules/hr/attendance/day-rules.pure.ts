import {
  isDayRule,
  type DayField,
  type EmployeeField,
  type FilterRule,
  type SearchFilters,
} from '@cottonil/shared';

/** What one employee's day answers to the filters on it. */
export type DayFacts = Record<Exclude<DayField, 'late' | 'leftEarly'>, boolean | number>;

/** Whether the day matches one filter. Minutes start at 1, so on time never matches them. */
export function matchesDay(
  { field, condition, values }: FilterRule<DayField>,
  facts: DayFacts,
): boolean {
  const fact =
    field === 'late'
      ? facts.lateMinutes
      : field === 'leftEarly'
        ? facts.earlyMinutes
        : facts[field];
  if (condition === 'equals') return Boolean(fact) === (values[0] === 'yes');
  return (
    Number(fact) >= Number(values[0]) &&
    (condition !== 'between' || Number(fact) <= Number(values[1]))
  );
}

/** A search's filters apart: those the employee's record answers, and those only the day does. */
export function splitRules(rules: SearchFilters<EmployeeField | DayField>['rules']) {
  const day = rules.filter(isDayRule);
  const employee = rules.filter((r): r is FilterRule<EmployeeField> => !isDayRule(r));
  return { day, employee };
}
