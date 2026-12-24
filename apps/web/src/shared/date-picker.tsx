'use client';
import { useState } from 'react';
import { Popover } from 'radix-ui';
import { cairoDay, isoDay, normalizeDigits } from '@cottonil/shared';
import { Calendar } from './calendar';
import { Icon } from './icon';
import { useText } from './locale';

function parseIsoDate(value: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
    return undefined;
  }
  return dt;
}

function toIsoDate(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

const START_MONTH = new Date(1940, 0);
const END_MONTH = new Date(2035, 11);

/**
 * A `YYYY-MM-DD` date, typed or picked. Arabic-Indic and Persian digits become Western as they are
 * typed. `min` / `max` (inclusive) bound the calendar; a typed date outside them is kept, so the form
 * can say what is wrong with it.
 */
export function DatePicker({
  id,
  name,
  value,
  onChange,
  placeholder,
  ariaLabel,
  required = false,
  min,
  max,
  ariaInvalid,
  ariaDescribedBy,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  ariaLabel?: string;
  required?: boolean;
  min?: string;
  max?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
}) {
  const { ar, t } = useText();
  const [open, setOpen] = useState(false);
  const selected = parseIsoDate(value);
  const minDate = min ? parseIsoDate(min) : undefined;
  const maxDate = max ? parseIsoDate(max) : undefined;
  const outOfRange = [
    ...(minDate ? [{ before: minDate }] : []),
    ...(maxDate ? [{ after: maxDate }] : []),
  ];
  const today = isoDay(cairoDay());

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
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
          aria-invalid={ariaInvalid || undefined}
          aria-describedby={ariaDescribedBy}
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            const field = e.target;
            const next = normalizeDigits(field.value);
            if (next !== field.value) {
              // Same length: write it back here so the caret stays where the person is typing.
              const caret = field.selectionStart;
              field.value = next;
              field.setSelectionRange(caret, caret);
            }
            onChange(next);
          }}
        />
        <Popover.Trigger asChild>
          <button type="button" className="dpBtn" aria-label={t('Choose date', 'اختر تاريخاً')}>
            <Icon name="calendar" />
          </button>
        </Popover.Trigger>
      </div>
      <Popover.Portal>
        <Popover.Content
          className="box dpPop scrollbar-clean"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          dir={ar ? 'rtl' : 'ltr'}
        >
          <Calendar
            locale={ar ? 'ar' : 'en'}
            selected={selected}
            defaultMonth={selected}
            startMonth={minDate ?? START_MONTH}
            endMonth={maxDate ?? END_MONTH}
            disabled={outOfRange}
            previousLabel={t('Previous month', 'الشهر السابق')}
            nextLabel={t('Next month', 'الشهر التالي')}
            monthLabel={t('Month', 'الشهر')}
            yearLabel={t('Year', 'السنة')}
            onSelect={(dt) => {
              if (!dt) return;
              onChange(toIsoDate(dt));
              setOpen(false);
            }}
          />
          <div className="dpFoot">
            <button
              type="button"
              className="nhSmallBtn"
              disabled={(!!min && today < min) || (!!max && today > max)}
              onClick={() => {
                onChange(today);
                setOpen(false);
              }}
            >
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
