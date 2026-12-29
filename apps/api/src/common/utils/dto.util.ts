import { Transform } from 'class-transformer';
import { ValidateIf } from 'class-validator';

/** Text without the spaces around it; anything else is left for the validators to refuse. */
export const trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** A field that may be left out; `null` is still refused (`@IsOptional` would let it through). */
export const present = ValidateIf((_, value) => value !== undefined);
