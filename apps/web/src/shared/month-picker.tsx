'use client';
import { useRef, useState, type KeyboardEvent } from 'react';
import { Popover } from 'radix-ui';
import { Icon } from './icon';
import { useText } from './locale';

/*
 * One full calendar month as `YYYY-MM`. The trigger opens a 12-month grid with a year step; the
 * buttons beside it step one month at a time across year ends (2026-12 → 2027-01) and are disabled
 * at the range ends (1940-01, 2100-12); with no month chosen a step starts from this month. Month
 * names follow the language, digits are always Western.
 */

const EN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

const MIN_YEAR = 1940;
const MAX_YEAR = 2100;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** `YYYY-MM` → its index in months since year 0 (`year * 12 + month0`), or `null`. */
function toIndex(value: string): number | null {
  const match = MONTH_RE.exec(value);
  if (!match) return null;
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

function fromIndex(index: number): string {
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function inRange(index: number): boolean {
  const year = Math.floor(index / 12);
  return year >= MIN_YEAR && year <= MAX_YEAR;
}

/** `2026-12` stepped by `1` → `2027-01`; `2027-01` by `-1` → `2026-12`. `null` for a bad month. */
export function stepMonth(value: string, delta: number): string | null {
  const index = toIndex(value);
  if (index === null || !inRange(index + delta)) return null;
  return fromIndex(index + delta);
}

function thisMonthIndex(): number {
  const now = new Date();
  return now.getFullYear() * 12 + now.getMonth();
}

export function MonthPicker({
  value,
  onChange,
  placeholder,
  id,
  ariaLabel,
  ariaDescribedBy,
  required = false,
  disabled = false,
}: {
  value: string;
  onChange: (next: string) => void;
  /** What to pick, e.g. "Choose a month". */
  placeholder: string;
  id?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const { ar, t } = useText();
  const names = ar ? AR_MONTHS : EN_MONTHS;
  const selected = toIndex(value);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<number>(() => selected ?? thisMonthIndex());
  const gridRef = useRef<HTMLDivElement>(null);
  const year = Math.floor(focus / 12);

  const label = (index: number) =>
    `${names[index - Math.floor(index / 12) * 12]} ${Math.floor(index / 12)}`;

  function focusCell(index: number) {
    if (!inRange(index)) return;
    setFocus(index);
    requestAnimationFrame(() => {
      gridRef.current
        ?.querySelector<HTMLButtonElement>(`[data-month="${fromIndex(index)}"]`)
        ?.focus();
    });
  }

  function change(next: boolean) {
    if (next) setFocus(selected ?? thisMonthIndex());
    setOpen(next);
  }

  function pick(index: number) {
    onChange(fromIndex(index));
    setOpen(false);
  }

  // With no month chosen a step starts from this month; at 1940-01 / 2100-12 it is disabled.
  const atStart = selected !== null && !inRange(selected - 1);
  const atEnd = selected !== null && !inRange(selected + 1);

  function step(delta: number) {
    if (selected === null) {
      onChange(fromIndex(thisMonthIndex()));
      return;
    }
    const next = stepMonth(value, delta);
    if (next !== null) onChange(next);
  }

  function onGridKey(e: KeyboardEvent<HTMLDivElement>) {
    const back = ar ? 1 : -1;
    const moves: Record<string, number> = {
      ArrowLeft: back,
      ArrowRight: -back,
      ArrowUp: -3,
      ArrowDown: 3,
      PageUp: -12,
      PageDown: 12,
    };
    if (e.key in moves) {
      e.preventDefault();
      focusCell(focus + moves[e.key]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusCell(year * 12);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusCell(year * 12 + 11);
    }
  }

  const triggerText = selected === null ? placeholder : label(selected);

  return (
    <div className="mpWrap">
      <button
        type="button"
        className="mpStep"
        disabled={disabled || atStart}
        aria-label={t('Previous month', 'الشهر السابق')}
        onClick={() => step(-1)}
      >
        <Icon name={ar ? 'caretRight' : 'caretLeft'} />
      </button>
      <Popover.Root open={open} onOpenChange={change}>
        <Popover.Trigger asChild>
          <button
            id={id}
            type="button"
            className={selected === null ? 'choice mpTrigger mpEmpty' : 'choice mpTrigger'}
            disabled={disabled}
            aria-label={ariaLabel ? `${ariaLabel}: ${triggerText}` : undefined}
            aria-describedby={ariaDescribedBy}
            data-required={required || undefined}
            aria-haspopup="dialog"
            data-value={value || undefined}
          >
            <Icon name="calendar" />
            <span className="grow">{triggerText}</span>
            <Icon name="caretDown" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className="box mpPop"
            align="start"
            sideOffset={6}
            collisionPadding={12}
            dir={ar ? 'rtl' : 'ltr'}
            aria-label={ariaLabel ?? placeholder}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              focusCell(focus);
            }}
          >
            <div className="mpHead">
              <button
                type="button"
                className="calNavBtn"
                disabled={!inRange(focus - 12)}
                aria-label={t('Previous year', 'السنة السابقة')}
                onClick={() => setFocus(focus - 12)}
              >
                <Icon name={ar ? 'caretRight' : 'caretLeft'} />
              </button>
              <strong className="mpYear" aria-live="polite">
                {year}
              </strong>
              <button
                type="button"
                className="calNavBtn"
                disabled={!inRange(focus + 12)}
                aria-label={t('Next year', 'السنة التالية')}
                onClick={() => setFocus(focus + 12)}
              >
                <Icon name={ar ? 'caretLeft' : 'caretRight'} />
              </button>
            </div>
            <div
              ref={gridRef}
              className="mpGrid"
              role="group"
              aria-label={String(year)}
              onKeyDown={onGridKey}
            >
              {names.map((name, month) => {
                const index = year * 12 + month;
                const isSelected = index === selected;
                return (
                  <button
                    key={name}
                    type="button"
                    data-month={fromIndex(index)}
                    className={isSelected ? 'mpCell mpSelected' : 'mpCell'}
                    tabIndex={index === focus ? 0 : -1}
                    aria-pressed={isSelected}
                    aria-label={label(index)}
                    onFocus={() => setFocus(index)}
                    onClick={() => pick(index)}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <button
        type="button"
        className="mpStep"
        disabled={disabled || atEnd}
        aria-label={t('Next month', 'الشهر التالي')}
        onClick={() => step(1)}
      >
        <Icon name={ar ? 'caretLeft' : 'caretRight'} />
      </button>
    </div>
  );
}
