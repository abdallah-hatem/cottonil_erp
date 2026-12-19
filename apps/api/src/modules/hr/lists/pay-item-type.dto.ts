import { IsIn, IsInt, Max, Min, ValidateIf } from 'class-validator';
import {
  payItemKinds,
  payLineAmountMax,
  type PayItemKind,
  type PayItemTypeInput,
  type PayItemTypeUpdate,
} from '@cottonil/shared';
import { CreateListItemDto, ListItemsQuery, UpdateListItemDto, present } from './list-item.dto';

/** A default amount: integer piastres from 0 to the preview's line limit, or `null` for none. */
const amountOrNull = ValidateIf((_, value) => value !== undefined && value !== null);

/** `POST /hr/payroll/item-types` (§4): the names, the kind, and an optional default amount. */
export class CreatePayItemTypeDto extends CreateListItemDto implements PayItemTypeInput {
  @IsIn(payItemKinds) kind: PayItemKind;
  @amountOrNull @IsInt() @Min(0) @Max(payLineAmountMax) defaultAmount?: number | null;
}

/**
 * `PATCH /hr/payroll/item-types/:id`: names, position, hide / show and the default amount (`null`
 * clears it). `kind` is accepted only so it can be refused with its own code: it never changes.
 */
export class UpdatePayItemTypeDto extends UpdateListItemDto implements PayItemTypeUpdate {
  @amountOrNull @IsInt() @Min(0) @Max(payLineAmountMax) defaultAmount?: number | null;
  @present @IsIn(payItemKinds) kind?: PayItemKind;
}

/** `GET`: as any list, optionally only one kind (the preview's pickers). */
export class PayItemTypesQuery extends ListItemsQuery {
  @present @IsIn(payItemKinds) kind?: PayItemKind;
}
