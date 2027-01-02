import { HttpException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { neededKinds, normalizeValue, searchKey, searchTerms, validRule } from '@cottonil/shared';
import type {
  DirectoryView,
  EmployeeRule,
  EmployeeSearch,
  FileKind,
  FilterRule,
  StartState,
} from '@cottonil/shared';

// The Cairo day and the age rule live in `packages/shared`: the new-hire screen uses them too (§2).
import { yearsBefore as cutoff } from '@cottonil/shared';
import { literal } from '../../../common/utils/names.pure';
export { literal };
export { ageOn, cairoDay } from '@cottonil/shared';
/** `end` is the last working day: they have left from the day after it. */
export function startState(start: Date, today: Date, end: Date | null = null): StartState {
  if (start > today) return 'upcoming';
  return end && end < today ? 'left' : 'started';
}
type Where = Prisma.EmployeeWhereInput;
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
/** The columns the database folds with `search_fold`, by the filter that compares against them. */
const foldColumn = { fullName: 'foldName', jobTitle: 'foldJobTitle' } as const;
/**
 * A text filter against folded columns (§3): `احمد` finds "أحمد", `sewing` finds "Sewing". Equality
 * is `=` on the fold; the rest are LIKE, so wildcards stay literal.
 */
function foldedText(condition: EmployeeRule['condition'], value: string) {
  const key = searchKey(value);
  return condition === 'equals' ? key : { [condition]: literal(key) };
}
function clause({ field, condition, values }: EmployeeRule, today: Date): Where {
  const [first, last] = values;
  if (condition === 'oneOf')
    return {
      OR: values.map((value) => clause({ field, condition: 'equals', values: [value] }, today)),
    };
  // An employee without a level is not on this one: NOT alone would miss them (SQL's NULL).
  if (condition === 'notEquals' && field === 'levelId')
    return { OR: [{ levelId: null }, { levelId: { not: first } }] };
  if (condition === 'notEquals')
    return { NOT: clause({ field, condition: 'equals', values }, today) };
  if (field === 'status') {
    if (first === 'upcoming') return { startDate: { gt: today } };
    if (first === 'left') return { startDate: { lte: today }, endDate: { lt: today } };
    return { startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] };
  }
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
  // The department itself, chosen from the list; or its name as text (§4).
  if (field === 'departmentId') return { departmentId: first };
  if (field === 'levelId') return { levelId: first };
  if (field === 'department') {
    const fold = foldedText(condition, first);
    return { department: { fold } };
  }
  if (field === 'fullName' || field === 'jobTitle')
    return { [foldColumn[field]]: foldedText(condition, first) };
  // PostgreSQL insensitive string filters use ILIKE, including equality.
  if (field === 'nationalId' && condition === 'equals') return { nationalId: first };
  return { [field]: { [condition]: literal(first), mode: 'insensitive' } };
}
/** The search with its filters' values normalized; 400 `INVALID_INPUT` for a filter that makes no sense. */
export function checkedSearch<S extends { rules: FilterRule[] }>(input: S): S {
  const rules = input.rules.map((r) => ({
    ...r,
    values: r.values.map((value) => normalizeValue(r.field, value)),
  }));
  if (!rules.every(validRule)) throw new HttpException('INVALID_INPUT', 400);
  return { ...input, rules };
}
/** Who has a last working day is archived, even while it is still to come. */
const working: Where = { endDate: null };
/**
 * Who a tab of the directory lists. `until` is the last expiry day that counts as soon. Must agree
 * with `missingKinds`, which names the papers on the card.
 */
export function viewWhere(view: DirectoryView | undefined, until: Date): Where {
  if (view === undefined) return {};
  if (view === 'archived') return { endDate: { not: null } };
  if (view === 'current') return working;
  if (view === 'expiringDocs')
    return {
      ...working,
      OR: [{ idExpiryDate: { lte: until } }, { militaryExpiryDate: { lte: until } }],
    };
  const lacks = (kind: FileKind): Where => ({ files: { none: { kind } } });
  return {
    ...working,
    OR: [...neededKinds(false).map(lacks), { AND: [{ male: true }, lacks('militaryCertificate')] }],
  };
}
/** The directory's search: the typed name or code (`textSearch`) and the filters, both (§1). */
export function searchWhere({ q, match, rules }: EmployeeSearch, today: Date): Where {
  const text = textSearch(q);
  if (!rules.length) return text ?? {};
  const parts = rules.map((r) => clause(r, today));
  const filters: Where = match === 'all' ? { AND: parts } : { OR: parts };
  return text ? { AND: [text, filters] } : filters;
}
