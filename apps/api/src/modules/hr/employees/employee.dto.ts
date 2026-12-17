import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import type { Hire } from '@cottonil/shared';
export const trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
export class EmployeeDto implements Hire {
  @IsArray() @ArrayMaxSize(2) @ArrayUnique() @IsUUID('4', { each: true }) scanIds: string[];
  @Equals(true) confirmed: true;
  @trim() @Matches(/\S/) @MaxLength(150) fullName: string;
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value.trim().replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
      : value,
  )
  @Matches(/^[0-9]{14}$/)
  nationalId: string;
  @Matches(/^\d{4}-\d\d-\d\d$/) @IsDateString({ strict: true }) birthDate: string;
  @trim() @Matches(/\S/) @MaxLength(100) department: string;
  @trim() @Matches(/\S/) @MaxLength(100) jobTitle: string;
  @Matches(/^\d{4}-\d\d-\d\d$/) @IsDateString({ strict: true }) startDate: string;
}
export class EmployeeQuery {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 20;
  @ValidateIf((_, v) => v !== undefined) @trim() @IsString() @MaxLength(100) q?: string;
  @IsIn(['name', 'startDate']) sort: 'name' | 'startDate' = 'name';
  @IsIn(['asc', 'desc']) order: 'asc' | 'desc' = 'asc';
}
