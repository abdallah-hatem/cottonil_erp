/*
 * The monthly payroll's rules (§5–§7), pure and shared: the API calculates every line with them and
 * the screens preview rule changes with the same code. Adapted from the school ERP's
 * `packages/shared/src/rules` (days, lateness, penalties, payroll tax) for a factory paid on a GROSS
 * salary: the employee's insurance share, income tax and the martyrs' fund come off the gross.
 *
 * Money is integer piastres; products are taken on BigInt and rounded once, half up, so nothing
 * drifts. Day counts move in quarter steps (0.25). Percentages carry at most two decimals and are
 * held as basis points (18.75% → 1875).
 */

type Piastres = number;
type Days = number;

// ── Rounding ────────────────────────────────────────────────────────────────

const BP = 10_000n;

/** `n ÷ d` rounded half up, for n ≥ 0 and d > 0. */
function roundDiv(n: bigint, d: bigint): bigint {
  return (2n * n + d) / (2n * d);
}

function assertPiastres(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError(`${name} must be whole piastres ≥ 0, got ${value}`);
}

/** A percent as basis points, or null when it isn't 0 ≤ p ≤ max with at most 2 decimals. */
export function percentToBasisPoints(percent: number, max = 100): number | null {
  if (!Number.isFinite(percent) || percent < 0 || percent > max) return null;
  const bp = Math.round(percent * 100);
  return Math.abs(bp - percent * 100) < 1e-6 ? bp : null;
}

function bp(percent: number, max = 100): bigint {
  const value = percentToBasisPoints(percent, max);
  if (value === null)
    throw new RangeError(`rate must be 0–${max} with ≤ 2 decimals, got ${percent}`);
  return BigInt(value);
}

/** `amount × percent` rounded half up. */
export function percentOf(amount: Piastres, percent: number, max = 100): Piastres {
  assertPiastres('amount', amount);
  return Number(roundDiv(BigInt(amount) * bp(percent, max), BP));
}

// ── Days ────────────────────────────────────────────────────────────────────

export const QUARTERS_PER_DAY = 4;
/** The most days one record may carry (a month). */
export const DAYS_MAX = 31;

/** True when `value` is a finite multiple of 0.25 between 0 and `max`. */
export function isQuarterDays(value: unknown, max: number = DAYS_MAX): value is Days {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value * QUARTERS_PER_DAY) &&
    value >= 0 &&
    value <= max
  );
}

export function daysToQuarters(days: Days): number {
  if (!isQuarterDays(days, Number.MAX_SAFE_INTEGER))
    throw new RangeError(`days must be a multiple of 0.25 ≥ 0, got ${days}`);
  return Math.round(days * QUARTERS_PER_DAY);
}

export function quartersToDays(quarters: number): Days {
  return quarters / QUARTERS_PER_DAY;
}

/** Sum of day counts in whole quarters, so 0.25 + 0.5 never drifts. */
export function sumDays(days: readonly Days[]): Days {
  return quartersToDays(days.reduce((q, d) => q + daysToQuarters(d), 0));
}

// ── Settings ────────────────────────────────────────────────────────────────

export type RepetitionWindow = 'CALENDAR_YEAR' | 'ROLLING_12_MONTHS';
export const repetitionWindows: readonly RepetitionWindow[] = [
  'CALENDAR_YEAR',
  'ROLLING_12_MONTHS',
];

/**
 * One lateness band: a late day whose minutes are more than `from` and at most `to` (no `to`: and
 * above) costs `days` of pay. `0–15 → nothing, 15–30 → ¼ day, 30–60 → ½ day…`
 */
export interface LatenessBand {
  from: number;
  to: number | null;
  days: Days;
}

/**
 * One overtime band: a day whose overtime hours are more than `from` and at most `to` (no `to`:
 * and above) earns `days` of basic pay. `1–2 h → ¼ day, 2–4 h → ½ day…`
 */
export interface OvertimeBand {
  from: number;
  to: number | null;
  days: Days;
}

/**
 * Overtime (confirmed by the owner, 2026-12-30): measured from the shift end, day by day; a day
 * under `minMinutes` is not counted; a counted day earns the days of the hour band its overtime
 * falls in, and the days add up. Paid in days of basic salary. Work on a rest day is not overtime.
 */
export interface OvertimeRules {
  /** Whether this level is paid overtime at all. */
  eligible: boolean;
  /** A day's overtime under this many minutes is not counted. */
  minMinutes: number;
  bands: OvertimeBand[];
}

/** One day of overtime as recorded: the minutes from the shift end to the last punch. */
export interface OvertimeEntry {
  day: number;
  minutes: number;
}

/** One late day of the month: the day and how many minutes late (or early out). */
export interface LateEntry {
  day: number;
  minutes: number;
}

/** Payroll's attendance rules (Payroll → Payroll rules). */
export interface PayRules {
  /** Monthly salary ÷ this = one day's pay (26 by default). */
  dayDivisor: number;
  /** Days of pay taken for each day of unexcused absence (1 = the day itself). */
  absenceDayRate: Days;
  /** How overtime counts and what it pays (`OvertimeRules`). */
  overtime: OvertimeRules;
  /**
   * Lateness, day by day: a day at most `graceMinutes` late is not counted; a later one costs the
   * days of the band its minutes fall in.
   */
  lateness: { graceMinutes: number; bands: LatenessBand[] };
  /** Early leave, day by day, by its own minute bands and with no grace. */
  earlyLeave: { bands: LatenessBand[] };
  /**
   * The shift the fingerprint punches are read against: start and end (`HH:MM`, Cairo time) and
   * the working weekdays (0 Sunday … 6 Saturday).
   */
  shift: { start: string; end: string; weekdays: number[] };
  /**
   * Fingerprint punches at most this many minutes apart are one punch (a double tap); 0 merges only
   * punches in the same minute.
   */
  doubleTapMinutes: number;
  /** How far back an earlier penalty for the same violation counts as a repeat. */
  repetitionWindow: RepetitionWindow;
}

/** One slice of the ANNUAL income-tax scale; only the last is open-ended (`width: null`). */
export interface TaxBracket {
  width: Piastres | null;
  percent: number;
}

/** Accounting's tax and insurance rules (Accounting → Tax & insurance). */
export interface TaxRules {
  /** The MONTHLY scale, applied to the month's taxable pay after the exemption; empty: no tax. */
  brackets: TaxBracket[];
  /** Monthly exemption, taken off before the scale. */
  personalExemption: Piastres;
  /** Martyrs' fund, a percent of the gross (Law 4/2021: 0.05%). */
  martyrPercent: number;
  insurance: {
    /** The employee's share of the insured wage (Law 148/2019: 11%). */
    employeePercent: number;
    /** The company's share of the insured wage (Law 148/2019: 18.75%). */
    employerPercent: number;
    /** The insured wage is held between these, monthly. */
    minWage: Piastres;
    maxWage: Piastres;
  };
}

