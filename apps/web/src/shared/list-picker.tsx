'use client';
import type { ReactNode } from 'react';
import type { ListItemRef } from '@cottonil/shared';
import { localName, useText } from './locale';
import { SearchPicker, type SearchPickerCopy } from './search-picker';

/**
 * Picks one shown item of a managed list (§4) — a new hire's department, a preview line's type. The server searches the
 * list by either name (`GET <path>?q=&limit=20`, shown items only); each row reads in the current
 * language. `emptyBody` says where the list is kept (e.g. a link to the Departments screen).
 */
export function ListPicker<T extends ListItemRef = ListItemRef>(props: {
  path: string;
  value: T | null;
  onChange: (next: T) => void;
  copy: Omit<SearchPickerCopy, 'emptyBody'> & { emptyBody: ReactNode };
  placeholder: string;
  searchPlaceholder: string;
  id?: string;
  ariaLabel?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const { ar } = useText();
  return (
    <SearchPicker<T>
      {...props}
      render={(item) => (
        <span className="epName">
          <bdi className="words">{localName(item, ar)}</bdi>
        </span>
      )}
      describe={(item) => localName(item, ar)}
    />
  );
}
