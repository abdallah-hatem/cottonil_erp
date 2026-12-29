import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { passwordMaxBytes } from '@cottonil/shared';
import { IsNewPassword } from './password';

export class EnterCompanyDto {
  @IsUUID() companyId!: string;
}

export class ChangePasswordDto {
  @IsString() @IsNotEmpty() @MaxLength(passwordMaxBytes) currentPassword!: string;
  @IsNewPassword() newPassword!: string;
}
