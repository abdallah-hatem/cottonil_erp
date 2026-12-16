'use client';
import type { ChangeEvent } from 'react';
import {
  DayPicker,
  type CustomComponents,
  type DropdownProps,
  type Matcher,
} from 'react-day-picker';
import { arEG, enGB } from 'react-day-picker/locale';
import { CaretDown, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { Choice } from './select';

function CaptionDropdown({ options, value, onChange, 'aria-label': ariaLabel }: DropdownProps) {
  const list = (options ?? []).map((opt) => [String(opt.value), opt.label] as const);
  if (!list.length) return <span />;
  return (
    <Choice
      compact
      label={ariaLabel ?? ''}
      value={value === undefined ? list[0][0] : String(value)}
      options={list}
      onChange={(next) => onChange?.({ target: { value: next } } as ChangeEvent<HTMLSelectElement>)}
    />
  );
}

const CALENDAR_CLASS_NAMES = {
  months: 'calMonths',
  month: 'calMonth',
  nav: 'calNav',
  button_previous: 'calNavBtn',
  button_next: 'calNavBtn',
  month_caption: 'calCaption',
  dropdowns: 'calDropdowns',
  months_dropdown: 'calMonthDrop',
  years_dropdown: 'calYearDrop',
  weekdays: 'calWeekdays',
  weekday: 'calWeekday',
  week: 'calWeek',
  day: 'calDayCell',
  day_button: 'calDayBtn',
  selected: 'calSelected',
  today: 'calToday',
  outside: 'calOutside',
  disabled: 'calDisabled',
  hidden: 'calHidden',
};

function calendarComponents(dir: 'rtl' | 'ltr'): Partial<CustomComponents> {
  return {
    Dropdown: CaptionDropdown,
    Chevron: ({ orientation }) => {
      if (orientation === 'down' || orientation === 'up') {
        return <CaretDown />;
      }
      const pointsLeft = (orientation === 'left') === (dir === 'ltr');
      return pointsLeft ? <CaretLeft /> : <CaretRight />;
    },
  };
}

export function Calendar({
  locale,
  selected,
  onSelect,
  defaultMonth,
  disabled,
  previousLabel,
  nextLabel,
  startMonth,
  endMonth,
  monthLabel,
  yearLabel,
}: {
  locale: 'en' | 'ar';
  selected: Date | undefined;
  onSelect: (date: Date | undefined) => void;
  defaultMonth?: Date;
  disabled?: Matcher | Matcher[];
  previousLabel: string;
  nextLabel: string;
  startMonth?: Date;
  endMonth?: Date;
  monthLabel?: string;
  yearLabel?: string;
}) {
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  return (
    <DayPicker
      mode="single"
      selected={selected}
      onSelect={onSelect}
      defaultMonth={defaultMonth}
      disabled={disabled}
      captionLayout="dropdown"
      startMonth={startMonth}
      endMonth={endMonth}
      reverseYears
      labels={{
        labelPrevious: () => previousLabel,
        labelNext: () => nextLabel,
        ...(monthLabel ? { labelMonthDropdown: () => monthLabel } : {}),
        ...(yearLabel ? { labelYearDropdown: () => yearLabel } : {}),
      }}
      locale={locale === 'ar' ? arEG : enGB}
      dir={dir}
      numerals="latn"
      weekStartsOn={0}
      showOutsideDays
      className="calRoot"
      classNames={CALENDAR_CLASS_NAMES}
      components={calendarComponents(dir)}
    />
  );
}
