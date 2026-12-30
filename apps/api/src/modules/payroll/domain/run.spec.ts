import {
  DEFAULT_PAY_RULES,
  DEFAULT_TAX_RULES,
  attendanceFromPunches,
  attendanceIssues,
  calculateLine,
  earlyLeaveDays,
  employeePayProblem,
  incentiveValueValid,
  insuranceShares,
  latenessBandsIssues,
  latenessDays,
  monthlyIncomeTax,
  overtimePay,
  overtimeRulesIssues,
  payRulesIssues,
  perfectHalves,
  repetitionWindowStart,
  resolveLevel,
  taxRulesIssues,
  violationLevelsProblem,
  withDatedCounts,
  workingDays,
  type AttendanceFigures,
  type Incentive,
  type PayRules,
  type Penalty,
  type TaxRules,
  cleanPayRules,
  distinctPunches,
  firstInLastOut,
  earlyDeparture,
  lateArrival,
  normalizePayRules,
} from '@cottonil/shared';
import { buildRun, lastDayOf, runTotals, type RosterEmployee } from './run';

/*
 * The company enters its own bands and tax scale (none by default). These are test values only,
 * to exercise the arithmetic.
 */
const lateness = {
  graceMinutes: 15,
  bands: [
    { from: 15, to: 30, days: 0.25 },
    { from: 30, to: 60, days: 0.5 },
    { from: 60, to: 120, days: 0.75 },
    { from: 120, to: null, days: 1 },
  ],
};
const earlyLeave = {
  bands: [
    { from: 0, to: 30, days: 0.25 },
    { from: 30, to: 60, days: 0.5 },
    { from: 60, to: null, days: 1 },
  ],
};
const overtime = {
  eligible: true,
  minMinutes: 30,
  bands: [
    { from: 0.5, to: 1, days: 0.25 },
    { from: 1, to: 2, days: 0.5 },
    { from: 2, to: null, days: 1 },
  ],
};
// A day is salary ÷ 30 here, for round amounts; the default is 26.
const pay: PayRules = {
  ...DEFAULT_PAY_RULES,
  dayDivisor: 30,
  lateness,
  earlyLeave,
  overtime,
};
/** A monthly scale: 1,000 exempt, then 3,000 at 0%, 5,000 at 10%, the rest at 20%. */
const tax: TaxRules = {
  ...DEFAULT_TAX_RULES,
  personalExemption: 100_000,
  brackets: [
    { width: 300_000, percent: 0 },
    { width: 500_000, percent: 10 },
    { width: null, percent: 20 },
  ],
};

const full: AttendanceFigures = {
  workDays: 26,
  absentDates: [],
  paidLeaveDates: [],
  unpaidLeaveDates: [],
  absentDays: 0,
  paidLeaveDays: 0,
  unpaidLeaveDays: 0,
  lateEntries: [],
  earlyEntries: [],
  noPunchDays: [],
  missingPunchDays: [],
  overtimeEntries: [],
};

describe('defaults the owner confirmed', () => {
  it('starts with no bands, no tax scale, and the 08:00–17:00 Saturday–Thursday shift', () => {
    expect(DEFAULT_PAY_RULES.lateness).toEqual({ graceMinutes: 0, bands: [] });
    expect(DEFAULT_PAY_RULES.earlyLeave).toEqual({ bands: [] });
    expect(DEFAULT_PAY_RULES.overtime.bands).toEqual([]);
    expect(DEFAULT_PAY_RULES.shift).toEqual({
      start: '08:00',
      end: '17:00',
      weekdays: [6, 0, 1, 2, 3, 4],
    });
    expect(DEFAULT_PAY_RULES.dayDivisor).toBe(26);
    expect(DEFAULT_TAX_RULES.brackets).toEqual([]);
    expect(monthlyIncomeTax(1_000_000, DEFAULT_TAX_RULES)).toBe(0);
    expect(payRulesIssues(DEFAULT_PAY_RULES)).toEqual([]);
    expect(taxRulesIssues(DEFAULT_TAX_RULES)).toEqual([]);
  });
});

