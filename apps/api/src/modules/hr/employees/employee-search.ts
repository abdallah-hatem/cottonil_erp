import type { Prisma } from '@prisma/client';
import type { EmployeeRule, EmployeeSearch, StartState } from '@cottonil/shared';

export function cairoDay(now = new Date()) {
  return new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(now));
}
export function startState(start: Date, today: Date): StartState {
  return start > today ? 'upcoming' : 'started';
}
// Clamp 29 February to the end of the target month in a non-leap year.
function cutoff(today: Date, years: number) {
  const year = today.getUTCFullYear() - years;
  const month = today.getUTCMonth();
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(last, today.getUTCDate())));
}
export function ageOn(birth: Date, today: Date) {
  const years = today.getUTCFullYear() - birth.getUTCFullYear();
  return years - Number(birth > cutoff(today, years));
}
type Where = Prisma.EmployeeWhereInput;
export const literal = (s: string) => s.replace(/[\\%_]/g, '\\$&');
function clause({ field, condition, values }: EmployeeRule, today: Date): Where {
  const [first, last] = values;
  if (condition === 'oneOf')
    return {
      OR: values.map((value) => clause({ field, condition: 'equals', values: [value] }, today)),
    };
  if (condition === 'notEquals')
    return { NOT: clause({ field, condition: 'equals', values }, today) };
  if (field === 'status')
    return { startDate: first === 'started' ? { lte: today } : { gt: today } };
  if (field === 'age') {
    const upper = cutoff(today, Number(first));
    if (condition === 'less') return { birthDate: { gt: upper } };
    if (condition === 'greater') return { birthDate: { lte: cutoff(today, Number(first) + 1) } };
    return { birthDate: { lte: upper, gt: cutoff(today, Number(last ?? first) + 1) } };
  }
  if (field === 'birthDate' || field === 'startDate') {
    const date = new Date(first);
    const filter =
      condition === 'between'
        ? { gte: date, lte: new Date(last) }
        : condition === 'before'
          ? { lt: date }
          : condition === 'after'
            ? { gt: date }
            : { equals: date };
    return { [field]: filter };
  }
  // PostgreSQL insensitive string filters use ILIKE, including equality.
  if (field === 'nationalId' && condition === 'equals') return { nationalId: first };
  return { [field]: { [condition]: literal(first), mode: 'insensitive' } };
}
export function searchWhere({ match, rules }: EmployeeSearch, today: Date): Where {
  if (!rules.length) return {};
  const parts = rules.map((r) => clause(r, today));
  return match === 'all' ? { AND: parts } : { OR: parts };
}
