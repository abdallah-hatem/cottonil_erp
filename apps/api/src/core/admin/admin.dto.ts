import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  displayNameMax,
  grants,
  listNameMax,
  type CompanyInput,
  type Grant,
  type UserInput,
  type UserUpdate,
} from '@cottonil/shared';
import { present, trim } from '../../common/utils/dto.util';
import { IsNewPassword, normalizeEmail } from '../auth';

/** One page of a list, always: a group may have many companies and more users. */
export class PageQuery {
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page: number = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 20;
  @present @trim() @IsString() @MaxLength(100) q?: string;
}
export class UsersQuery extends PageQuery {
  @present @IsUUID() companyId?: string;
}

export class CreateCompanyDto implements CompanyInput {
  @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameEn: string;
  @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameAr: string;
}
export class UpdateCompanyDto implements Partial<CompanyInput> {
  @present @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameEn?: string;
  @present @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameAr?: string;
}

export class CreateUserDto implements UserInput {
  @IsUUID() companyId: string;
  @Transform(({ value }) => (typeof value === 'string' ? normalizeEmail(value) : value))
  @IsEmail()
  @MaxLength(254)
  email: string;
  @trim() @IsString() @Matches(/\S/) @MaxLength(displayNameMax) displayName: string;
  @IsArray() @ArrayUnique() @IsIn(grants, { each: true }) permissions: Grant[];
  @IsBoolean() superAdmin: boolean;
  @IsNewPassword() password: string;
}
/** Neither the email nor the company: both are fixed when the user is created. */
export class UpdateUserDto implements UserUpdate {
  @present @trim() @IsString() @Matches(/\S/) @MaxLength(displayNameMax) displayName?: string;
  @present @IsArray() @ArrayUnique() @IsIn(grants, { each: true }) permissions?: Grant[];
  @present @IsBoolean() superAdmin?: boolean;
  @present @IsBoolean() isActive?: boolean;
}
export class ResetPasswordDto {
  @IsNewPassword() password: string;
}
