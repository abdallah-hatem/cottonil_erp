'use client';
import {
  useEffect,
  useMemo,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Popover } from 'radix-ui';
import { normalizeDigits, type Meta } from '@cottonil/shared';
import { api } from '@/lib/api';
import { Icon } from './icon';
import { useText } from './locale';

/*
 * Picks one record the server searches (`GET <path>?q=&limit=20`) as the person types, after a
 * short pause; no list ships with the page. The list says when nothing matches, says where the
 * first record is made when there are none, and offers a retry when the lookup fails. The payroll
 * employee picker and the managed-list pickers (a new hire's department) are this with their own
 * rows and copy.
 */

const LIMIT = 20;
const DEBOUNCE_MS = 250;
const MAX_QUERY = 100;

type Lookup<T> =
  { key: string; failed: false; options: T[]; total: number } | { key: string; failed: true };

export interface SearchPickerCopy {
  /** The lookup failed, e.g. "Could not load employees." */
  failed: string;
  /** A search found nothing, e.g. "No employees found". */
  noMatch: string;
  /** Nothing exists yet: a title, and where the first one is made. */
  emptyTitle: string;
  emptyBody: ReactNode;
}

export interface SearchPickerProps<T extends { id: string }> {
  /** API path searched with `q` and `limit`, e.g. `hr/employees/options` (may carry its own query). */
  path: string;
  value: T | null;
  onChange: (next: T) => void;
  /** How a row and the chosen value read. */
  render: (option: T) => ReactNode;
  /** The chosen value as text, for the trigger's accessible name. */
  describe: (option: T) => string;
  copy: SearchPickerCopy;
  /** Trigger text with nothing chosen, e.g. "Choose an employee". */
  placeholder: string;
  /** The search box's example, e.g. "Name or code, like EMP-1001". */
  searchPlaceholder: string;
  id?: string;
  ariaLabel?: string;
  /** Ids of the notes under the picker (its problem), read out with the trigger. */
  ariaDescribedBy?: string;
  required?: boolean;
  disabled?: boolean;
  /**
   * The whole list, already loaded: the picker filters it in the browser with `matches` and sends
   * no request (a short managed list, as the school ERP's pickers do). Without it the server searches.
   */
  items?: readonly T[];
  matches?: (item: T, q: string) => boolean;
  /** Inside a dialog, whose scroll lock would otherwise stop the list from scrolling. */
  inDialog?: boolean;
}