export const DEFAULT_PAY_RULES: PayRules = {
  // The month's working days (confirmed by the owner, 2026-12-29; it was 30 before).
  dayDivisor: 26,
  absenceDayRate: 1,
  // No overtime bands until HR enters the company's: nothing is paid until then.
  overtime: { eligible: true, minMinutes: 0, bands: [] },
  // No lateness or early-leave bands until HR enters the company's: nothing is deducted until then.
  lateness: { graceMinutes: 0, bands: [] },
  earlyLeave: { bands: [] },
  // Confirmed by the owner (2026-12-30): 08:00–17:00, Saturday to Thursday, Friday off.
  shift: { start: '08:00', end: '17:00', weekdays: [6, 0, 1, 2, 3, 4] },
  // A starting value HR may change; making it a setting was the owner's choice (2026-12-29).
  doubleTapMinutes: 5,
  repetitionWindow: 'CALENDAR_YEAR',
};

/**
 * Tax is a MONTHLY scale (confirmed by the owner, 2026-12-30) that the accountant enters on
 * Accounting → Tax & insurance; until then no tax is taken. Social insurance (11% employee, 18.75%
 * company, insured wage 2,700–16,700 EGP a month) and the martyrs' fund (0.05%) are defaults the
 * accountant checks and may change.
 */
export const DEFAULT_TAX_RULES: TaxRules = {
  brackets: [],
  personalExemption: 0,
  martyrPercent: 0.05,
  insurance: {
    employeePercent: 11,
    employerPercent: 18.75,
    minWage: 270_000,
    maxWage: 1_670_000,
  },
};

export const TAX_BRACKETS_MAX = 10;
export const LATENESS_BANDS_MAX = 10;
/** The widest double-tap window: an hour. */
export const DOUBLE_TAP_MAX = 60;
/** Minutes in a day: the most one late day may carry. */
export const DAY_MINUTES = 1440;

