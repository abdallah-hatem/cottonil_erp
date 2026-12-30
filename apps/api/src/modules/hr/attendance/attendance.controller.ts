import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { Session } from '@cottonil/shared';
import { Actor, RequirePermission } from '../../../core/auth';
import { ResponseUtil } from '../../../common/utils/response.util';
import { requireMonth } from '../month-lock/records.pure';
import { AttendanceDto, AttendanceQuery, DailyAttendanceDto, FillDto } from './attendance.dto';
import { AttendanceService } from './attendance.service';

/** `/hr/attendance`: who came in each day; and HR records each employee's month — days, leave, lateness and overtime. */
@RequirePermission('hr')
@Controller('hr/attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get() async list(@Actor() actor: Session, @Query() query: AttendanceQuery) {
    return ResponseUtil.paginated(await this.attendance.list(actor.tenantId, query));
  }

  /**
   * Who came in on a day: first punch in and last punch out, earliest arrival first. A POST,
   * like the directory's search: filters may hold a national ID, which must stay out of addresses.
   */
  @Post('daily') @HttpCode(200) async daily(
    @Actor() actor: Session,
    @Body() input: DailyAttendanceDto,
  ) {
    return ResponseUtil.paginated(await this.attendance.daily(actor.tenantId, input));
  }

  @Put(':employeeId/:month') save(
    @Actor() actor: Session,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @Param('month') month: string,
    @Body() input: AttendanceDto,
  ) {
    return this.attendance.save(actor, employeeId, requireMonth(month), input);
  }

  @Post(':month/fill') @HttpCode(200) fill(
    @Actor() actor: Session,
    @Param('month') month: string,
    @Body() input: FillDto,
  ) {
    return this.attendance.fill(actor, requireMonth(month), input.workDays);
  }

  /** Builds the month's work days, absences and late days from the fingerprint punches. */
  @Post(':month/build') @HttpCode(200) build(
    @Actor() actor: Session,
    @Param('month') month: string,
  ) {
    return this.attendance.build(actor, requireMonth(month));
  }
}
