import { HttpException, Injectable } from '@nestjs/common';
import {
  attendanceFromPunches,
  attendanceIssues,
  cairoDay,
  firstInLastOut,
  isoDay,
  earlyDeparture,
  lateArrival,
  levelPayRules,
  withDatedCounts,
  type DailyAttendanceRow,
  type EmployeeRule,
  type Month,
  type NoPunchReason,
  type Paginated,
} from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import type { AttendanceDto, AttendanceQuery, DailyAttendanceDto } from './attendance.dto';
import { checkedSearch } from '../employees/employee-search';
import { matchesDay, splitRules } from './day-rules.pure';
import { AttendanceRepository } from './attendance.repository';
import { DevicesRepository } from '../devices/devices.repository';
import { LevelsService } from '../levels/levels.service';

const daysIn = (month: Month) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Minutes after midnight as `HH:MM`. */
const clock = (minutes: number | null) =>
  minutes === null
    ? null
    : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/**
 * HR's daily view of the punches, and monthly attendance: the days payroll reads for each employee's month. Work days, absences
 * and late days are built from the ZK fingerprint punches against the shift of each employee's
 * level, overtime days with them; HR records leave and may correct any figure.
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly attendance: AttendanceRepository,
    private readonly devices: DevicesRepository,
    private readonly levels: LevelsService,
  ) {}

  list(tenantId: string, query: AttendanceQuery) {
    return this.attendance.page(tenantId, query);
  }

  /**
   * Who came in on a day, read live from the punches (no build needed): earliest arrival first,
   * then those without a punch by code.
   */
  async daily(
    tenantId: string,
    { date, page, limit, ...input }: DailyAttendanceDto,
  ): Promise<Paginated<DailyAttendanceRow>> {
    const { q, match, rules } = checkedSearch(input);
    const { day: dayRules, employee: employeeRules } = splitRules(rules);
    const onDay = (wanted: EmployeeRule[]) =>
      this.attendance.onDay(tenantId, date, { q, match, rules: wanted, page, limit });
    // With "any", someone the employee filters leave out may still match one on the day.
    const either = match === 'any' && dayRules.length > 0;
    const [employees, matched, book] = await Promise.all([
      onDay(either ? [] : employeeRules),
      either && employeeRules.length ? onDay(employeeRules) : [],
      this.levels.book(tenantId),
    ]);
    const already = new Set(matched.map((e) => e.id));
    const from = new Date(date + 'T00:00:00Z');
    const punches = await this.devices.punches(
      tenantId,
      employees.flatMap((e) => e.fingerprintId ?? []),
      from,
      new Date(from.getTime() + 86_400_000),
    );
    const byPin = new Map<string, number[]>();
    for (const { pin, at } of punches) {
      const times = byPin.get(pin) ?? [];
      times.push(at.getUTCHours() * 60 + at.getUTCMinutes());
      byPin.set(pin, times);
    }
    const day = from.getUTCDate();
    const all = employees.map((e) => {
      const { shift, doubleTapMinutes } = levelPayRules(book, e.levelId);
      const times = (e.fingerprintId && byPin.get(e.fingerprintId)) || [];
      const { firstIn, lastOut } = firstInLastOut(times, doubleTapMinutes);
      const reason: NoPunchReason | null =
        firstIn !== null
          ? null
          : e.paidLeaveDates.includes(day)
            ? 'PAID_LEAVE'
            : e.unpaidLeaveDates.includes(day)
              ? 'UNPAID_LEAVE'
              : !shift.weekdays.includes(from.getUTCDay())
                ? 'REST_DAY'
                : e.fingerprintId === null
                  ? 'NOT_ENROLLED'
                  : 'NO_PUNCH';
      // As the month sheet counts them: only on the shift's own days.
      const scheduled = shift.weekdays.includes(from.getUTCDay());
      const facts = {
        absent: reason === 'NO_PUNCH',
        lateMinutes: scheduled && firstIn !== null ? lateArrival(firstIn, shift) : 0,
        earlyMinutes: scheduled && lastOut !== null ? earlyDeparture(lastOut, shift) : 0,
        missingPunchOut: scheduled && firstIn !== null && lastOut === null,
        onLeave: e.paidLeaveDates.includes(day) || e.unpaidLeaveDates.includes(day),
        noFingerprintId: e.fingerprintId === null,
      };
      const { id, code, fullName, department, fingerprintId } = e;
      return {
        arrival: firstIn ?? Infinity,
        facts,
        row: {
          employee: { id, code, fullName, department },
          fingerprintId,
          firstIn: clock(firstIn),
          lastOut: clock(lastOut),
          lateMinutes: facts.lateMinutes,
          earlyMinutes: facts.earlyMinutes,
          reason,
        },
      };
    });
    const rows = all.filter(({ row, facts }) =>
      either
        ? already.has(row.employee.id) || dayRules.some((r) => matchesDay(r, facts))
        : dayRules.every((r) => matchesDay(r, facts)),
    );
    // Stable: equal arrivals, and everyone without a punch, stay in code order.
    rows.sort((a, b) => (a.arrival === b.arrival ? 0 : a.arrival - b.arrival));
    const total = rows.length;
    return {
      total,
      page,
      limit,
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
      data: rows.slice((page - 1) * limit, page * limit).map(({ row }) => row),
    };
  }

  async save(actor: TenantActor, employeeId: string, month: Month, dto: AttendanceDto) {
    // The counts of absence and leave are their dates' counts.
    const input = withDatedCounts(dto);
    const issues = attendanceIssues(input);
    for (const code of ['DAYS_EXCEED_WORK_DAYS', 'OVERLAPPING_DATES'])
      if (issues.includes(code)) throw new HttpException(code, 400);
    if (
      issues.length ||
      [...input.lateEntries, ...input.earlyEntries, ...input.overtimeEntries].some(
        (e) => e.day > daysIn(month),
      ) ||
      [
        ...input.noPunchDays,
        ...input.missingPunchDays,
        ...input.absentDates,
        ...input.paidLeaveDates,
        ...input.unpaidLeaveDates,
      ].some((d) => d > daysIn(month))
    )
      throw new HttpException('INVALID_INPUT', 400);
    if (!(await this.attendance.employeeExists(actor.tenantId, employeeId)))
      throw new HttpException('NOT_FOUND', 404);
    return this.attendance.save(actor, employeeId, month, input);
  }

  async fill(actor: TenantActor, month: Month, workDays: number) {
    return { created: await this.attendance.fill(actor, month, workDays) };
  }

  /**
   * Builds the month from the punches: for every employee with a fingerprint ID who works in
   * the month, from their first day to their last, the work days and absences (a working day with no punch and no dated leave)
   * up to yesterday in the current month, and each day's late arrival and early leave. 400
   * `MONTH_IN_FUTURE` for a month not started; 409 `MONTH_LOCKED` once payroll approved it.
   */
  async build(actor: TenantActor, month: Month) {
    const { tenantId } = actor;
    const today = isoDay(cairoDay());
    if (month > today.slice(0, 7)) throw new HttpException('MONTH_IN_FUTURE', 400);
    const [y, m] = month.split('-').map(Number) as [number, number];
    const last = daysIn(month);
    // Today's punches are not all in yet: the current month counts absences up to yesterday.
    const lastDay = month === today.slice(0, 7) ? Number(today.slice(8, 10)) - 1 : last;
    const [enrolled, leave, book] = await Promise.all([
      this.attendance.enrolled(tenantId, month),
      this.attendance.leave(tenantId, month),
      this.levels.book(tenantId),
    ]);
    const withPin = enrolled.filter((e) => e.fingerprintId !== null);
    const punches = await this.devices.punches(
      tenantId,
      withPin.map((e) => e.fingerprintId!),
      new Date(Date.UTC(y, m - 1, 1)),
      new Date(Date.UTC(y, m, 1)),
    );
    const byPin = new Map<string, Map<number, number[]>>();
    for (const p of punches) {
      const days = byPin.get(p.pin) ?? new Map<number, number[]>();
      const day = p.at.getUTCDate();
      days.set(day, [...(days.get(day) ?? []), p.at.getUTCHours() * 60 + p.at.getUTCMinutes()]);
      byPin.set(p.pin, days);
    }
    const built = withPin.map((e) => {
      const start = isoDay(e.startDate);
      const end = e.endDate && isoDay(e.endDate);
      const rules = levelPayRules(book, e.levelId);
      const built = attendanceFromPunches({
        year: y,
        month: m,
        shift: rules.shift,
        doubleTapMinutes: rules.doubleTapMinutes,
        firstDay: start.startsWith(month) ? Number(start.slice(8, 10)) : 1,
        endDay: end?.startsWith(month) ? Number(end.slice(8, 10)) : last,
        lastDay,
        punches: byPin.get(e.fingerprintId!) ?? new Map(),
        leaveDates: leave.get(e.id) ?? [],
      });
      return { employeeId: e.id, ...built };
    });
    await this.attendance.saveBuilt(actor, month, built);
    return {
      built: built.length,
      notEnrolled: enrolled.length - withPin.length,
      punches: punches.length,
    };
  }

  /** The month's records by employee id (payroll). */
  forMonth(tenantId: string, month: Month) {
    return this.attendance.month(tenantId, month);
  }
}
