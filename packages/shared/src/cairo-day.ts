/*
 * Calendar days on the Cairo calendar (§1, §2), as midnight UTC of the day. The API and the
 * new-hire screen share one age rule, so they never disagree about a birthday.
 */

/** Today's date in Cairo. */
export function cairoDay(now = new Date()): Date {
  return new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' }).format(now));
}

/** `YYYY-MM-DD` of a calendar day. */
export function isoDay(day: Date): string {
  return day.toISOString().slice(0, 10);
}

/**
 * The same day `years` earlier (later when negative). 29 February becomes the 28th in an ordinary
 * year.
 */
export function yearsBefore(day: Date, years: number): Date {
  const year = day.getUTCFullYear() - years;
  const month = day.getUTCMonth();
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(last, day.getUTCDate())));
}

/** Full years from `birth` to `day`; a 29 February birthday counts from 1 March in ordinary years. */
export function ageOn(birth: Date, day: Date): number {
  const years = day.getUTCFullYear() - birth.getUTCFullYear();
  return years - Number(birth > yearsBefore(day, years));
}