describe('salary tax (a monthly scale)', () => {
  it('takes the monthly exemption off, then each slice at its percent', () => {
    // 10,000 − 1,000 = 9,000: 3,000 at 0% + 5,000 at 10% + 1,000 at 20% = 700.00.
    expect(monthlyIncomeTax(1_000_000, tax)).toBe(70_000);
    expect(monthlyIncomeTax(90_000, tax)).toBe(0);
  });
});

describe('social insurance', () => {
  it('holds the insured wage between the minimum and maximum', () => {
    expect(insuranceShares(100_000, DEFAULT_TAX_RULES.insurance)).toEqual({
      wage: 270_000,
      employee: 29_700,
      employer: 50_625,
    });
    expect(insuranceShares(5_000_000, DEFAULT_TAX_RULES.insurance).wage).toBe(1_670_000);
    expect(insuranceShares(null, DEFAULT_TAX_RULES.insurance)).toEqual({
      wage: 0,
      employee: 0,
      employer: 0,
    });
  });
  it('an insured employee needs an insurance number; one not insured has none', () => {
    const base = {
      basicSalary: 1,
      allowances: 0,
      insuredWage: 1,
      insuranceStartDate: '2025-01-01',
      levelId: null,
      fingerprintId: null,
    };
    expect(employeePayProblem({ ...base, insuranceStatus: 'INSURED', insuranceNumber: null })).toBe(
      'INSURANCE_NUMBER_REQUIRED',
    );
    expect(
      employeePayProblem({ ...base, insuranceStatus: 'INSURED', insuranceNumber: '1234567' }),
    ).toBeNull();
    expect(
      employeePayProblem({ ...base, insuranceStatus: 'NOT_INSURED', insuranceNumber: '1234567' }),
    ).toBe('INSURANCE_FIELDS_NOT_ALLOWED');
  });
});

describe('lateness, early leave and overtime, day by day', () => {
  it('prices each late day by its band, after the daily grace', () => {
    const day = (minutes: number) => latenessDays([{ day: 1, minutes }], lateness).days;
    expect([10, 15, 16, 30, 31, 60, 61, 120, 121].map(day)).toEqual([
      0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1,
    ]);
    const month = latenessDays(
      [
        { day: 1, minutes: 10 },
        { day: 2, minutes: 20 },
        { day: 3, minutes: 45 },
      ],
      lateness,
    );
    expect(month).toEqual({ days: 0.75, counted: 2 });
  });
  it('prices early leave by its own bands, with no grace', () => {
    expect(earlyLeaveDays([{ day: 1, minutes: 5 }], earlyLeave)).toEqual({
      days: 0.25,
      counted: 1,
    });
    expect(earlyLeaveDays([{ day: 1, minutes: 45 }], earlyLeave).days).toBe(0.5);
    expect(earlyLeaveDays([{ day: 1, minutes: 45 }], DEFAULT_PAY_RULES.earlyLeave).days).toBe(0);
  });
  it('checks the bands: ascending, not overlapping, only the last open-ended', () => {
    expect(latenessBandsIssues(lateness.bands)).toEqual([]);
    expect(
      latenessBandsIssues([
        { from: 15, to: 60, days: 0.5 },
        { from: 30, to: null, days: 1 },
      ]),
    ).toEqual(['lateness.bands.1']);
    expect(
      payRulesIssues({ ...pay, earlyLeave: { bands: [{ from: 30, to: 10, days: 1 }] } }),
    ).toEqual(['earlyLeave.bands.0']);
  });
  it('pays overtime in days by the hour band each day falls in, then adds the days', () => {
    const month = [
      { day: 1, minutes: 20 }, // under the 30-minute minimum: nothing
      { day: 2, minutes: 60 }, // exactly 1 hour: the band up to 1 hour (¼)
      { day: 3, minutes: 61 }, // more than 1 hour: ½
      { day: 4, minutes: 200 }, // more than 2 hours: 1 day
    ];
    // 1.75 days of basic salary: 9,000 ÷ 30 × 1.75 = 525.00.
    expect(overtimePay(month, 900_000, pay)).toEqual({
      minutes: 321,
      daysCounted: 3,
      days: 1.75,
      amount: 52_500,
    });
    expect(
      overtimePay(month, 900_000, { ...pay, overtime: { ...overtime, eligible: false } }).amount,
    ).toBe(0);
    expect(overtimePay(month, 900_000, DEFAULT_PAY_RULES).amount).toBe(0);
    expect(overtimeRulesIssues(overtime)).toEqual([]);
    expect(
      overtimeRulesIssues({
        ...overtime,
        bands: [
          { from: 1, to: 3, days: 0.5 },
          { from: 2, to: null, days: 1 },
        ],
      }),
    ).toEqual(['overtime.bands.1']);
  });
  it('takes dated, whole days of absence and leave, each day once, within the scheduled days', () => {
    expect(
      attendanceIssues(
        withDatedCounts({ ...full, workDays: 2, absentDates: [3, 4], paidLeaveDates: [5] }),
      ),
    ).toEqual(['DAYS_EXCEED_WORK_DAYS']);
    expect(
      attendanceIssues(withDatedCounts({ ...full, absentDates: [4], unpaidLeaveDates: [4] })),
    ).toEqual(['OVERLAPPING_DATES']);
    // Counts that do not match the dates are refused.
    expect(attendanceIssues({ ...full, absentDays: 1 })).toEqual(['counts']);
    expect(withDatedCounts({ ...full, paidLeaveDates: [9, 2] })).toMatchObject({
      paidLeaveDates: [2, 9],
      paidLeaveDays: 2,
    });
    expect(attendanceIssues({ ...full, missingPunchDays: [3, 3] })).toEqual(['missingPunchDays']);
    expect(attendanceIssues(full)).toEqual([]);
  });
});

