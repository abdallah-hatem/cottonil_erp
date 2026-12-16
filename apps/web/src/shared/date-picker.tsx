'use client';
import { useState } from 'react';
import { Popover } from 'radix-ui';
import { CalendarBlank } from '@phosphor-icons/react';
import { Calendar } from './calendar';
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
  const selected = parseIsoDate(value);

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
          <Calendar
            locale={ar ? 'ar' : 'en'}
            selected={selected}
            defaultMonth={selected}
            startMonth={START_MONTH}
            endMonth={END_MONTH}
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
              onClick={() => {
                onChange(toIsoDate(new Date()));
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
