import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsObject,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  DAY_MINUTES,
  type AttendanceFigures,
  type LateEntry,
  type OvertimeEntry,
} from '@cottonil/shared';
import { trim } from '../employees/employee.dto';
import { AttendanceSearchDto } from '../employees/search.dto';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** `GET /hr/attendance`: one page of the month's sheet, searched by name or code. */
export class AttendanceQuery {
  @Matches(MONTH) month: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 50;
  @ValidateIf((_, v) => v !== undefined) @trim() @IsString() @MaxLength(100) q?: string;
}

/** `POST /hr/attendance/daily`: one page of a day, with the directory's search and the day's columns. */
export class DailyAttendanceDto extends AttendanceSearchDto {
  @Matches(/^\d{4}-\d\d-\d\d$/) @IsDateString({ strict: true }) date: string;
}

class OvertimeEntryDto implements OvertimeEntry {
  @IsInt() @Min(1) @Max(31) day: number;
  @IsInt() @Min(1) @Max(DAY_MINUTES) minutes: number;
}

class LateEntryDto implements LateEntry {
  @IsInt() @Min(1) @Max(31) day: number;
  @IsInt() @Min(1) @Max(DAY_MINUTES) minutes: number;
}

/**
 * `PUT /hr/attendance/:employeeId/:month`: the month's figures. Absence and leave are dated, whole
 * days; their counts follow from the dates (400 `DAYS_EXCEED_WORK_DAYS` when they exceed the
 * scheduled days, `OVERLAPPING_DATES` when a day is given twice).
 */
export class AttendanceDto implements Omit<
  AttendanceFigures,
  'absentDays' | 'paidLeaveDays' | 'unpaidLeaveDays'
> {
  @IsInt() @Min(0) @Max(31) workDays: number;
  @IsArray()
  @ArrayMaxSize(31)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  absentDates: number[];
  @IsArray()
  @ArrayMaxSize(31)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  paidLeaveDates: number[];
  @IsArray()
  @ArrayMaxSize(31)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  unpaidLeaveDates: number[];
  /** Each late day and its minutes (one entry per day). */
  @IsArray()
  @ArrayMaxSize(31)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => LateEntryDto)
  lateEntries: LateEntryDto[];
  /** Each day of early leave and its minutes. */
  @IsArray()
  @ArrayMaxSize(31)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => LateEntryDto)
  earlyEntries: LateEntryDto[];
  /** Working days with no punch (kept from the fingerprints). */
  @IsArray()
  @ArrayMaxSize(31)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  noPunchDays: number[];
  /** Working days with a single punch not yet fixed; HR removes a day once it is fixed. */
  @IsArray()
  @ArrayMaxSize(31)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  missingPunchDays: number[];
  /** Each day of overtime, priced by the level's overtime rules. */
  @IsArray()
  @ArrayMaxSize(31)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OvertimeEntryDto)
  overtimeEntries: OvertimeEntryDto[];
}

/** `POST /hr/attendance/:month/fill`: a full month for everyone not yet recorded. */
export class FillDto {
  @IsInt() @Min(1) @Max(31) workDays: number;
}
