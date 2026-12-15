// Run before Jest loads suites and before the integration runner opens a database.
const { existsSync } = require('node:fs');
const { homedir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

if (process.env.GITHUB_ACTIONS !== 'true') {
  const marker = join(homedir(), '.config', 'cottonil-erp', 'ci-only');
  const skip = spawnSync('git', ['config', '--local', '--bool', '--get', 'ci.skipUnitTests'], {
    cwd: __dirname,
    encoding: 'utf8',
  });
  if (existsSync(marker) || skip.stdout?.trim() === 'true') {
    throw new Error('Tests are CI-only on this machine. Run pnpm ci:local for static checks.');
  }
}
