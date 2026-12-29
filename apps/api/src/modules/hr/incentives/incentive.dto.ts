import {
  IsDateString,
  IsIn,
  IsNumber,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  incentiveBases,
  incentiveTriggers,
  type IncentiveBasis,
  type IncentiveInput,
  type IncentiveTrigger,
} from '@cottonil/shared';
import { trim } from '../employees/employee.dto';
import { CreateListItemDto, UpdateListItemDto, present } from '../lists/list-item.dto';

const nullable = ValidateIf((_, v) => v !== null && v !== undefined);

/**
 * `POST /hr/incentive-types`: names, how it is worth (basis and value) and whether payroll grants
 * it by itself. The value is checked against the basis by `incentiveValueValid`.
 */
export class CreateIncentiveTypeDto extends CreateListItemDto {
  @IsIn(incentiveBases) basis: IncentiveBasis;
  @IsNumber() @Min(0) value: number;
  @IsIn(incentiveTriggers) trigger: IncentiveTrigger = 'MANUAL';
}

export class UpdateIncentiveTypeDto extends UpdateListItemDto {
  @present @IsIn(incentiveBases) basis?: IncentiveBasis;
  @present @IsNumber() @Min(0) value?: number;
  @present @IsIn(incentiveTriggers) trigger?: IncentiveTrigger;
}

/** `POST /hr/incentives`: the rule's basis and value are copied onto the record. */
export class IncentiveDto implements IncentiveInput {
  @IsUUID() employeeId: string;
  @IsUUID() typeId: string;
  @Matches(/^\d{4}-\d\d-\d\d$/) @IsDateString({ strict: true }) date: string;
  @nullable @trim() @IsString() @MaxLength(500) note?: string | null;
}
