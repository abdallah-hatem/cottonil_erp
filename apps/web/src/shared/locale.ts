import { createContext, useContext } from 'react';
import type { ListItemRef } from '@cottonil/shared';
export const Arabic = createContext(false);
export function useText() {
  const ar = useContext(Arabic);
  return { ar, t: (en: string, arabic: string) => (ar ? arabic : en) };
}
/** A list item's name in the current language (§4: a department shows in the screen's language). */
export function localName(item: Pick<ListItemRef, 'nameEn' | 'nameAr'>, ar: boolean) {
  return ar ? item.nameAr : item.nameEn;
}
