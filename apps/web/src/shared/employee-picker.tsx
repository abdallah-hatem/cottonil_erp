'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Popover } from 'radix-ui';
import { normalizeDigits, type Meta, type PayrollEmployeeOption } from '@cottonil/shared';
import { api } from '@/lib/api';
import { Icon } from './icon';
import { useText } from './locale';

/*
 * Picks one employee for payroll. The server searches (`GET /hr/payroll/employees?q=&limit=20`)
 * as the person types, after a short pause; no employee list ships with the page. Each row shows
 * the code, the name and the department. The list says when nothing matches, and offers a retry
 * when the lookup fails.
 */

const LIMIT = 20;
const DEBOUNCE_MS = 250;
const MAX_QUERY = 100;

type Lookup =
  | { key: string; failed: false; options: PayrollEmployeeOption[]; total: number }
  | { key: string; failed: true };

function OptionText({ option }: { option: PayrollEmployeeOption }) {
  return (
    <>
      <bdi className="epCode">{option.code}</bdi>
      <span className="epName">
        <bdi className="words">{option.fullName}</bdi>
      </span>
      <span className="epDept">
        <bdi className="words">{option.department}</bdi>
      </span>
    </>
  );
}

export function EmployeePicker({
  value,
  onChange,
  placeholder,
  searchPlaceholder,
  id,
  ariaLabel,
  required = false,
  disabled = false,
}: {
  value: PayrollEmployeeOption | null;
  onChange: (next: PayrollEmployeeOption) => void;
  /** Trigger text with nobody chosen, e.g. "Choose an employee". */
  placeholder: string;
  /** The search box's example, e.g. "Name or code, like EMP-1001". */
  searchPlaceholder: string;
  id?: string;
  ariaLabel?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const { ar, t } = useText();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [shown, setShown] = useState<PayrollEmployeeOption[]>([]);
  const [active, setActive] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const q = normalizeDigits(query.trim()).slice(0, MAX_QUERY);
  const key = `${q}\u0000${attempt}`;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        const params = new URLSearchParams({ q, limit: String(LIMIT) });
        api<PayrollEmployeeOption[]>(`hr/payroll/employees?${params}`, undefined, controller.signal)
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
  }, [open, q, key]);

  const current = lookup?.key === key ? lookup : null;
  const loading = open && current === null;
  const failed = current?.failed === true;
  const options = current && !current.failed ? current.options : loading ? shown : [];
  const activeOption = options[Math.min(active, options.length - 1)];
  const optionId = (option: PayrollEmployeeOption) => `${listId}-${option.id}`;

  function change(next: boolean) {
    if (next) {
      setQuery('');
      setActive(0);
    }
    setOpen(next);
  }

  function pick(option: PayrollEmployeeOption) {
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
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger asChild>
        <button
          id={id}
          type="button"
          className={value ? 'choice epTrigger' : 'choice epTrigger epEmpty'}
          disabled={disabled}
          aria-label={
            ariaLabel
              ? `${ariaLabel}: ${value ? `${value.code} ${value.fullName}` : placeholder}`
              : undefined
          }
          aria-haspopup="listbox"
          aria-expanded={open}
          data-required={required || undefined}
          data-value={value?.id}
        >
          <span className="grow epValue">
            {value ? <OptionText option={value} /> : placeholder}
          </span>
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
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
            />
          </div>
          {failed ? (
            <div role="alert" className="epState">
              <p>{t('Could not load employees.', 'تعذر تحميل الموظفين.')}</p>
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
                    <span className="epText">
                      <OptionText option={option} />
                    </span>
                    {isSelected ? <Icon name="check" /> : null}
                  </li>
                );
              })}
              {loading && !options.length
                ? [0, 1, 2].map((n) => (
                    <li key={n} role="presentation" className="epSkeleton" aria-hidden="true" />
                  ))
                : null}
              {current && !current.failed && !options.length ? (
                <li role="presentation" className="epState">
                  {q ? (
                    t('No employees found', 'لم يتم العثور على موظفين')
                  ) : (
                    <>
                      <p className="epStateTitle">{t('No employees yet', 'لا يوجد موظفون بعد')}</p>
                      <p>
                        {t(
                          'HR adds employees from New hire.',
                          'تضيف الموارد البشرية الموظفين من صفحة تعيين موظف جديد.',
                        )}
                      </p>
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
