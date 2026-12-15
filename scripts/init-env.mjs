import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const path = 'apps/api/.env';
if (!existsSync(path))
  writeFileSync(
    path,
    readFileSync(path + '.example', 'utf8')
      .replaceAll('replace_with_random_hex', randomBytes(24).toString('hex'))
      .replace('replace_with_distinct_random_password', randomBytes(18).toString('base64url')),
    { mode: 0o600, flag: 'wx' },
  );
