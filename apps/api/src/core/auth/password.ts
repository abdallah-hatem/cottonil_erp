import { hash } from 'bcryptjs';
import { registerDecorator, type ValidationOptions } from 'class-validator';
import { passwordMaxBytes, passwordMin } from '@cottonil/shared';

/** bcrypt reads 72 bytes and ignores the rest, so a longer password would be a shorter one. */
export const fitsBcrypt = (password: string) => Buffer.byteLength(password) <= passwordMaxBytes;

export const hashPassword = (password: string) => hash(password, 12);

/** A password being set (§5): long enough, and no longer than bcrypt reads. Never trimmed. */
export const IsNewPassword = (options?: ValidationOptions) => (target: object, property: string) =>
  registerDecorator({
    name: 'isNewPassword',
    target: target.constructor,
    propertyName: property,
    options,
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' &&
        value.trim() !== '' &&
        [...value].length >= passwordMin &&
        fitsBcrypt(value),
      defaultMessage: () =>
        `$property must have at least ${passwordMin} characters and ${passwordMaxBytes} bytes at most`,
    },
  });
