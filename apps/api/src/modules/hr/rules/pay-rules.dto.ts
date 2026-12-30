import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsString,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  LATENESS_BANDS_MAX,
  OVERTIME_BANDS_MAX,
  repetitionWindows,
  type LatenessBand,
  type OvertimeBand,
  type OvertimeRules,
  type PayRules,
  type RepetitionWindow,
} from '@cottonil/shared';

class BandDto implements LatenessBand {
  @IsInt() from: number;
  @ValidateIf((_, v) => v !== null) @IsInt() to: number | null;
  @IsNumber() days: number;
}

class LatenessDto {
  @IsInt() graceMinutes: number;
  @IsArray()
  @ArrayMaxSize(LATENESS_BANDS_MAX)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => BandDto)
  bands: BandDto[];
}

class EarlyLeaveDto {
  @IsArray()
  @ArrayMaxSize(LATENESS_BANDS_MAX)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => BandDto)
  bands: BandDto[];
}

class OvertimeBandDto implements OvertimeBand {
  /** Hours. */
  @IsNumber() from: number;
  @ValidateIf((_, v) => v !== null) @IsNumber() to: number | null;
  @IsNumber() days: number;
}

class OvertimeDto implements OvertimeRules {
  @IsBoolean() eligible: boolean;
  @IsInt() minMinutes: number;
  @IsArray()
  @ArrayMaxSize(OVERTIME_BANDS_MAX)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => OvertimeBandDto)
  bands: OvertimeBandDto[];
}

class ShiftDto {
  @IsString() start: string;
  @IsString() end: string;
  @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) weekdays: number[];
}

/** `PUT /hr/pay-rules`: the whole rule set; ranges are checked by `payRulesIssues`. */
export class PayRulesDto implements PayRules {
  @IsInt() dayDivisor: number;
  @IsNumber() absenceDayRate: number;
  @IsObject() @ValidateNested() @Type(() => OvertimeDto) overtime: OvertimeDto;
  @IsObject() @ValidateNested() @Type(() => LatenessDto) lateness: LatenessDto;
  @IsObject() @ValidateNested() @Type(() => EarlyLeaveDto) earlyLeave: EarlyLeaveDto;
  @IsObject() @ValidateNested() @Type(() => ShiftDto) shift: ShiftDto;
  @IsInt() doubleTapMinutes: number;
  @IsIn(repetitionWindows) repetitionWindow: RepetitionWindow;
}
