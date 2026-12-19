import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { listNameMax, type ListItemInput, type ListItemUpdate } from '@cottonil/shared';
import { trim } from '../employees/employee.dto';

export const present = ValidateIf((_, value) => value !== undefined);

/** `POST` on a managed list (§4): both names, trimmed, required, ≤ 100 characters. */
export class CreateListItemDto implements ListItemInput {
  @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameEn: string;
  @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameAr: string;
  /** Without it the item goes last. */
  @present @IsInt() @Min(0) @Max(1000000) sortOrder?: number;
}

/**
 * `PATCH :id`: any of the names and the position, and `isActive` (hide / show — never delete). Each
 * field present is checked as on create; `null` is refused (`@IsOptional` would let it through).
 * Hand-written rather than `PartialType`: the repo does not ship `@nestjs/mapped-types`.
 */
export class UpdateListItemDto implements ListItemUpdate {
  @present @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameEn?: string;
  @present @trim() @IsString() @Matches(/\S/) @MaxLength(listNameMax) nameAr?: string;
  @present @IsInt() @Min(0) @Max(1000000) sortOrder?: number;
  @present @IsBoolean() isActive?: boolean;
}

const flag = Transform(({ value }) =>
  value === 'true' ? true : value === 'false' ? false : value,
);

/**
 * `GET`: the whole ordered list (a form's choices) — or, with `page`, `limit` or `q`, one page with
 * `meta` (the list's own screen, a server-searched picker). `includeHidden=true` adds hidden items.
 */
export class ListItemsQuery {
  @present @flag @IsBoolean() includeHidden?: boolean;
  @present @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page?: number;
  @present @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @present @trim() @IsString() @MaxLength(100) q?: string;
}

/** True when the caller asked for a page rather than the whole list. */
export function wantsPage(query: ListItemsQuery): boolean {
  return query.page !== undefined || query.limit !== undefined || query.q !== undefined;
}
