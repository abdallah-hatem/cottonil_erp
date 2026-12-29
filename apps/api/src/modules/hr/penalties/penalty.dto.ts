import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  PENALTY_DAYS_MAX,
  VIOLATION_LEVELS_MAX,
  penaltyActions,
  recordStatuses,
  type PenaltyAction,
  type PenaltyInput,
  type RecordStatus,
  type ViolationLevel,
} from '@cottonil/shared';
import { trim } from '../employees/employee.dto';
import { CreateListItemDto, UpdateListItemDto, present } from '../lists/list-item.dto';

const nullable = ValidateIf((_, v) => v !== null && v !== undefined);
const DATE = /^\d{4}-\d\d-\d\d$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

class LevelDto implements ViolationLevel {
  @IsInt() @Min(1) @Max(VIOLATION_LEVELS_MAX) level: number;
  @IsIn(penaltyActions) action: PenaltyAction;
  @nullable @IsNumber() @Min(0) @Max(PENALTY_DAYS_MAX) days: number | null = null;
}

const levels = () => (target: object, key: string) => {
  IsArray()(target, key);
  ArrayMinSize(1)(target, key);
  ArrayMaxSize(VIOLATION_LEVELS_MAX)(target, key);
  IsObject({ each: true })(target, key);
  ValidateNested({ each: true })(target, key);
  Type(() => LevelDto)(target, key);
};

/** `POST /hr/violations`: names, an optional note and the 1st…5th occurrence's action. */
export class CreateViolationDto extends CreateListItemDto {
  @nullable @trim() @IsString() @MaxLength(500) note?: string | null;
  @levels() levels: LevelDto[];
}

/** `PATCH /hr/violations/:id`: any of the fields; later penalties use the new levels. */
export class UpdateViolationDto extends UpdateListItemDto {
  @nullable @trim() @IsString() @MaxLength(500) note?: string | null;
  @present @levels() levels?: LevelDto[];
}

/** `POST /hr/penalties`: the level, action and days are worked out by the server. */
export class PenaltyDto implements PenaltyInput {
  @IsUUID() employeeId: string;
  @IsUUID() violationId: string;
  @Matches(DATE) @IsDateString({ strict: true }) date: string;
  @nullable @trim() @IsString() @MaxLength(500) note?: string | null;
}

/** `POST /hr/penalties/:id/cancel` and `/hr/incentives/:id/cancel`: why. */
export class CancelDto {
  @trim() @IsString() @Matches(/\S/) @MaxLength(500) reason: string;
}

/** `GET /hr/penalties` and `/hr/incentives`: a month's records, one page. */
export class RecordsQuery {
  @Matches(MONTH) month: string;
  @present @IsIn(recordStatuses) status?: RecordStatus;
  @present @IsUUID() employeeId?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 50;
}

/** `GET /hr/penalties/level`: what a penalty would be if recorded now. */
export class LevelQuery {
  @IsUUID() employeeId: string;
  @IsUUID() violationId: string;
  @Matches(DATE) @IsDateString({ strict: true }) date: string;
}
