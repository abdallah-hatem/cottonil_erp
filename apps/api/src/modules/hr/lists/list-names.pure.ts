import { HttpException } from '@nestjs/common';
import { searchKey, searchTerms } from '@cottonil/shared';
import { literal } from '../employees/employee-search';

/**
 * The managed lists' rules that need no database (§4). `code` names the list in error codes:
 * `DEPARTMENT` → `DEPARTMENT_NAME_EN_TAKEN`, `DEPARTMENT_HIDDEN`, `DEPARTMENT_NOT_FOUND`.
 */

/** The columns of a list item that reach a response (`ListItem`). */
export const listItemSelect = {
  id: true,
  nameEn: true,
  nameAr: true,
  sortOrder: true,
  isActive: true,
} as const;

/** How another record shows a list item (`ListItemRef`): an employee's department. */
export const listItemRef = { select: { id: true, nameEn: true, nameAr: true } } as const;

/**
 * The fold keys a name is compared by — the JS twin of the generated `fold_en` / `fold_ar` columns.
 * A name that folds to nothing (only marks or zero-width characters) is refused with 400.
 */
export function nameKeys(names: { nameEn?: string; nameAr?: string }) {
  const keys = {
    en: names.nameEn === undefined ? undefined : searchKey(names.nameEn),
    ar: names.nameAr === undefined ? undefined : searchKey(names.nameAr),
  };
  if (keys.en === '' || keys.ar === '') throw new HttpException('INVALID_INPUT', 400);
  return keys;
}

/** 409 naming the language whose name another item (shown or hidden) already has. */
export function nameTaken(code: string, language: 'en' | 'ar') {
  return new HttpException(`${code}_NAME_${language.toUpperCase()}_TAKEN`, 409);
}

/**
 * A list item a new record may point at: it must exist (400 `<CODE>_NOT_FOUND`) and be shown
 * (400 `<CODE>_HIDDEN`). Records that already point at a hidden item keep it.
 */
export function assertSelectable(code: string, item: { isActive: boolean } | null): void {
  if (!item) throw new HttpException(`${code}_NOT_FOUND`, 400);
  if (!item.isActive) throw new HttpException(`${code}_HIDDEN`, 400);
}

/** True when `update` would change something on `item`. A save that changes nothing is not audited. */
export function changes<T extends object>(item: T, update: Partial<T>): boolean {
  return (Object.keys(update) as (keyof T)[]).some(
    (key) => update[key] !== undefined && update[key] !== item[key],
  );
}

/**
 * A list's search (§4), by the §3 rule: every typed word is in one of the two names, in any order,
 * or the text without spaces is in that name without spaces. Undefined when nothing is left to search for.
 */
export function eitherName(query: string | undefined): { OR: object[] } | undefined {
  const terms = searchTerms(query);
  if (!terms) return undefined;
  const every = (fold: 'foldEn' | 'foldAr') => ({
    AND: terms.words.map((word) => ({ [fold]: { contains: literal(word) } })),
  });
  const compact = { contains: literal(terms.compact) };
  return {
    OR: [every('foldEn'), { compactEn: compact }, every('foldAr'), { compactAr: compact }],
  };
}
