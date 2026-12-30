/** `2026-11` → "November 2026" / "نوفمبر 2026", Western digits. */
export function monthName(month: string, ar: boolean): string {
  const [year, index] = month.split('-').map(Number);
  if (!year || !index) return month;
  return new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, index - 1, 1)));
}

/** `2026-11-03` → "3 Nov 2026" / "3 نوفمبر 2026". */
export function shortDate(date: string, ar: boolean): string {
  return new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'));
}

/** Days as "1.25 days" / "1.25 يوم". */
export function daysText(days: number, ar: boolean): string {
  return ar ? `${days} يوم` : `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Minutes as "2 h 05 min" / "2 س 05 د". */
export function minutesText(minutes: number, ar: boolean): string {
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, '0');
  return ar ? `${h} س ${m} د` : `${h} h ${m} min`;
}

/** This month in Cairo, `YYYY-MM`. */
export function thisMonth(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
}

/** Today in Cairo, `YYYY-MM-DD`. */
export function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
}

/** A weekday (0 Sunday … 6 Saturday) in the screen's language. */
export function weekdayName(day: number, ar: boolean): string {
  // 2026-11-01 was a Sunday.
  return new Intl.DateTimeFormat(ar ? 'ar-EG' : 'en-GB', {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2026, 10, 1 + day)));
}