describe('fingerprint punches', () => {
  // November 2026 starts on a Sunday; the default shift is 08:00–17:00, Saturday to Thursday.
  it('finds late arrival, early leave, missing punches, days without a punch and overtime', () => {
    const month = attendanceFromPunches({
      year: 2026,
      month: 11,
      shift: DEFAULT_PAY_RULES.shift,
      firstDay: 1,
      lastDay: 5,
      doubleTapMinutes: 5,
      punches: new Map([
        [1, [8 * 60 + 20, 18 * 60]], // 20 minutes late, an hour past the end
        [2, [8 * 60 + 10]], // one punch: missing punch, 10 minutes late
        [3, [7 * 60 + 55, 16 * 60 + 30]], // left 30 minutes early
        [6, [9 * 60, 13 * 60]], // a Friday: not counted
      ]),
      // HR dated leave on the 5th.
      leaveDates: [5],
    });
    expect(month).toEqual({
      workDays: 26,
      // The 4th and 5th have no punch; the 5th is leave, so only the 4th is an absence.
      absentDates: [4],
      noPunchDays: [4, 5],
      missingPunchDays: [2],
      lateEntries: [
        { day: 1, minutes: 20 },
        { day: 2, minutes: 10 },
      ],
      earlyEntries: [{ day: 3, minutes: 30 }],
      overtimeEntries: [{ day: 1, minutes: 60 }],
    });
  });
  it('schedules someone who started mid-month from that day', () => {
    expect(
      attendanceFromPunches({
        year: 2026,
        month: 11,
        shift: DEFAULT_PAY_RULES.shift,
        firstDay: 16,
        lastDay: 30,
        doubleTapMinutes: 5,
        punches: new Map(),
        leaveDates: [],
      }),
    ).toMatchObject({
      workDays: 13,
      absentDates: [16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 28, 29, 30],
    });
  });
  it('schedules someone who leaves mid-month up to that day', () => {
    expect(
      attendanceFromPunches({
        year: 2026,
        month: 11,
        shift: DEFAULT_PAY_RULES.shift,
        firstDay: 1,
        endDay: 4,
        lastDay: 30,
        doubleTapMinutes: 5,
        punches: new Map(),
        leaveDates: [],
      }),
    ).toMatchObject({ workDays: 4, absentDates: [1, 2, 3, 4] });
  });
  it('counts a double tap as one punch: a missing punch, not a day of early leave', () => {
    const at = (h: number, m: number) => h * 60 + m;
    const month = (doubleTapMinutes: number) =>
      attendanceFromPunches({
        year: 2026,
        month: 11,
        shift: DEFAULT_PAY_RULES.shift,
        firstDay: 1,
        lastDay: 5,
        doubleTapMinutes,
        punches: new Map([
          [1, [at(8, 0), at(8, 0)]], // the same minute
          [2, [at(8, 5), at(8, 0)]], // just inside the window, in any order
          [3, [at(8, 0), at(8, 6)]], // just outside it
          [4, [at(8, 0), at(8, 4), at(8, 8)]], // each tap close to the one before
          [5, [at(8, 0), at(8, 1), at(16, 58), at(17, 2)]], // in and out, both doubled
        ]),
        leaveDates: [],
      });
    expect(month(5)).toMatchObject({
      missingPunchDays: [1, 2, 4],
      earlyEntries: [{ day: 3, minutes: 534 }],
      overtimeEntries: [{ day: 5, minutes: 2 }],
      absentDates: [],
    });
    // The window is a rule: at 0 only the same minute is one punch.
    expect(month(0).missingPunchDays).toEqual([1]);
    expect(distinctPunches([], 5)).toBe(0);
    // The day's first in and last out: a double tap alone is an arrival without a way out.
    expect(firstInLastOut([1020, 480, 720], 5)).toEqual({ firstIn: 480, lastOut: 1020 });
    expect(firstInLastOut([480, 482], 5)).toEqual({ firstIn: 480, lastOut: null });
    expect(firstInLastOut([], 5)).toEqual({ firstIn: null, lastOut: null });
    const shift = { start: '08:00', end: '17:00', weekdays: [0] };
    expect([470, 480, 481, 540].map((first) => lateArrival(first, shift))).toEqual([0, 0, 1, 60]);
    expect([960, 1019, 1020, 1100].map((last) => earlyDeparture(last, shift))).toEqual([
      60, 1, 0, 0,
    ]);
  });
  it('keeps the double-tap window among the rules, with a default for rules saved before it', () => {
    const { doubleTapMinutes: _d, ...before } = pay;
    expect(normalizePayRules(before).doubleTapMinutes).toBe(5);
    expect(cleanPayRules({ ...pay, doubleTapMinutes: 10 }).doubleTapMinutes).toBe(10);
    for (const doubleTapMinutes of [-1, 2.5, 61])
      expect(payRulesIssues({ ...pay, doubleTapMinutes })).toEqual(['doubleTapMinutes']);
  });
});

