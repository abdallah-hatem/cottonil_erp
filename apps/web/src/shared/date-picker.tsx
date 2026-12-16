'use client';
import { useMemo, useState } from 'react';
import { Popover } from 'radix-ui';
import { CalendarBlank, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { Choice } from './select';
import { useText } from './locale';

function parseIso(value: string): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return { year: y, month: m - 1, day: d };
}

function formatIso(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const YEARS = Array.from({ length: 96 }, (_, i) => String(2035 - i)).map((y) => [y, y] as const);

const WEEKDAYS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const WEEKDAYS_AR = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'] as const;

const MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTHS_AR = [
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

export function DatePicker({
  id,
  name,
  value,
  onChange,
  placeholder,
  ariaLabel,
  required = false,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  ariaLabel?: string;
  required?: boolean;
}) {
  const { ar, t } = useText();
  const [open, setOpen] = useState(false);
  const parsed = parseIso(value);
  const now = new Date();
  const [viewYear, setViewYear] = useState(parsed?.year ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? now.getMonth());

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen && parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
    setOpen(nextOpen);
  }

  const monthOptions = useMemo(
    () => (ar ? MONTHS_AR : MONTHS_EN).map((label, idx) => [String(idx), label] as const),
    [ar],
  );

  const cells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const out: (number | null)[] = Array.from({ length: firstWeekday }, () => null);
    for (let d = 1; d <= daysInMonth; d++) out.push(d);
    return out;
  }, [viewYear, viewMonth]);

  function stepMonth(delta: number) {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    const nextYear = dt.getUTCFullYear();
    if (nextYear < 1940 || nextYear > 2035) return;
    setViewYear(nextYear);
    setViewMonth(dt.getUTCMonth());
  }

  function pick(day: number) {
    onChange(formatIso(viewYear, viewMonth, day));
    setOpen(false);
  }

  function pickToday() {
    const today = new Date();
    onChange(formatIso(today.getFullYear(), today.getMonth(), today.getDate()));
    setOpen(false);
  }

  const weekdays = ar ? WEEKDAYS_AR : WEEKDAYS_EN;
  const todayIso = formatIso(now.getFullYear(), now.getMonth(), now.getDate());

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <div className="dpWrap">
        <input
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          aria-label={ariaLabel}
          required={required}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <Popover.Trigger asChild>
          <button type="button" className="dpBtn" aria-label={t('Choose date', 'اختر تاريخاً')}>
            <CalendarBlank />
          </button>
        </Popover.Trigger>
      </div>
      <Popover.Portal>
        <Popover.Content className="box dpPop" align="end" sideOffset={6} dir={ar ? 'rtl' : 'ltr'}>
          <div className="dpHead">
            <button
              type="button"
              className="dpNav"
              aria-label={t('Previous month', 'الشهر السابق')}
              onClick={() => stepMonth(-1)}
            >
              {ar ? <CaretRight /> : <CaretLeft />}
            </button>
            <div className="dpSelects">
              <Choice
                compact
                label={t('Month', 'الشهر')}
                value={String(viewMonth)}
                options={monthOptions}
                onChange={(m) => setViewMonth(Number(m))}
              />
              <Choice
                compact
                label={t('Year', 'السنة')}
                value={String(viewYear)}
                options={YEARS}
                onChange={(y) => setViewYear(Number(y))}
              />
            </div>
            <button
              type="button"
              className="dpNav"
              aria-label={t('Next month', 'الشهر التالي')}
              onClick={() => stepMonth(1)}
            >
              {ar ? <CaretLeft /> : <CaretRight />}
            </button>
          </div>
          <div className="dpGrid" role="grid">
            {weekdays.map((w) => (
              <span key={w} className="dpWeekday">
                {w}
              </span>
            ))}
            {cells.map((day, idx) =>
              day === null ? (
                <span key={'e' + idx} />
              ) : (
                <button
                  key={day}
                  type="button"
                  className={
                    'dpDay' +
                    (parsed &&
                    parsed.year === viewYear &&
                    parsed.month === viewMonth &&
                    parsed.day === day
                      ? ' selected'
                      : '') +
                    (formatIso(viewYear, viewMonth, day) === todayIso ? ' today' : '')
                  }
                  onClick={() => pick(day)}
                >
                  {day}
                </button>
              ),
            )}
          </div>
          <div className="dpFoot">
            <button type="button" className="nhSmallBtn" onClick={pickToday}>
              {t('Today', 'اليوم')}
            </button>
            <button
              type="button"
              className="nhSmallBtn"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              {t('Clear', 'مسح')}
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
