'use client';
import type { ReactNode } from 'react';
import { searchKey, type ListItemRef } from '@cottonil/shared';
import { localName, useText } from './locale';
import { SearchPicker, type SearchPickerCopy } from './search-picker';

/**
 * Picks one shown item of a managed list (§4) — a new hire's department, a preview line's type. The server searches the
 * list by either name (`GET <path>?q=&limit=20`, shown items only); each row reads in the current
 * language, and an item that is hidden (a filter offers those too, §1) says so. `emptyBody` says
 * where the list is kept (e.g. a link to the Departments screen).
 */
export function ListPicker<
  T extends ListItemRef & { isActive?: boolean } = ListItemRef & { isActive?: boolean },
>(props: {
  path: string;
  value: T | null;
  onChange: (next: T) => void;
  copy: Omit<SearchPickerCopy, 'emptyBody'> & { emptyBody: ReactNode };
  placeholder: string;
  searchPlaceholder: string;
  id?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  required?: boolean;
  disabled?: boolean;
  /** The whole list, already loaded: filtered in the browser, no request per open or keystroke. */
  items?: readonly T[];
}) {
  const { ar, t } = useText();
  const hidden = t('Hidden', 'مخفي');
  return (
    <SearchPicker<T>
      {...props}
      matches={matchesEitherName}
      render={(item) => (
        <>
          <span className="epName">
            <bdi className="words">{localName(item, ar)}</bdi>
          </span>
          {item.isActive === false ? <span className="epDept">{hidden}</span> : null}
        </>
      )}
      describe={(item) => localName(item, ar) + (item.isActive === false ? ` (${hidden})` : '')}
    />
  );
}

/** Every typed word appears in the English or the Arabic name, after the §3 search fold. */
function matchesEitherName(item: ListItemRef, q: string): boolean {
  const words = searchKey(q).split(' ').filter(Boolean);
  const names = [searchKey(item.nameEn), searchKey(item.nameAr)];
  return names.some((name) => {
    const compact = name.replaceAll(' ', '');
    return words.every((word) => name.includes(word)) || compact.includes(words.join(''));
  });
}
