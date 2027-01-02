import { IsDateString, IsIn, IsInt, Matches, Max, Min, ValidateIf } from 'class-validator';
import {
  expiringDaysMax,
  expiringKinds,
  fileKinds,
  type DocumentSettings,
  type ExpiringKind,
  type FileKind,
} from '@cottonil/shared';

const nullable = ValidateIf((_, v) => v !== null);

export class FileDto {
  @IsIn(fileKinds) kind: FileKind;
}
/** When the ID card or the military certificate expires, or null when it does not say. */
export class ExpiryDto {
  @IsIn(expiringKinds) kind: ExpiringKind;
  @nullable
  @Matches(/^[1-9]\d{3}-\d\d-\d\d$/)
  @IsDateString({ strict: true })
  expiryDate: string | null;
}
export class DocumentSettingsDto implements DocumentSettings {
  @nullable @IsInt() @Min(1) @Max(expiringDaysMax) expiringDays: number | null;
}
