import { Type } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { trim } from '../employees/employee.dto';

/** `GET /hr/payroll/employees` — out-of-range values are refused, never clamped. */
export class LookupQuery {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(20) limit = 20;
  @ValidateIf((_, v) => v !== undefined) @trim() @IsString() @MaxLength(100) q?: string;
}