/** What is wrong with lateness bands, one path per problem (empty when valid). */
export function latenessBandsIssues(
  bands: readonly LatenessBand[],
  path = 'lateness.bands',
): string[] {
  if (!Array.isArray(bands) || bands.length > LATENESS_BANDS_MAX) return [path];
  const minute = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= DAY_MINUTES;
  const issues: string[] = [];
  bands.forEach((b, i) => {
    const last = i === bands.length - 1;
    const prev = bands[i - 1];
    const ok =
      minute(b.from) &&
      (b.to === null ? last : minute(b.to) && b.to > b.from) &&
      isQuarterDays(b.days, 5) &&
      b.days > 0 &&
      (!prev || (prev.to !== null && b.from >= prev.to));
    if (!ok) issues.push(`${path}.${i}`);
  });
  return issues;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** `HH:MM` → minutes after midnight. */
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Only the fields a rule set has, in order, so nothing stray is stored. */
export function cleanPayRules(rules: PayRules): PayRules {
  return {
    dayDivisor: rules.dayDivisor,
    absenceDayRate: rules.absenceDayRate,
    overtime: {
      eligible: rules.overtime.eligible,
      minMinutes: rules.overtime.minMinutes,
      bands: rules.overtime.bands.map(({ from, to, days }) => ({ from, to, days })),
    },
    lateness: {
      graceMinutes: rules.lateness.graceMinutes,
      bands: rules.lateness.bands.map(({ from, to, days }) => ({ from, to, days })),
    },
    earlyLeave: {
      bands: rules.earlyLeave.bands.map(({ from, to, days }) => ({ from, to, days })),
    },
    shift: {
      start: rules.shift.start,
      end: rules.shift.end,
      weekdays: [...new Set(rules.shift.weekdays)].sort(),
    },
    doubleTapMinutes: rules.doubleTapMinutes,
    repetitionWindow: rules.repetitionWindow,
  };
}

/** What is wrong with overtime rules, one path per problem (empty when valid). */
export function overtimeRulesIssues(o: OvertimeRules): string[] {
  if (!o || typeof o !== 'object') return ['overtime'];
  const issues: string[] = [];
  if (typeof o.eligible !== 'boolean') issues.push('overtime.eligible');
  if (
    typeof o.minMinutes !== 'number' ||
    !Number.isInteger(o.minMinutes) ||
    o.minMinutes < 0 ||
    o.minMinutes > DAY_MINUTES
  )
    issues.push('overtime.minMinutes');
  const bands = o.bands;
  if (!Array.isArray(bands) || bands.length > OVERTIME_BANDS_MAX)
    return [...issues, 'overtime.bands'];
  // Hours with at most two decimals, within a day.
  const hours = (v: unknown) => typeof v === 'number' && percentToBasisPoints(v, 24) !== null;
  bands.forEach((b, i) => {
    const last = i === bands.length - 1;
    const prev = bands[i - 1];
    const ok =
      hours(b.from) &&
      (b.to === null ? last : hours(b.to) && b.to > b.from) &&
      isQuarterDays(b.days, 5) &&
      b.days > 0 &&
      (!prev || (prev.to !== null && b.from >= prev.to));
    if (!ok) issues.push(`overtime.bands.${i}`);
  });
  return issues;
}

export const OVERTIME_BANDS_MAX = 10;

/** Stored rules in the current shape: anything missing, or monthly lateness steps, take the defaults. */
export function normalizePayRules(raw: unknown): PayRules {
  const rules = { ...DEFAULT_PAY_RULES, ...((raw as Partial<PayRules>) ?? {}) };
  if (!rules.shift || typeof rules.shift.start !== 'string') rules.shift = DEFAULT_PAY_RULES.shift;
  if (!rules.earlyLeave || !Array.isArray(rules.earlyLeave.bands))
    rules.earlyLeave = DEFAULT_PAY_RULES.earlyLeave;
  // Rules saved before overtime bands keep only whether the level is paid overtime and its
  // minimum; their rates, blocks and caps no longer exist, and the bands start empty.
  const old = raw as { overtimePercent?: number; overtime?: Partial<OvertimeRules> } | null;
  if (!Array.isArray(old?.overtime?.bands)) {
    rules.overtime = {
      eligible:
        typeof old?.overtime?.eligible === 'boolean'
          ? old.overtime.eligible
          : (old?.overtimePercent ?? 1) > 0,
      minMinutes: typeof old?.overtime?.minMinutes === 'number' ? old.overtime.minMinutes : 0,
      bands: [],
    };
  } else {
    rules.overtime = {
      eligible: old!.overtime!.eligible ?? true,
      minMinutes: old!.overtime!.minMinutes ?? 0,
      bands: old!.overtime!.bands!,
    };
  }
  const extra = rules as Partial<PayRules> & { overtimePercent?: number; hoursPerDay?: number };
  delete extra.overtimePercent;
  delete extra.hoursPerDay;
  const lateness = rules.lateness as Partial<PayRules['lateness']> | undefined;
  return Array.isArray(lateness?.bands) && typeof lateness?.graceMinutes === 'number'
    ? { ...rules, lateness: { graceMinutes: lateness.graceMinutes, bands: lateness.bands } }
    : { ...rules, lateness: DEFAULT_PAY_RULES.lateness };
}
/** The largest money figure a rule may hold: EGP 100,000,000.00. */
export const RULE_MONEY_MAX: Piastres = 10_000_000_000;

/** What is wrong with pay rules, one field path per problem (empty when valid). */
export function payRulesIssues(rules: PayRules): string[] {
  const issues: string[] = [];
  const int = (v: unknown, lo: number, hi: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
  if (!int(rules.dayDivisor, 1, 31)) issues.push('dayDivisor');
  if (!isQuarterDays(rules.absenceDayRate, 5) || rules.absenceDayRate <= 0)
    issues.push('absenceDayRate');
  issues.push(...overtimeRulesIssues(rules.overtime));
  if (!int(rules.lateness?.graceMinutes, 0, 240)) issues.push('lateness.graceMinutes');
  issues.push(...latenessBandsIssues(rules.lateness?.bands));
  issues.push(...latenessBandsIssues(rules.earlyLeave?.bands, 'earlyLeave.bands'));
  const shift = rules.shift;
  if (
    !shift ||
    !HHMM.test(shift.start) ||
    !HHMM.test(shift.end) ||
    minutesOf(shift.end) <= minutesOf(shift.start)
  )
    issues.push('shift.times');
  if (
    !Array.isArray(shift?.weekdays) ||
    shift.weekdays.length === 0 ||
    !shift.weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  )
    issues.push('shift.weekdays');
  if (!int(rules.doubleTapMinutes, 0, DOUBLE_TAP_MAX)) issues.push('doubleTapMinutes');
  if (!repetitionWindows.includes(rules.repetitionWindow)) issues.push('repetitionWindow');
  return issues;
}

/** What is wrong with tax rules, one field path per problem (empty when valid). */
export function taxRulesIssues(rules: TaxRules): string[] {
  const issues: string[] = [];
  const money = (v: unknown) =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= RULE_MONEY_MAX;
  const { brackets } = rules;
  if (!Array.isArray(brackets) || brackets.length > TAX_BRACKETS_MAX) issues.push('brackets');
  else
    brackets.forEach((b, i) => {
      const last = i === brackets.length - 1;
      if (last !== (b.width === null) || (b.width !== null && (!money(b.width) || b.width === 0)))
        issues.push(`brackets.${i}.width`);
      if (percentToBasisPoints(b.percent) === null || b.percent >= 100)
        issues.push(`brackets.${i}.percent`);
    });
  if (!money(rules.personalExemption)) issues.push('personalExemption');
  if (percentToBasisPoints(rules.martyrPercent, 10) === null) issues.push('martyrPercent');
  const ins = rules.insurance;
  if (percentToBasisPoints(ins?.employeePercent, 50) === null)
    issues.push('insurance.employeePercent');
  if (percentToBasisPoints(ins?.employerPercent, 50) === null)
    issues.push('insurance.employerPercent');
  if (!money(ins?.minWage)) issues.push('insurance.minWage');
  if (!money(ins?.maxWage) || ins.maxWage < ins.minWage) issues.push('insurance.maxWage');
  return issues;
}

// ── Attendance ──────────────────────────────────────────────────────────────

/** One employee's month as HR records it (HR → Attendance). */
export interface AttendanceFigures {
  /** Scheduled working days in the month. */
  workDays: number;
  /**
   * Absence and leave are dated, whole days (confirmed by the owner, 2026-12-30): the days of the
   * month of unexcused absence, of leave with pay (annual, sick, casual: never deducted) and of
   * leave without pay (deducted). The counts below are the dates' counts.
   */
  absentDates: number[];
  paidLeaveDates: number[];
  unpaidLeaveDates: number[];
  absentDays: Days;
  paidLeaveDays: Days;
  unpaidLeaveDays: Days;
  /** Each day of late arrival and its minutes. */
  lateEntries: LateEntry[];
  /** Each day of early leave and its minutes. */
  earlyEntries: LateEntry[];
  /** Working days with no punch at all (from the fingerprints; empty when entered by hand). */
  noPunchDays: number[];
  /** Working days with a single punch that HR has not fixed yet. */
  missingPunchDays: number[];
  /** Each day of overtime: minutes from the shift end to the last punch. */
  overtimeEntries: OvertimeEntry[];
}

export const ATTENDANCE_MINUTES_MAX = 44_640; // 31 days

/** What is wrong with a month's attendance, field names (empty when valid). */
export function attendanceIssues(a: AttendanceFigures): string[] {
  const issues: string[] = [];
  const minutes = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= ATTENDANCE_MINUTES_MAX;
  if (
    typeof a.workDays !== 'number' ||
    !Number.isInteger(a.workDays) ||
    a.workDays < 0 ||
    a.workDays > 31
  )
    issues.push('workDays');
  const dated = ['absentDates', 'paidLeaveDates', 'unpaidLeaveDates'] as const;
  for (const key of dated) {
    const list = a[key];
    if (
      !Array.isArray(list) ||
      new Set(list).size !== list.length ||
      !list.every((d) => Number.isInteger(d) && d >= 1 && d <= 31)
    )
      issues.push(key);
  }
  // A day is one of absence, paid leave or unpaid leave, never two.
  const all = dated.flatMap((key) => (Array.isArray(a[key]) ? a[key] : []));
  if (new Set(all).size !== all.length) issues.push('OVERLAPPING_DATES');
  if (
    a.absentDays !== a.absentDates?.length ||
    a.paidLeaveDays !== a.paidLeaveDates?.length ||
    a.unpaidLeaveDays !== a.unpaidLeaveDates?.length
  )
    issues.push('counts');
  const days = (a.lateEntries ?? []).map((e) => e.day);
  if (
    !Array.isArray(a.lateEntries) ||
    a.lateEntries.length > 31 ||
    new Set(days).size !== days.length ||
    !a.lateEntries.every(
      (e) =>
        Number.isInteger(e.day) &&
        e.day >= 1 &&
        e.day <= 31 &&
        Number.isInteger(e.minutes) &&
        e.minutes >= 1 &&
        e.minutes <= DAY_MINUTES,
    )
  )
    issues.push('lateEntries');
  const earlyDays = (a.earlyEntries ?? []).map((e) => e.day);
  if (
    !Array.isArray(a.earlyEntries) ||
    new Set(earlyDays).size !== earlyDays.length ||
    !a.earlyEntries.every(
      (e) =>
        Number.isInteger(e.day) &&
        e.day >= 1 &&
        e.day <= 31 &&
        Number.isInteger(e.minutes) &&
        e.minutes >= 1 &&
        e.minutes <= DAY_MINUTES,
    )
  )
    issues.push('earlyEntries');
  for (const key of ['noPunchDays', 'missingPunchDays'] as const) {
    const list = a[key];
    if (
      !Array.isArray(list) ||
      new Set(list).size !== list.length ||
      !list.every((d) => Number.isInteger(d) && d >= 1 && d <= 31)
    )
      issues.push(key);
  }
  const otDays = (a.overtimeEntries ?? []).map((e) => e.day);
  if (
    !Array.isArray(a.overtimeEntries) ||
    a.overtimeEntries.length > 31 ||
    new Set(otDays).size !== otDays.length ||
    !a.overtimeEntries.every(
      (e) =>
        Number.isInteger(e.day) &&
        e.day >= 1 &&
        e.day <= 31 &&
        Number.isInteger(e.minutes) &&
        e.minutes >= 1 &&
        e.minutes <= DAY_MINUTES,
    )
  )
    issues.push('overtimeEntries');
  if (issues.length === 0 && presentDays(a) < 0) issues.push('DAYS_EXCEED_WORK_DAYS');
  return issues;
}

/** The figures with their absence and leave counts taken from the dates. */
export function withDatedCounts<
  T extends Omit<AttendanceFigures, 'absentDays' | 'paidLeaveDays' | 'unpaidLeaveDays'>,
>(a: T): T & Pick<AttendanceFigures, 'absentDays' | 'paidLeaveDays' | 'unpaidLeaveDays'> {
  const sorted = (list: number[]) => [...list].sort((x, y) => x - y);
  return {
    ...a,
    absentDates: sorted(a.absentDates),
    paidLeaveDates: sorted(a.paidLeaveDates),
    unpaidLeaveDates: sorted(a.unpaidLeaveDates),
    absentDays: a.absentDates.length,
    paidLeaveDays: a.paidLeaveDates.length,
    unpaidLeaveDays: a.unpaidLeaveDates.length,
  };
}

/** Days the employee was at work: scheduled days less absence and every kind of leave. */
export function presentDays(a: AttendanceFigures): Days {
  return quartersToDays(
    a.workDays * QUARTERS_PER_DAY -
      daysToQuarters(a.absentDays) -
      daysToQuarters(a.paidLeaveDays) -
      daysToQuarters(a.unpaidLeaveDays),
  );
}

/** The month's late minutes, all days together. */
export function totalLateMinutes(entries: readonly LateEntry[]): number {
  return entries.reduce((sum, e) => sum + e.minutes, 0);
}

/** The days one late day costs: nothing within the grace, else its band's days (none: nothing). */
export function lateDayCost(minutes: number, rule: PayRules['lateness']): Days {
  if (minutes <= rule.graceMinutes) return 0;
  const band = rule.bands.find((b) => minutes > b.from && (b.to === null || minutes <= b.to));
  return band?.days ?? 0;
}

/**
 * Days deducted for a month's lateness, day by day: each late day beyond the grace costs its
 * band's days, and the days add up. Defaults (15 minutes' grace): 10 min → 0, 20 → ¼, 61 → ¾,
 * 150 → 1 day. `counted` is how many days cost something.
 */
export function latenessDays(
  entries: readonly LateEntry[],
  rule: PayRules['lateness'],
): { days: Days; counted: number } {
  let quarters = 0;
  let counted = 0;
  for (const e of entries) {
    const cost = lateDayCost(e.minutes, rule);
    if (cost > 0) counted += 1;
    quarters += daysToQuarters(cost);
  }
  return { days: quartersToDays(quarters), counted };
}

/** What one employee's fingerprint punches say about a month. */
export interface PunchedMonth {
  /** Scheduled working days from the employee's first day to their last. */
  workDays: number;
  /** Working days up to the cut-off with no punch and no leave dated on them. */
  absentDates: number[];
  lateEntries: LateEntry[];
  earlyEntries: LateEntry[];
  noPunchDays: number[];
  missingPunchDays: number[];
  overtimeEntries: OvertimeEntry[];
}

/**
 * How many times someone punched: `times` (minutes after midnight) with each run of punches at most
 * `doubleTapMinutes` after the one before it counted once.
 */
export function distinctPunches(times: readonly number[], doubleTapMinutes: number): number {
  const sorted = [...times].sort((a, b) => a - b);
  return sorted.filter((time, i) => i === 0 || time - sorted[i - 1]! > doubleTapMinutes).length;
}

/**
 * One day's first punch in and last punch out, in minutes after midnight. A single punch (a double
 * tap counts as one, `distinctPunches`) is an arrival with no way out yet.
 */
export function firstInLastOut(
  times: readonly number[],
  doubleTapMinutes: number,
): { firstIn: number | null; lastOut: number | null } {
  if (!times.length) return { firstIn: null, lastOut: null };
  return {
    firstIn: Math.min(...times),
    lastOut: distinctPunches(times, doubleTapMinutes) > 1 ? Math.max(...times) : null,
  };
}

/** Minutes from the shift's start to the first punch, whatever the grace; 0 on time or early. */
export function lateArrival(firstIn: number, shift: PayRules['shift']): number {
  return Math.min(DAY_MINUTES, Math.max(0, firstIn - minutesOf(shift.start)));
}

/** Minutes from the last punch out to the shift's end; 0 at the end or after it. */
export function earlyDeparture(lastOut: number, shift: PayRules['shift']): number {
  return Math.min(DAY_MINUTES, Math.max(0, minutesOf(shift.end) - lastOut));
}

/**
 * A month from fingerprint punches, against the shift (confirmed by the owner, 2026-12-30). Each
 * working day (a shift weekday, from the employee's first day, up to `lastDay`), with a double tap
 * counted as one punch (`distinctPunches`):
 * - no punch → listed in `noPunchDays`; an absence unless HR dated leave on it (`leaveDates`);
 * - one punch → listed in `missingPunchDays` for HR, and late arrival counted from it if after
 *   the start;
 * - two or more → late arrival (start → first punch), early leave (last punch → end) and overtime
 *   (end → last punch).
 * Punches on rest days are not counted. `punches` maps a day to its times in minutes after
 * midnight.
 */
export function attendanceFromPunches(input: {
  year: number;
  month: number;
  shift: PayRules['shift'];
  /** The first day the employee is scheduled (1 unless they started this month). */
  firstDay: number;
  /** The last day the employee is scheduled, when they leave this month (none: the month's end). */
  endDay?: number;
  /** The last day absences count for (yesterday in the current month, else the month's last day). */
  lastDay: number;
  punches: ReadonlyMap<number, readonly number[]>;
  /** Punches at most this many minutes apart are one. */
  doubleTapMinutes: number;
  /** The days HR dated leave on (paid or unpaid). */
  leaveDates: readonly number[];
}): PunchedMonth {
  const days = Math.min(
    new Date(Date.UTC(input.year, input.month, 0)).getUTCDate(),
    input.endDay ?? 31,
  );
  const end = minutesOf(input.shift.end);
  let workDays = 0;
  const noPunchDays: number[] = [];
  const missingPunchDays: number[] = [];
  const lateEntries: LateEntry[] = [];
  const earlyEntries: LateEntry[] = [];
  const overtimeEntries: OvertimeEntry[] = [];
  for (let day = Math.max(1, input.firstDay); day <= days; day += 1) {
    const weekday = new Date(Date.UTC(input.year, input.month - 1, day)).getUTCDay();
    if (!input.shift.weekdays.includes(weekday)) continue;
    workDays += 1;
    if (day > input.lastDay) continue;
    const times = input.punches.get(day) ?? [];
    if (!times.length) {
      noPunchDays.push(day);
      continue;
    }
    const first = Math.min(...times);
    const last = Math.max(...times);
    const late = lateArrival(first, input.shift);
    if (late > 0) lateEntries.push({ day, minutes: late });
    if (distinctPunches(times, input.doubleTapMinutes) === 1) {
      missingPunchDays.push(day);
      continue;
    }
    const early = earlyDeparture(last, input.shift);
    if (early > 0) earlyEntries.push({ day, minutes: early });
    if (last > end) overtimeEntries.push({ day, minutes: Math.min(DAY_MINUTES, last - end) });
  }
  return {
    workDays,
    absentDates: noPunchDays.filter((day) => !input.leaveDates.includes(day)),
    lateEntries,
    earlyEntries,
    noPunchDays,
    missingPunchDays,
    overtimeEntries,
  };
}

/** The days one early-leave day costs: its band's days (no grace), else nothing. */
export function earlyDayCost(minutes: number, rule: PayRules['earlyLeave']): Days {
  const band = rule.bands.find((b) => minutes > b.from && (b.to === null || minutes <= b.to));
  return band?.days ?? 0;
}

/** Days deducted for a month's early leave, day by day; `counted`: the days that cost something. */
export function earlyLeaveDays(
  entries: readonly LateEntry[],
  rule: PayRules['earlyLeave'],
): { days: Days; counted: number } {
  let quarters = 0;
  let counted = 0;
  for (const e of entries) {
    const cost = earlyDayCost(e.minutes, rule);
    if (cost > 0) counted += 1;
    quarters += daysToQuarters(cost);
  }
  return { days: quartersToDays(quarters), counted };
}

/**
 * The working days of a month (`YYYY-MM`) from one day to another, both included: those on the
 * shift's weekdays (0 Sunday … 6 Saturday). None when `from` is after `to`.
 */
export function workingDays(
  month: string,
  from: number,
  to: number,
  weekdays: readonly number[],
): number {
  const [year, number] = month.split('-').map(Number) as [number, number];
  let count = 0;
  for (let day = from; day <= to; day += 1)
    if (weekdays.includes(new Date(Date.UTC(year, number - 1, day)).getUTCDay())) count += 1;
  return count;
}

/**
 * A month sheet as payroll reads it for someone who joined or left inside the month: only the days
 * from `firstDay` to `lastDay`. A sheet built before HR recorded the last working day still lists
 * the days after it as absences; those days are already unpaid through `daysAfterEnd`, so counting
 * them here too would deduct them twice. `scheduled` is the working days between the two.
 */
export function attendanceWithin(
  a: AttendanceFigures,
  firstDay: number,
  lastDay: number,
  scheduled: number,
): AttendanceFigures {
  const employed = (day: number) => day >= firstDay && day <= lastDay;
  const dated = (e: { day: number }) => employed(e.day);
  const kept = withDatedCounts({
    ...a,
    absentDates: a.absentDates.filter(employed),
    paidLeaveDates: a.paidLeaveDates.filter(employed),
    unpaidLeaveDates: a.unpaidLeaveDates.filter(employed),
    lateEntries: a.lateEntries.filter(dated),
    earlyEntries: a.earlyEntries.filter(dated),
    noPunchDays: a.noPunchDays.filter(employed),
    missingPunchDays: a.missingPunchDays.filter(employed),
    overtimeEntries: a.overtimeEntries.filter(dated),
  });
  // Never fewer than the days it lists, which HR may have dated on a rest day.
  const listed = kept.absentDays + kept.paidLeaveDays + kept.unpaidLeaveDays;
  return { ...kept, workDays: Math.max(Math.min(a.workDays, scheduled), listed) };
}

/** `days × month salary ÷ divisor`, multiplied first and rounded once, half up. */
export function daysPay(days: Days, monthSalary: Piastres, divisor: number): Piastres {
  assertPiastres('monthSalary', monthSalary);
  if (!Number.isInteger(divisor) || divisor < 1) throw new RangeError(`bad divisor ${divisor}`);
  return Number(
    roundDiv(
      BigInt(daysToQuarters(days)) * BigInt(monthSalary),
      BigInt(QUARTERS_PER_DAY * divisor),
    ),
  );
}

/** The days one day of overtime earns: nothing under the minimum, else its hour band's days. */
export function overtimeDayCost(minutes: number, rules: OvertimeRules): Days {
  if (!rules.eligible || minutes < rules.minMinutes) return 0;
  const hours = minutes / 60;
  const band = rules.bands.find((b) => hours > b.from && (b.to === null || hours <= b.to));
  return band?.days ?? 0;
}

/** A month's overtime under the level's rules: the days earned, the days that earned them, the pay. */
export interface OvertimeResult {
  /** Overtime minutes of the days that earned something. */
  minutes: number;
  daysCounted: number;
  days: Days;
  amount: Piastres;
}

/**
 * A month's overtime, day by day: each day earns its hour band's days (nothing under the minimum,
 * nothing when the level is not paid overtime), the days add up, and they are paid at basic salary
 * ÷ divisor, rounded once.
 */
export function overtimePay(
  entries: readonly OvertimeEntry[],
  basicSalary: Piastres,
  rules: PayRules,
): OvertimeResult {
  let quarters = 0;
  let minutes = 0;
  let daysCounted = 0;
  for (const e of entries) {
    const cost = overtimeDayCost(e.minutes, rules.overtime);
    if (cost <= 0) continue;
    quarters += daysToQuarters(cost);
    minutes += e.minutes;
    daysCounted += 1;
  }
  const days = quartersToDays(quarters);
  return { minutes, daysCounted, days, amount: daysPay(days, basicSalary, rules.dayDivisor) };
}

// ── Penalties ───────────────────────────────────────────────────────────────

/**
 * What a violation's level does (§4, from the Egyptian Labour Law's scale of penalties). A day
 * deduction and a suspension both take their days off pay; the rest are recorded only.
 */
export type PenaltyAction = 'NOTICE' | 'WARNING' | 'DEDUCT_DAYS' | 'SUSPENSION' | 'DISMISSAL';
export const penaltyActions: readonly PenaltyAction[] = [
  'NOTICE',
  'WARNING',
  'DEDUCT_DAYS',
  'SUSPENSION',
  'DISMISSAL',
];
export const actionsWithDays: readonly PenaltyAction[] = ['DEDUCT_DAYS', 'SUSPENSION'];

export type RecordStatus = 'PENDING' | 'APPROVED' | 'CANCELLED';
export const recordStatuses: readonly RecordStatus[] = ['PENDING', 'APPROVED', 'CANCELLED'];

export interface ViolationLevel {
  /** The 1st…5th time the violation happens inside the repetition window. */
  level: number;
  action: PenaltyAction;
  /** Required (> 0, ≤ 30) for a day deduction or a suspension; null otherwise. */
  days: Days | null;
}

export const VIOLATION_LEVELS_MAX = 5;
/** Days one penalty may take: Labour Law 12/2003 art. 60 caps a deduction at 5 days a month. */
export const PENALTY_DAYS_MAX = 30;

/** The first problem with a violation's levels, or null when they are valid. */
export function violationLevelsProblem(
  levels: readonly ViolationLevel[],
): 'COUNT' | 'NUMBERING' | 'DAYS' | null {
  if (levels.length < 1 || levels.length > VIOLATION_LEVELS_MAX) return 'COUNT';
  const numbers = levels.map((l) => l.level).sort((a, b) => a - b);
  if (!numbers.every((n, i) => n === i + 1)) return 'NUMBERING';
  for (const l of levels) {
    const needsDays = actionsWithDays.includes(l.action);
    if (!penaltyActions.includes(l.action)) return 'DAYS';
    if (needsDays !== (l.days !== null)) return 'DAYS';
    if (needsDays && (!isQuarterDays(l.days, PENALTY_DAYS_MAX) || l.days === 0)) return 'DAYS';
  }
  return null;
}

/** The days an approved penalty takes off pay: its days for a deduction or suspension, else 0. */
export function penaltyPayDays(action: PenaltyAction, days: Days | null): Days {
  return actionsWithDays.includes(action) ? (days ?? 0) : 0;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** The first day (inclusive) of the window in which earlier penalties count as repeats. */
export function repetitionWindowStart(date: string, window: RepetitionWindow): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  if (window === 'CALENDAR_YEAR') return `${y}-01-01`;
  const lastDay = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${pad2(m)}-${pad2(Math.min(d, lastDay))}`;
}

/**
 * The level a new penalty takes: 1 + the approved earlier ones for the same violation in the
 * window; after the last level, the last level repeats.
 */
export function resolveLevel(
  priorApproved: number,
  levels: readonly ViolationLevel[],
): ViolationLevel {
  if (levels.length === 0) throw new RangeError('a violation needs at least one level');
  const last = Math.max(...levels.map((l) => l.level));
  const level = Math.min(priorApproved + 1, last);
  const found = levels.find((l) => l.level === level);
  if (!found) throw new RangeError(`level ${level} is missing`);
  return found;
}

// ── Incentives ──────────────────────────────────────────────────────────────

/** How an incentive is worth: a fixed amount, days of salary, or a percent of the basic salary. */
export type IncentiveBasis = 'FIXED' | 'DAYS' | 'PERCENT';
export const incentiveBases: readonly IncentiveBasis[] = ['FIXED', 'DAYS', 'PERCENT'];
/**
 * When an incentive is granted: by HR (MANUAL), or by payroll itself to everyone with recorded
 * attendance and no absence, unpaid leave or lateness in the month (PERFECT_ATTENDANCE).
 */
export type IncentiveTrigger = 'MANUAL' | 'PERFECT_ATTENDANCE';
export const incentiveTriggers: readonly IncentiveTrigger[] = ['MANUAL', 'PERFECT_ATTENDANCE'];

/** Whether an incentive rule's value fits its basis: piastres, quarter days ≤ 30, or 0–100%. */
export function incentiveValueValid(basis: IncentiveBasis, value: number): boolean {
  if (basis === 'FIXED') return Number.isSafeInteger(value) && value > 0 && value <= RULE_MONEY_MAX;
  if (basis === 'DAYS') return isQuarterDays(value, 30) && value > 0;
  return percentToBasisPoints(value) !== null && value > 0;
}

/** The part of an incentive earned: half of it for one perfect half month, rounded half up. */
export function incentiveShare(amount: Piastres, share: 0.5 | 1 = 1): Piastres {
  return share === 1 ? amount : Math.round(amount / 2);
}

/** What one incentive pays this month. */
export function incentiveAmount(
  basis: IncentiveBasis,
  value: number,
  basicSalary: Piastres,
  divisor: number,
): Piastres {
  if (basis === 'FIXED') return value;
  // Days of pay are days of basic salary (confirmed by the owner, 2026-12-30).
  if (basis === 'DAYS') return daysPay(value, basicSalary, divisor);
  return percentOf(basicSalary, value);
}

/** The two perfect-attendance periods: the 1st–15th and the 16th to the month's end. */
export const PERFECT_HALVES = [
  { from: 1, to: 15 },
  { from: 16, to: 31 },
] as const;

/**
 * Whether each half of the month (1st–15th, 16th–end) has perfect attendance (confirmed by the
 * owner, 2026-12-30): the employee was scheduled in it (`firstDay` to `lastDay`), and in it there is no dated
 * absence, no dated leave (paid or unpaid), no missing punch HR has not fixed, no counted late
 * day and no counted early-leave day. Each breaks only its own half.
 */
export function perfectHalves(
  a: AttendanceFigures | null,
  rules: Pick<PayRules, 'lateness' | 'earlyLeave'>,
  firstDay = 1,
  lastDay = 31,
): [boolean, boolean] {
  if (!a || a.workDays <= 0) return [false, false];
  return PERFECT_HALVES.map(({ from, to }) => {
    const inHalf = (day: number) => day >= from && day <= to;
    if (firstDay > to || lastDay < from) return false;
    return !(
      a.absentDates.some(inHalf) ||
      a.paidLeaveDates.some(inHalf) ||
      a.unpaidLeaveDates.some(inHalf) ||
      a.missingPunchDays.some(inHalf) ||
      a.lateEntries.some((e) => inHalf(e.day) && lateDayCost(e.minutes, rules.lateness) > 0) ||
      a.earlyEntries.some((e) => inHalf(e.day) && earlyDayCost(e.minutes, rules.earlyLeave) > 0)
    );
  }) as [boolean, boolean];
}

// ── Tax and insurance ───────────────────────────────────────────────────────

/** The wage insurance is taken on: the recorded insured wage, held between the minimum and maximum. */
export function insurableWage(insuredWage: Piastres, rules: TaxRules['insurance']): Piastres {
  assertPiastres('insuredWage', insuredWage);
  return Math.min(Math.max(insuredWage, rules.minWage), rules.maxWage);
}

export interface InsuranceShares {
  wage: Piastres;
  employee: Piastres;
  employer: Piastres;
}

/** Each side's monthly social insurance; nothing for an employee who is not insured. */
export function insuranceShares(
  insuredWage: Piastres | null,
  rules: TaxRules['insurance'],
): InsuranceShares {
  if (insuredWage === null) return { wage: 0, employee: 0, employer: 0 };
  const wage = insurableWage(insuredWage, rules);
  return {
    wage,
    employee: percentOf(wage, rules.employeePercent, 50),
    employer: percentOf(wage, rules.employerPercent, 50),
  };
}

/** Tax × 10⁴ on an annual taxable amount, slice by slice. */
function annualTaxTimesBp(taxable: bigint, brackets: readonly TaxBracket[]): bigint {
  let remaining = taxable;
  let tax = 0n;
  for (const b of brackets) {
    if (remaining <= 0n) break;
    const slice = b.width !== null && BigInt(b.width) < remaining ? BigInt(b.width) : remaining;
    tax += slice * bp(b.percent);
    remaining -= slice;
  }
  return tax;
}

/**
 * The month's salary tax: the monthly exemption comes off the taxable pay, then each slice of the
 * monthly scale at its percent, summed exactly and rounded once, half up. No scale: no tax.
 */
export function monthlyIncomeTax(taxableMonthly: Piastres, rules: TaxRules): Piastres {
  assertPiastres('taxableMonthly', taxableMonthly);
  const taxable = BigInt(taxableMonthly) - BigInt(rules.personalExemption);
  if (taxable <= 0n || !rules.brackets.length) return 0;
  return Number(roundDiv(annualTaxTimesBp(taxable, rules.brackets), BP));
}

// ── Employee levels ─────────────────────────────────────────────────────────

/** One level's overrides; anything missing follows the company default. */
export interface LevelBook {
  ref: { id: string; nameEn: string; nameAr: string };
  /** Its own attendance rules, or null for the company default. */
  pay: PayRules | null;
  /** Violation id → its own penalty scale. */
  scales: Record<string, ViolationLevel[]>;
  /** Incentive rule id → its own value (in the rule's basis). */
  incentives: Record<string, number>;
}

/** The company's default rules and every level's overrides, by level id. */
export interface RuleBook {
  defaults: PayRules;
  levels: Record<string, LevelBook>;
}

const bookOf = (book: RuleBook, levelId: string | null) =>
  levelId === null ? undefined : book.levels[levelId];

/** The attendance rules for an employee of `levelId` (null: no level). */
export function levelPayRules(book: RuleBook, levelId: string | null): PayRules {
  return bookOf(book, levelId)?.pay ?? book.defaults;
}

/** The penalty scale of a violation for `levelId`: the level's own, else the violation's. */
export function levelScale(
  book: RuleBook,
  levelId: string | null,
  violationId: string,
  fallback: ViolationLevel[],
): ViolationLevel[] {
  return bookOf(book, levelId)?.scales[violationId] ?? fallback;
}

/** An incentive rule's value for `levelId`: the level's own, else the rule's. */
export function levelIncentive(
  book: RuleBook,
  levelId: string | null,
  typeId: string,
  fallback: number,
): number {
  return bookOf(book, levelId)?.incentives[typeId] ?? fallback;
}

// ── One payroll line ────────────────────────────────────────────────────────

export type PayrollFlag =
  'NO_ATTENDANCE' | 'PENDING_RECORDS' | 'MISSING_PUNCH' | 'DEDUCTIONS_CAPPED' | 'NET_FLOORED';

export interface LineInput {
  basicSalary: Piastres;
  allowances: Piastres;
  attendance: AttendanceFigures | null;
  /** Approved penalties dated in the month, with the days each takes off pay. */
  penalties: readonly { days: Days }[];
  /** Approved and automatic incentives of the month. */
  /** `share`: the part of the incentive earned (½ for one perfect half month); whole by default. */
  incentives: readonly { basis: IncentiveBasis; value: number; share?: 0.5 | 1 }[];
  /** One-off lines on the run: additions add to the gross; deductions come off before tax. */
  adjustments: readonly { kind: 'ADDITION' | 'DEDUCTION'; amount: Piastres }[];
  /** The insured wage, or null when the employee is not insured in this month. */
  insuredWage: Piastres | null;
  pendingRecords: number;
  /** Working days of the month before the employee started (0 when they started earlier). */
  daysBeforeStart?: number;
  /** Working days of the month after the employee's last working day (0 when they stay). */
  daysAfterEnd?: number;
  /** Working days from the start date to the last working day, both inside the month. */
  daysEmployed?: number;
}

export interface LineAmounts {
  monthSalary: Piastres;
  dayValue: Piastres;
  /** Working days of the month before the start date, and the pay they take off. */
  daysBeforeStart: number;
  beforeStartAmount: Piastres;
  /** Working days of the month after the last working day, and the pay they take off. */
  daysAfterEnd: number;
  afterEndAmount: Piastres;
  workDays: number | null;
  presentDays: Days | null;
  absentDays: Days;
  absenceAmount: Piastres;
  paidLeaveDays: Days;
  unpaidLeaveDays: Days;
  unpaidLeaveAmount: Piastres;
  /** All late minutes of the month, and how many late days cost something. */
  lateMinutes: number;
  lateDaysCounted: number;
  latenessDays: Days;
  latenessAmount: Piastres;
  /** Early leave: all minutes, the days that cost something, the days deducted and their pay. */
  earlyMinutes: number;
  earlyDaysCounted: number;
  earlyLeaveDays: Days;
  earlyLeaveAmount: Piastres;
  /** Working days with a single punch HR has not fixed. */
  missingPunchDays: number;
  penaltyDays: Days;
  penaltyAmount: Piastres;
  /** Overtime counted under the rules: all minutes, and by kind. */
  /** Overtime minutes and days that earned something, the days earned, and their pay. */
  overtimeMinutes: number;
  overtimeDaysCounted: number;
  overtimeDays: Days;
  overtimeAmount: Piastres;
  incentiveAmount: Piastres;
  additions: Piastres;
  gross: Piastres;
  insuredWage: Piastres;
  employeeInsurance: Piastres;
  employerInsurance: Piastres;
  taxable: Piastres;
  incomeTax: Piastres;
  martyrFund: Piastres;
  otherDeductions: Piastres;
  net: Piastres;
  flags: PayrollFlag[];
}

/**
 * One employee's month:
 *
 * 1. Month salary = basic + fixed allowances; one day = BASIC salary ÷ divisor for every
 *    day-based amount (shown rounded; every amount multiplies first and rounds once).
 * 2. Earned salary = month salary − the days before a mid-month start − the days after a
 *    mid-month last working day − absence (absent days × absence rate) − unpaid leave − lateness −
 *    penalty days, never below 0 (`DEDUCTIONS_CAPPED`). In a month with more working days than the
 *    divisor, the days before the start and after the end leave the days in between paid.
 * 3. Gross = earned salary + overtime (days from the hour bands) + incentives + one-off additions.
 * 4. Insurance on the insured wage held between the legal minimum and maximum (not pro-rated).
 * 5. Martyrs' fund = gross × its percent.
 * 6. Taxable = gross − the employee's insurance − one-off deductions − the fund; tax from the
 *    monthly scale.
 * 7. Net = gross − insurance − tax − fund − one-off deductions, never below 0 (`NET_FLOORED`).
 *
 * Without attendance the month counts as fully worked and the line carries `NO_ATTENDANCE`.
 */
export function calculateLine(input: LineInput, pay: PayRules, tax: TaxRules): LineAmounts {
  assertPiastres('basicSalary', input.basicSalary);
  assertPiastres('allowances', input.allowances);
  const flags: PayrollFlag[] = [];
  const a = input.attendance;
  if (!a) flags.push('NO_ATTENDANCE');
  if (input.pendingRecords > 0) flags.push('PENDING_RECORDS');

  const monthSalary = input.basicSalary + input.allowances;
  const divisor = pay.dayDivisor;
  // A day is worth basic salary ÷ divisor, allowances left out, for every day-based amount
  // (confirmed by the owner, 2026-12-30).
  const basic = input.basicSalary;
  const dayValue = Number(roundDiv(BigInt(basic), BigInt(divisor)));

  const absentDays = a?.absentDays ?? 0;
  // absent days × absence rate × month salary ÷ divisor, in quarters of each, rounded once.
  const absenceAmount = Number(
    roundDiv(
      BigInt(daysToQuarters(absentDays) * daysToQuarters(pay.absenceDayRate)) * BigInt(basic),
      BigInt(QUARTERS_PER_DAY * QUARTERS_PER_DAY * divisor),
    ),
  );
  const unpaidLeaveDays = a?.unpaidLeaveDays ?? 0;
  const unpaidLeaveAmount = daysPay(unpaidLeaveDays, basic, divisor);
  const entries = a?.lateEntries ?? [];
  const lateMinutes = totalLateMinutes(entries);
  const { days: lateDays, counted: lateDaysCounted } = latenessDays(entries, pay.lateness);
  const latenessAmount = daysPay(lateDays, basic, divisor);
  const early = a?.earlyEntries ?? [];
  const earlyMinutes = totalLateMinutes(early);
  const { days: earlyDays, counted: earlyDaysCounted } = earlyLeaveDays(early, pay.earlyLeave);
  const earlyLeaveAmount = daysPay(earlyDays, basic, divisor);
  const missingPunchDays = a?.missingPunchDays.length ?? 0;
  if (missingPunchDays > 0) flags.push('MISSING_PUNCH');
  const penaltyDays = sumDays(input.penalties.map((p) => p.days));
  const penaltyAmount = daysPay(penaltyDays, basic, divisor);

  // A month the employee joined part-way through: the working days before the start date are not paid.
  // A month can have more working days than the divisor (27 against 26): the days not employed never
  // take the pay of the days employed, so one day worked is always one day's pay.
  const unpaidMax = Math.max(0, divisor - (input.daysEmployed ?? 0));
  const daysBeforeStart = Math.min(Math.max(0, input.daysBeforeStart ?? 0), unpaidMax);
  const beforeStartAmount = daysPay(daysBeforeStart, basic, divisor);
  // One they left part-way through: the working days after the last working day are not paid either
  // (confirmed by the owner, 2026-12-29). Together they never take more than the basic salary.
  const daysAfterEnd = Math.min(Math.max(0, input.daysAfterEnd ?? 0), unpaidMax - daysBeforeStart);
  const afterEndAmount = daysPay(daysAfterEnd, basic, divisor);

  const earnedDeductions =
    beforeStartAmount +
    afterEndAmount +
    absenceAmount +
    unpaidLeaveAmount +
    latenessAmount +
    earlyLeaveAmount +
    penaltyAmount;
  if (earnedDeductions > monthSalary) flags.push('DEDUCTIONS_CAPPED');
  const earned = Math.max(0, monthSalary - earnedDeductions);

  const ot = overtimePay(a?.overtimeEntries ?? [], basic, pay);
  const overtimeAmount = ot.amount;
  const incentives = input.incentives.reduce(
    (sum, i) => sum + incentiveShare(incentiveAmount(i.basis, i.value, basic, divisor), i.share),
    0,
  );
  let additions = 0;
  let otherDeductions = 0;
  for (const adj of input.adjustments) {
    assertPiastres('adjustment', adj.amount);
    if (adj.kind === 'ADDITION') additions += adj.amount;
    else otherDeductions += adj.amount;
  }
  const gross = earned + overtimeAmount + incentives + additions;

  // Tax comes last (confirmed by the owner, 2026-12-30): after the employee's insurance, the
  // one-off deductions and the martyrs' fund are taken off the gross.
  const shares = insuranceShares(input.insuredWage, tax.insurance);
  const martyrFund = percentOf(gross, tax.martyrPercent, 10);
  const taxable = Math.max(0, gross - shares.employee - otherDeductions - martyrFund);
  const incomeTax = monthlyIncomeTax(taxable, tax);
  const rawNet = gross - shares.employee - incomeTax - martyrFund - otherDeductions;
  if (rawNet < 0) flags.push('NET_FLOORED');
  const values = [gross, rawNet < 0 ? 0 : rawNet, additions, otherDeductions, incentives];
  if (!values.every(Number.isSafeInteger)) throw new RangeError('payroll line out of range');

  return {
    monthSalary,
    dayValue,
    daysBeforeStart,
    beforeStartAmount,
    daysAfterEnd,
    afterEndAmount,
    workDays: a?.workDays ?? null,
    presentDays: a ? presentDays(a) : null,
    absentDays,
    absenceAmount,
    paidLeaveDays: a?.paidLeaveDays ?? 0,
    unpaidLeaveDays,
    unpaidLeaveAmount,
    lateMinutes,
    lateDaysCounted,
    latenessDays: lateDays,
    latenessAmount,
    earlyMinutes,
    earlyDaysCounted,
    earlyLeaveDays: earlyDays,
    earlyLeaveAmount,
    missingPunchDays,
    penaltyDays,
    penaltyAmount,
    overtimeMinutes: ot.minutes,
    overtimeDaysCounted: ot.daysCounted,
    overtimeDays: ot.days,
    overtimeAmount,
    incentiveAmount: incentives,
    additions,
    gross,
    insuredWage: shares.wage,
    employeeInsurance: shares.employee,
    employerInsurance: shares.employer,
    taxable,
    incomeTax,
    martyrFund,
    otherDeductions,
    net: Math.max(0, rawNet),
    flags,
  };
}
