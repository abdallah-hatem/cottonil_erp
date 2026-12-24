'use client';
import { useRef } from 'react';
import { searchQueryMax } from '@cottonil/shared';
import { Icon } from './icon';
import { useText } from './locale';

/** The search box above a list: a magnifier, the text, and a clear button once there is any. */
export function SearchBox({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (text: string) => void;
  label: string;
  /** An example of what finds something, e.g. "Sewing". */
  placeholder: string;
}) {
  const { t } = useText();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="sbBox">
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        // Arabic typed on the English screen still reads right to left; the example follows the page.
        dir={value ? 'auto' : undefined}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={searchQueryMax}
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value ? (
        <button
          type="button"
          aria-label={t('Clear search', 'مسح البحث')}
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <Icon name="close" />
        </button>
      ) : null}
    </div>
  );
}
