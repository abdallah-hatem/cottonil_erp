import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  PENALTY_DAYS_MAX,
  VIOLATION_LEVELS_MAX,
  penaltyActions,
  type PenaltyAction,
  type ViolationLevel,
} from '@cottonil/shared';

class ScaleLevelDto implements ViolationLevel {
  @IsInt() @Min(1) @Max(VIOLATION_LEVELS_MAX) level: number;
  @IsIn(penaltyActions) action: PenaltyAction;
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  @Min(0)
  @Max(PENALTY_DAYS_MAX)
  days: number | null = null;
}

/** `PUT /hr/levels/:id/penalties/:violationId`: the level's own scale for that violation. */
export class ScaleDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(VIOLATION_LEVELS_MAX)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ScaleLevelDto)
  levels: ScaleLevelDto[];
}

/** `PUT /hr/levels/:id/incentives/:typeId`: the level's own value, in the rule's basis. */
export class IncentiveValueDto {
  @IsNumber() @Min(0) value: number;
}