describe('perfect attendance, by half month', () => {
  it('judges the 1st–15th and the 16th–end apart', () => {
    expect(perfectHalves(full, pay)).toEqual([true, true]);
    expect(perfectHalves({ ...full, lateEntries: [{ day: 3, minutes: 20 }] }, pay)).toEqual([
      false,
      true,
    ]);
    // Within the grace: not counted, so still perfect.
    expect(perfectHalves({ ...full, lateEntries: [{ day: 3, minutes: 10 }] }, pay)).toEqual([
      true,
      true,
    ]);
    expect(perfectHalves({ ...full, earlyEntries: [{ day: 18, minutes: 5 }] }, pay)).toEqual([
      true,
      false,
    ]);
    // A dated absence or leave (paid too) and an unfixed missing punch break only their half.
    expect(perfectHalves(withDatedCounts({ ...full, paidLeaveDates: [20] }), pay)).toEqual([
      true,
      false,
    ]);
    expect(perfectHalves(withDatedCounts({ ...full, absentDates: [3] }), pay)).toEqual([
      false,
      true,
    ]);
    expect(perfectHalves(withDatedCounts({ ...full, unpaidLeaveDates: [16] }), pay)).toEqual([
      true,
      false,
    ]);
    expect(perfectHalves({ ...full, missingPunchDays: [7] }, pay)).toEqual([false, true]);
    // Not scheduled in the first half.
    expect(perfectHalves(full, pay, 20)).toEqual([false, true]);
    // Left before the second half.
    expect(perfectHalves(full, pay, 1, 15)).toEqual([true, false]);
    expect(perfectHalves(null, pay)).toEqual([false, false]);
  });
});

