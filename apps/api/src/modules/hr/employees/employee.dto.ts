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
import {
  hireAddressMax,
  hireMotherNameMax,
  maxScansPerHire,
  religions,
  type Hire,
  type Religion,
} from '@cottonil/shared';
export const trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
export class EmployeeDto implements Hire {
  // ID front, ID back and birth certificate: 0–3 scans (§2).
  @IsArray()
  @ArrayMaxSize(maxScansPerHire)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  scanIds: string[];
  @Equals(true) confirmed: true;
  @trim() @Matches(/\S/) @MaxLength(150) fullName: string;
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value.trim().replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
      : value,
  )
  // Typed IDs need 14 digits only; the check digit gates OCR suggestions, never manual entry (§2).
  @Matches(/^[0-9]{14}$/)
  nationalId: string;
  @Matches(/^\d{4}-\d\d-\d\d$/) @IsDateString({ strict: true }) birthDate: string;
  // Read from the documents and reviewed by HR (§2); each may be left out, null or empty.
  @ValidateIf((_, v) => v != null && v !== '')
  @trim()
  @IsString()
  @MaxLength(hireMotherNameMax)
  motherName: string | null = null;
  @ValidateIf((_, v) => v != null && v !== '')
  @trim()
  @IsString()
  @MaxLength(hireAddressMax)
  address: string | null = null;
  @ValidateIf((_, v) => v != null && v !== '')
  @IsIn(religions)
  religion: Religion | null = null;
  @ValidateIf((_, v) => v != null && v !== '')
  @Matches(/^\d{4}-\d\d-\d\d$/)
  @IsDateString({ strict: true })
  idExpiryDate: string | null = null;
  // A shown department from HR's list (§4); unknown or hidden is refused with 400.
  @IsUUID('4') departmentId: string;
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