export function SearchPicker<T extends { id: string }>({
  path,
  value,
  onChange,
  render,
  describe,
  copy,
  placeholder,
  searchPlaceholder,
  id,
  ariaLabel,
  ariaDescribedBy,
  required = false,
  disabled = false,
  items,
  matches,
  inDialog = false,
}: SearchPickerProps<T>) {
  const { ar, t } = useText();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [lookup, setLookup] = useState<Lookup<T> | null>(null);
  const [shown, setShown] = useState<T[]>([]);
  const [active, setActive] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const q = normalizeDigits(query.trim()).slice(0, MAX_QUERY);
  const key = `${path}\u0000${q}\u0000${attempt}`;

  useEffect(() => {
    if (!open || items) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        const params = new URLSearchParams({ q, limit: String(LIMIT) });
        api<T[]>(`${path}${path.includes('?') ? '&' : '?'}${params}`, undefined, controller.signal)
          .then((res) => {
            if (controller.signal.aborted) return;
            const options = Array.isArray(res.data) ? res.data : [];
            const meta: Meta | undefined = res.meta;
            setLookup({ key, failed: false, options, total: meta?.total ?? options.length });
            setShown(options);
            setActive(0);
          })
          .catch(() => {
            if (controller.signal.aborted) return;
            setLookup({ key, failed: true });
            setShown([]);
          });
      },
      q ? DEBOUNCE_MS : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, q, key, path, items]);

  // A loaded list is filtered here, in the browser; only a server-searched picker waits on a lookup.
  const local = useMemo<Lookup<T> | null>(() => {
    if (!items) return null;
    const options = q && matches ? items.filter((item) => matches(item, q)) : [...items];
    return { key, failed: false, options, total: options.length };
  }, [items, matches, q, key]);
  const current = local ?? (lookup?.key === key ? lookup : null);
  const loading = open && current === null;
  const failed = current?.failed === true;
  const options = current && !current.failed ? current.options : loading ? shown : [];
  const activeOption = options[Math.min(active, options.length - 1)];
  const optionId = (option: T) => `${listId}-${option.id}`;

  function change(next: boolean) {
    if (next) {
      setQuery('');
      setActive(0);
    }
    setOpen(next);
  }

  function pick(option: T) {
    onChange(option);
    setOpen(false);
  }

  function moveTo(index: number) {
    if (!options.length) return;
    const next = Math.max(0, Math.min(index, options.length - 1));
    setActive(next);
    const target = options[next];
    if (target) document.getElementById(optionId(target))?.scrollIntoView({ block: 'nearest' });
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveTo(active + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveTo(active - 1);
    } else if (e.key === 'Home' && e.ctrlKey) {
      e.preventDefault();
      moveTo(0);
    } else if (e.key === 'End' && e.ctrlKey) {
      e.preventDefault();
      moveTo(options.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeOption && !loading) pick(activeOption);
    }
  }

  const more =
    current && !current.failed && current.total > current.options.length
      ? t(
          `Showing ${current.options.length} of ${current.total} — type to narrow`,
          `يظهر ${current.options.length} من ${current.total} — اكتب لتضييق البحث`,
        )
      : null;

  return (
    <Popover.Root modal={inDialog} open={open} onOpenChange={change}>
      <Popover.Trigger asChild>
        <button
          id={id}
          type="button"
          className={value ? 'choice epTrigger' : 'choice epTrigger epEmpty'}
          disabled={disabled}
          aria-label={
            ariaLabel ? `${ariaLabel}: ${value ? describe(value) : placeholder}` : undefined
          }
          aria-describedby={ariaDescribedBy}
          aria-haspopup="listbox"
          aria-expanded={open}
          data-required={required || undefined}
          data-value={value?.id}
        >
          <span className="grow epValue">{value ? render(value) : placeholder}</span>
          <Icon name="caretDown" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="box epPop"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          dir={ar ? 'rtl' : 'ltr'}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            searchRef.current?.focus();
          }}
        >
          <div className="epSearch">
            <Icon name="search" />
            <input
              ref={searchRef}
              type="search"
              role="combobox"
              dir={query ? 'auto' : undefined}
              autoComplete="off"
              spellCheck={false}
              maxLength={MAX_QUERY}
              enterKeyHint="go"
              aria-label={ariaLabel ?? searchPlaceholder}
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeOption && !loading ? optionId(activeOption) : undefined}
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          {failed ? (
            <div role="alert" className="epState">
              <p>{copy.failed}</p>
              <button
                type="button"
                className="nhSmallBtn"
                onClick={() => {
                  setAttempt((n) => n + 1);
                  searchRef.current?.focus();
                }}
              >
                <Icon name="retry" />
                {t('Retry', 'إعادة المحاولة')}
              </button>
            </div>
          ) : (
            <ul
              id={listId}
              role="listbox"
              aria-label={ariaLabel ?? placeholder}
              aria-busy={loading || undefined}
              className={
                loading && options.length
                  ? 'epList scrollbar-clean epDim'
                  : 'epList scrollbar-clean'
              }
            >
              {options.map((option, index) => {
                const isSelected = option.id === value?.id;
                return (
                  <li
                    key={option.id}
                    id={optionId(option)}
                    role="option"
                    aria-selected={isSelected}
                    data-active={option === activeOption || undefined}
                    className="epOption"
                    onMouseMove={() => setActive(index)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      // Like Enter: a row from the previous search can't be picked mid-search.
                      if (!loading) pick(option);
                    }}
                  >
                    <span className="epText">{render(option)}</span>
                    {isSelected ? <Icon name="check" /> : null}
                  </li>
                );
              })}
              {/* As tall as a full list, so the panel opens on the side that has room for the rows. */}
              {loading && !options.length
                ? [0, 1, 2, 3, 4, 5].map((n) => (
                    <li key={n} role="presentation" className="epSkeleton" aria-hidden="true" />
                  ))
                : null}
              {current && !current.failed && !options.length ? (
                <li role="presentation" className="epState">
                  {q ? (
                    copy.noMatch
                  ) : (
                    <>
                      <p className="epStateTitle">{copy.emptyTitle}</p>
                      <p>{copy.emptyBody}</p>
                    </>
                  )}
                </li>
              ) : null}
            </ul>
          )}
          {more ? (
            <p role="status" className="epMore">
              {more}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