describe('penalties and incentives', () => {
  const levels = [
    { level: 1, action: 'WARNING' as const, days: null },
    { level: 2, action: 'DEDUCT_DAYS' as const, days: 1 },
    { level: 3, action: 'SUSPENSION' as const, days: 3 },
  ];
  it('escalates with each approved repeat and stays on the last level', () => {
    expect(resolveLevel(0, levels).level).toBe(1);
    expect(resolveLevel(1, levels)).toEqual(levels[1]);
    expect(resolveLevel(9, levels)).toEqual(levels[2]);
  });
  it('checks the levels', () => {
    expect(violationLevelsProblem(levels)).toBeNull();
    expect(violationLevelsProblem([levels[0]!, levels[2]!])).toBe('NUMBERING');
    expect(violationLevelsProblem([{ level: 1, action: 'DEDUCT_DAYS', days: null }])).toBe('DAYS');
    expect(violationLevelsProblem([{ level: 1, action: 'WARNING', days: 1 }])).toBe('DAYS');
    expect(violationLevelsProblem([])).toBe('COUNT');
  });
  it('windows start on 1 January or twelve months back', () => {
    expect(repetitionWindowStart('2026-11-10', 'CALENDAR_YEAR')).toBe('2026-01-01');
    expect(repetitionWindowStart('2024-02-29', 'ROLLING_12_MONTHS')).toBe('2023-02-28');
  });
  it('an incentive value fits its basis', () => {
    expect(incentiveValueValid('FIXED', 50_000)).toBe(true);
    expect(incentiveValueValid('DAYS', 0.3)).toBe(false);
    expect(incentiveValueValid('PERCENT', 100.5)).toBe(false);
  });
});

describe('one line', () => {
  const input = {
    basicSalary: 800_000,
    allowances: 200_000,
    attendance: {
      ...full,
      absentDates: [5],
      absentDays: 1,
      noPunchDays: [5],
      lateEntries: [{ day: 3, minutes: 61 }],
      earlyEntries: [{ day: 20, minutes: 20 }],
      overtimeEntries: [
        { day: 3, minutes: 120 },
        { day: 4, minutes: 120 },
      ],
    },
    penalties: [{ days: 0.5 }],
    incentives: [{ basis: 'FIXED' as const, value: 50_000 }],
    adjustments: [{ kind: 'DEDUCTION' as const, amount: 20_000 }],
    insuredWage: 600_000,
    pendingRecords: 0,
  };
  it('works the month out on basic salary, and takes tax last', () => {
    const line = calculateLine(input, pay, tax);
    // A day is basic salary ÷ 30 = 266.67 (allowances left out).
    expect(line).toMatchObject({
      monthSalary: 1_000_000,
      dayValue: 26_667,
      absenceAmount: 26_667,
      latenessAmount: 20_000,
      earlyLeaveDays: 0.25,
      earlyLeaveAmount: 6_667,
      penaltyAmount: 13_333,
      overtimeDays: 1,
      overtimeAmount: 26_667,
      gross: 1_010_000,
      employeeInsurance: 66_000,
      martyrFund: 505,
      // 10,100 − insurance 660 − the advance 200 − the fund 5.05.
      taxable: 923_495,
      incomeTax: 54_699,
      net: 868_796,
      flags: [],
    });
    expect(line.gross - line.employeeInsurance - line.martyrFund - 20_000 - line.incomeTax).toBe(
      line.net,
    );
  });
  it('flags missing punches, no attendance, and caps deductions and the net at zero', () => {
    expect(calculateLine({ ...input, attendance: null }, pay, tax).flags).toContain(
      'NO_ATTENDANCE',
    );
    expect(
      calculateLine(
        { ...input, attendance: { ...input.attendance, missingPunchDays: [9] } },
        pay,
        tax,
      ).flags,
    ).toContain('MISSING_PUNCH');
    const heavy = calculateLine(
      {
        ...input,
        penalties: [{ days: 30 }, { days: 30 }],
        incentives: [],
        adjustments: [{ kind: 'DEDUCTION', amount: 999_999 }],
      },
      pay,
      tax,
    );
    expect(heavy.flags).toEqual(expect.arrayContaining(['DEDUCTIONS_CAPPED', 'NET_FLOORED']));
    expect(heavy.net).toBe(0);
  });
});

