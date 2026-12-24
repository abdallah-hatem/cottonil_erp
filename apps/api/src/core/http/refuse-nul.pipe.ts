import { ArgumentMetadata, HttpException, Injectable, PipeTransform } from '@nestjs/common';

/** Whether any text in `input`, a key or a value at any depth, holds a NUL character. */
export function holdsNul(input: unknown): boolean {
  // A list of what is left to read rather than recursion: a body may nest thousands deep.
  const left = [input];
  while (left.length) {
    const value = left.pop();
    if (typeof value === 'string') {
      if (value.includes('\0')) return true;
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, item] of Object.entries(value)) left.push(key, item);
    }
  }
  return false;
}

/** PostgreSQL text cannot hold a NUL, so a body, query or path with one is refused with 400. */
@Injectable()
export class RefuseNulPipe implements PipeTransform {
  transform(value: unknown, { type }: ArgumentMetadata) {
    // `custom` is what the app itself passes in (the signed-in actor, an uploaded file).
    if (type !== 'custom' && holdsNul(value)) throw new HttpException('INVALID_INPUT', 400);
    return value;
  }
}
