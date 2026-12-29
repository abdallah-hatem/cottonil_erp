import { HttpException } from '@nestjs/common';

export {
  changes,
  eitherName,
  listItemRef,
  nameKeys,
  nameTaken,
} from '../../../common/utils/names.pure';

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

/**
 * A list item a new record may point at: it must exist (400 `<CODE>_NOT_FOUND`) and be shown
 * (400 `<CODE>_HIDDEN`). Records that already point at a hidden item keep it.
 */
export function assertSelectable(code: string, item: { isActive: boolean } | null): void {
  if (!item) throw new HttpException(`${code}_NOT_FOUND`, 400);
  if (!item.isActive) throw new HttpException(`${code}_HIDDEN`, 400);
}