describe('a run', () => {
  const employee = (id: string, salary: number | null, insured: boolean): RosterEmployee => ({
    id,
    code: `EMP-${id}`,
    fullName: `Employee ${id}`,
    jobTitle: 'Operator',
    startDate: '2025-01-01',
    endDate: null,
    levelId: null,
    fingerprintId: null,
    department: { id: 'd', nameEn: 'Sewing', nameAr: 'الخياطة' },
    basicSalary: salary,
    allowances: 0,
    insuranceStatus: insured ? 'INSURED' : 'NOT_INSURED',
    insuranceNumber: insured ? '1234567' : null,
    insuredWage: insured ? salary : null,
    insuranceStartDate: insured ? '2025-01-01' : null,
  });
  const ref = { id: 'v', nameEn: 'Absence', nameAr: 'غياب' };
  const record = {
    employee: { id: '1', code: 'EMP-1', fullName: 'E' },
    note: null,
    cancelReason: null,
    createdAt: '',
  };
  const penalties: Penalty[] = [
    {
      ...record,
      id: 'p1',
      violation: ref,
      date: '2026-11-03',
      status: 'APPROVED',
      level: 1,
      action: 'DEDUCT_DAYS',
      days: 1,
    },
    {
      ...record,
      id: 'p2',
      violation: ref,
      date: '2026-11-04',
      status: 'APPROVED',
      level: 1,
      action: 'WARNING',
      days: null,
    },
  ];
  const incentives: Incentive[] = [
    {
      ...record,
      id: 'i1',
      type: ref,
      date: '2026-11-05',
      status: 'PENDING',
      basis: 'FIXED',
      value: 10_000,
    },
  ];
  const automatic = [
    {
      id: 't',
      nameEn: 'Perfect attendance',
      nameAr: 'انتظام',
      sortOrder: 1,
      isActive: true,
      basis: 'DAYS' as const,
      value: 1,
      trigger: 'PERFECT_ATTENDANCE' as const,
    },
  ];
  const run = (
    attendance: Map<string, AttendanceFigures>,
    roster = [employee('2', 600_000, false)],
  ) =>
    buildRun({
      month: '2026-11',
      roster,
      attendance,
      penalties: [],
      incentives: [],
      automatic,
      adjustments: [],
      book: { defaults: pay, levels: {} },
      tax,
    }).lines;
  const built = buildRun({
    month: '2026-11',
    roster: [
      employee('1', 900_000, true),
      employee('2', 600_000, false),
      employee('3', null, false),
    ],
    attendance: new Map([
      ['1', full],
      ['2', full],
    ]),
    penalties,
    incentives,
    automatic,
    adjustments: [
      { employeeId: '2', kind: 'ADDITION', amount: 5_000, nameEn: 'Bonus', nameAr: 'مكافأة' },
    ],
    book: { defaults: pay, levels: {} },
    tax,
  });

  it('skips an employee without a salary', () => {
    expect(built.lines.map((l) => l.employee.id)).toEqual(['1', '2']);
    expect(built.skipped).toEqual([
      { id: '3', code: 'EMP-3', fullName: 'Employee 3', reason: 'NO_SALARY' },
    ]);
  });
  it('takes approved penalties on basic salary and flags pending records', () => {
    const [one, two] = built.lines;
    expect(one!.penaltyAmount).toBe(30_000);
    expect(one!.details.penalties.map((p) => p.amount)).toEqual([30_000, 0]);
    expect(one!.flags).toEqual(['PENDING_RECORDS']);
    expect(two!.additions).toBe(5_000);
    expect(two!.insuranceNumber).toBeNull();
  });
  it('grants half the perfect-attendance incentive for each perfect half month', () => {
    // One day of 6,000 = 200.00: 100.00 for each perfect half.
    const [both] = run(new Map([['2', full]]));
    expect(both!.incentiveAmount).toBe(20_000);
    expect(both!.details.incentives.map((i) => [i.nameEn, i.amount])).toEqual([
      ['Perfect attendance (1st–15th)', 10_000],
      ['Perfect attendance (16th–end)', 10_000],
    ]);
    const [second] = run(new Map([['2', { ...full, lateEntries: [{ day: 3, minutes: 40 }] }]]));
    expect(second!.incentiveAmount).toBe(10_000);
    const [none] = run(new Map());
    expect(none!.incentiveAmount).toBe(0);
  });
  it('totals the lines, early leave among the deductions', () => {
    const [line] = run(new Map([['2', { ...full, earlyEntries: [{ day: 3, minutes: 45 }] }]]));
    const totals = runTotals([line!]);
    // Half a day of 6,000 ÷ 30.
    expect(totals.deductions).toBe(10_000);
    expect(runTotals(built.lines)).toMatchObject({ employees: 2, flagged: 1 });
  });
  it('pays a mid-month joiner from the start date, on basic salary', () => {
    const joiner = {
      ...employee('4', 900_000, false),
      startDate: '2026-11-16',
      allowances: 300_000,
    };
    const [line] = run(new Map(), [joiner]);
    // 15 days before the 16th, two of them Fridays: 13 at 300.00; the 3,000 of allowances are paid
    // in full.
    expect(line).toMatchObject({ daysBeforeStart: 13, beforeStartAmount: 390_000, gross: 810_000 });
  });
  it('pays a mid-month leaver to the last working day, with the whole month’s insurance', () => {
    const leaver = { ...employee('7', 900_000, true), endDate: '2026-11-20', allowances: 300_000 };
    const [line] = run(new Map([['7', full]]), [leaver]);
    // 10 days after the 20th, one of them a Friday: 9 at 300.00; insurance 11% of 9,000 in full.
    expect(line).toMatchObject({
      daysAfterEnd: 9,
      afterEndAmount: 270_000,
      employeeInsurance: 99_000,
    });
    expect(runTotals([line!]).deductions).toBe(270_000);
    // Leaving on the month's last day, or later, takes nothing.
    for (const endDate of ['2026-11-30', '2026-12-05'])
      expect(run(new Map(), [{ ...leaver, endDate }])[0]!.afterEndAmount).toBe(0);
    // Joined and left in one month: never more than the basic salary off.
    const [brief] = run(new Map(), [{ ...leaver, startDate: '2026-11-30', endDate: '2026-11-30' }]);
    expect(brief).toMatchObject({ daysBeforeStart: 25, daysAfterEnd: 0 });
  });
  it('deducts a leaver’s days once when the sheet was built before the last working day', () => {
    const leaver = { ...employee('9', 780_000, false), endDate: '2026-11-15' };
    const on = (day: number) => ({ day, minutes: 120 });
    // Built with no last day: every working day from the 16th on is an absence or an open punch.
    const early = withDatedCounts({
      ...full,
      absentDates: [16, 17, 18, 19, 21, 22, 23, 24, 25, 26],
      paidLeaveDates: [28],
      unpaidLeaveDates: [29],
      noPunchDays: [16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 28, 29],
      missingPunchDays: [30],
      lateEntries: [on(30)],
      earlyEntries: [on(30)],
      overtimeEntries: [on(30)],
    });
    const defaults = { ...pay, dayDivisor: 26 };
    const line = (sheet: AttendanceFigures) =>
      buildRun({
        month: '2026-11',
        roster: [leaver],
        attendance: new Map([['9', sheet]]),
        penalties: [],
        incentives: [],
        automatic: [],
        adjustments: [],
        book: { defaults, levels: {} },
        tax,
      }).lines[0]!;
    expect(line(early)).toMatchObject({
      daysAfterEnd: 13,
      afterEndAmount: 390_000,
      absentDays: 0,
      absenceAmount: 0,
      unpaidLeaveAmount: 0,
      latenessAmount: 0,
      earlyLeaveAmount: 0,
      overtimeAmount: 0,
      workDays: 13,
      presentDays: 13,
      gross: 390_000,
      flags: [],
    });
    // The same line as a sheet built after the last working day was recorded.
    expect(line(early)).toEqual(line({ ...full, workDays: 13 }));
    // An absence on or before the last working day still counts.
    const absent = withDatedCounts({ ...early, absentDates: [14, 15, 16] });
    expect(line(absent)).toMatchObject({ absentDays: 2, absenceAmount: 60_000, gross: 330_000 });
  });
  it('always pays the days worked in a month of 27 working days', () => {
    // December 2026: Fridays on 4, 11, 18 and 25, so 27 working days against a divisor of 26.
    expect(workingDays('2026-12', 1, 31, DEFAULT_PAY_RULES.shift.weekdays)).toBe(27);
    const line = (dates: { startDate?: string; endDate?: string }) =>
      buildRun({
        month: '2026-12',
        roster: [{ ...employee('9', 780_000, false), ...dates }],
        attendance: new Map([['9', { ...full, workDays: 27 }]]),
        penalties: [],
        incentives: [],
        automatic: [],
        adjustments: [],
        book: { defaults: { ...pay, dayDivisor: 26 }, levels: {} },
        tax,
      }).lines[0]!;
    // One day worked is one day's pay: 7,800 ÷ 26 = 300.
    expect(line({ startDate: '2026-12-31' })).toMatchObject({ daysBeforeStart: 25, gross: 30_000 });
    expect(line({ endDate: '2026-12-01' })).toMatchObject({ daysAfterEnd: 25, gross: 30_000 });
    expect(line({ startDate: '2026-12-30' }).gross).toBe(60_000);
    // Joined and left inside the month: the 14th and 15th.
    expect(line({ startDate: '2026-12-14', endDate: '2026-12-15' }).gross).toBe(60_000);
    // 26 of the 27 days worked is a whole salary, and the whole month is never more than one.
    expect(line({ startDate: '2026-12-02' }).gross).toBe(780_000);
    expect(line({}).gross).toBe(780_000);
    // Joined and gone on a rest day (Friday the 4th): no working day, no basic pay.
    expect(line({ startDate: '2026-12-04', endDate: '2026-12-04' }).gross).toBe(0);
  });
  it('counts working days by the shift’s weekdays', () => {
    // November 2026: Fridays on 6, 13, 20 and 27; Saturdays on 7, 14, 21 and 28.
    expect(workingDays('2026-11', 1, 30, [6, 0, 1, 2, 3, 4])).toBe(26);
    expect(workingDays('2026-11', 1, 15, [0, 1, 2, 3, 4])).toBe(11);
    expect(workingDays('2026-11', 31, 30, [0, 1, 2, 3, 4, 5, 6])).toBe(0);
  });
  it('takes insurance from the month its period begins in, that month in full', () => {
    const insured = (insuranceStartDate: string) =>
      run(new Map([['8', full]]), [{ ...employee('8', 900_000, true), insuranceStartDate }])[0]!;
    for (const date of ['2025-01-01', '2026-11-01', '2026-11-30'])
      expect(insured(date)).toMatchObject({
        employeeInsurance: 99_000,
        employerInsurance: 168_750,
      });
    expect(insured('2026-12-01')).toMatchObject({
      insuredWage: 0,
      employeeInsurance: 0,
      employerInsurance: 0,
    });
  });
  it('applies the employee level’s own attendance rules and incentive values', () => {
    const book = {
      defaults: pay,
      levels: {
        L: {
          ref: { id: 'L', nameEn: 'Worker', nameAr: 'عامل' },
          pay: { ...pay, absenceDayRate: 2 },
          scales: {},
          incentives: { t: 2 },
        },
      },
    };
    const lines = (attendance: AttendanceFigures) =>
      buildRun({
        month: '2026-11',
        roster: [{ ...employee('5', 600_000, false), levelId: 'L' }, employee('6', 600_000, false)],
        attendance: new Map([
          ['5', attendance],
          ['6', attendance],
        ]),
        penalties: [],
        incentives: [],
        automatic,
        adjustments: [],
        book,
        tax,
      }).lines;
    const [absentL, absentDefault] = lines(withDatedCounts({ ...full, absentDates: [4] }));
    expect(absentL!.absenceAmount).toBe(40_000);
    expect(absentDefault!.absenceAmount).toBe(20_000);
    expect(absentL!.employee.level).toEqual({ id: 'L', nameEn: 'Worker', nameAr: 'عامل' });
    expect(absentDefault!.employee.level).toBeNull();
    const [fullL, fullDefault] = lines(full);
    expect(fullL!.incentiveAmount).toBe(40_000);
    expect(fullDefault!.incentiveAmount).toBe(20_000);
  });
});

describe('rules checks', () => {
  it('refuses broken rules', () => {
    expect(payRulesIssues({ ...pay, dayDivisor: 0 })).toEqual(['dayDivisor']);
    expect(taxRulesIssues({ ...tax, brackets: [{ width: 100, percent: 10 }] })).toContain(
      'brackets.0.width',
    );
    expect(taxRulesIssues({ ...tax, insurance: { ...tax.insurance, maxWage: 1 } })).toContain(
      'insurance.maxWage',
    );
  });
  it('knows the last day of a month', () => {
    expect(lastDayOf('2024-02')).toBe('2024-02-29');
    expect(lastDayOf('2026-12')).toBe('2026-12-31');
  });
});
