import { HttpException } from '@nestjs/common';
import { searchKey, searchTerms } from '@cottonil/shared';

/**
 * Rules for records with a name: a managed list's items (§4) and the companies (§5).
 * They need no database. `code` names the record in error codes (`DEPARTMENT`, `COMPANY`).
 */

/** Text for a Prisma `contains`, with LIKE's wildcards taken literally. */
export const literal = (s: string) => s.replace(/[\\%_]/g, '\\$&');

/** How another record shows a list item (`ListItemRef`): an employee's department. */
export const listItemRef = { select: { id: true, name: true } } as const;

/**
 * The fold key a name is compared by — the JS twin of the generated `fold` column.
 * A name that folds to nothing (only marks or zero-width characters) is refused with 400.
 */
export function nameKey(name: string): string;
export function nameKey(name: string | undefined): string | undefined;
export function nameKey(name: string | undefined) {
  const key = name === undefined ? undefined : searchKey(name);
  if (key === '') throw new HttpException('INVALID_INPUT', 400);
  return key;
}

/** 409 for a name another item (shown or hidden) already has. */
export function nameTaken(code: string) {
  return new HttpException(`${code}_NAME_TAKEN`, 409);
}

/** True when `update` would change something on `item`. A save that changes nothing is not audited. */
export function changes<T extends object>(item: T, update: Partial<T>): boolean {
  return (Object.keys(update) as (keyof T)[]).some(
    (key) => update[key] !== undefined && update[key] !== item[key],
  );
}

/**
 * A list's search (§4), by the §3 rule: every typed word is in the name, in any order, or the text
 * without spaces is in the name without spaces. Undefined when nothing is left to search for.
 */
export function nameSearch(query: string | undefined): { OR: object[] } | undefined {
  const terms = searchTerms(query);
  if (!terms) return undefined;
  return {
    OR: [
      { AND: terms.words.map((word) => ({ fold: { contains: literal(word) } })) },
      { compact: { contains: literal(terms.compact) } },
    ],
  };
}
