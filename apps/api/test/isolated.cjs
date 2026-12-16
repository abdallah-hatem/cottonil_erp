require('./test-policy.cjs');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');
const url = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname != '/cottonil')
  throw Error('Tests require the local Cottonil database');
const schema = 'test_' + randomUUID().replaceAll('-', '');
url.searchParams.set('schema', schema);
process.env.DATABASE_URL = url.href;
const db = new PrismaClient();
async function run() {
  try {
    execFileSync('prisma', ['migrate', 'deploy'], { stdio: 'inherit' });
    if (process.argv[2] === 'web') {
      process.env.DEMO_PASSWORD = randomUUID();
      execFileSync('pnpm', ['run', 'seed'], { stdio: 'inherit' });
      const args = ['--filter', 'web', 'exec', 'playwright', 'test'];
      if (process.env.SMOKE_PROJECT) args.push('--project=' + process.env.SMOKE_PROJECT);
      execFileSync('pnpm', args, { stdio: 'inherit' });
      return;
    }
    execFileSync('jest', ['--runInBand', '--testRegex', 'hr.e2e.ts$'], { stdio: 'inherit' });
  } finally {
    await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    await db.$disconnect();
  }
}
run().catch(() => {
  process.exitCode = 1;
});
