import type { Prisma } from '@prisma/client';
import { searchKey, searchTerms } from '@cottonil/shared';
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
/**
 * The free-text employee search, ported from the school ERP's `searchWhere` (school 11c5a92b,
 * apps/api/src/common/repositories/search.ts). The database keeps `search_text` (search_fold of
 * code and full name) and `search_compact` (the same without spaces). The typed text is folded with
 * `searchKey`, which also makes Arabic-Indic and Persian digits Western on both sides, so `١٠٠١`
 * finds `EMP-1001` and `ريم 007` finds `ريم ٠٠٧`. A row matches when every word is in
 * `search_text`, or the text without spaces is in `search_compact`. Case is folded on both sides,
 * so it is a plain trigram-indexed LIKE. Undefined when nothing is left of the query.
 */
export function textSearch(query: string | undefined): Where | undefined {
  const terms = searchTerms(query);
  if (!terms) return undefined;
  const compact: Where = { searchCompact: { contains: literal(terms.compact) } };
  // One word: "in search_text" implies "in search_compact", so the compact check alone is the rule.
  if (terms.words.length === 1) return compact;
  return {
    OR: [{ AND: terms.words.map((w) => ({ searchText: { contains: literal(w) } })) }, compact],
  };
}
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
  // The department's either name, both sides folded (§3 fold, §4): `sewing` finds "Sewing",
  // `الجوده` finds "الجودة". Equality is `=` on the fold; the rest are LIKE, so wildcards stay literal.
  if (field === 'department') {
    const key = searchKey(first);
    const fold = condition === 'equals' ? key : { [condition]: literal(key) };
    return { department: { OR: [{ foldEn: fold }, { foldAr: fold }] } };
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
