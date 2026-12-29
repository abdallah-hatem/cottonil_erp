import { HttpException, Injectable } from '@nestjs/common';
import {
  attendanceFromPunches,
  attendanceIssues,
  cairoDay,
  isoDay,
  levelPayRules,
  withDatedCounts,
  type Month,
} from '@cottonil/shared';
import type { TenantActor } from '../../../core/audit';
import type { AttendanceDto, AttendanceQuery } from './attendance.dto';
import { AttendanceRepository } from './attendance.repository';
import { DevicesRepository } from '../devices/devices.repository';
import { LevelsService } from '../levels/levels.service';

const daysIn = (month: Month) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/**
 * HR's monthly attendance: the days payroll reads for each employee's month. Work days, absences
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
