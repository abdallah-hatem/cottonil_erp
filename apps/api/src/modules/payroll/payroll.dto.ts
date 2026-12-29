import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { payLineAmountMax, type PayrollAdjustmentInput } from '@cottonil/shared';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** `POST /payroll/runs/:month/adjustments`: a one-off line of a shown pay item type. */
export class AdjustmentDto implements PayrollAdjustmentInput {
  @IsUUID() employeeId: string;
  @IsUUID() typeId: string;
  @IsInt() @Min(1) @Max(payLineAmountMax) amount: number;
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @trim()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

/** `GET /payroll/runs?year=`. */
export class YearQuery {
  @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year: number;
}

/** `POST /accounting/payroll/:month/return`: why it goes back. */
export class ReturnDto {
  @trim() @IsString() @Matches(/\S/) @MaxLength(500) reason: string;
}
