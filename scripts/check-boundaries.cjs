// Run in CI, independently of the real dependency graph. All fixtures live in a
// unique module directory and are deleted before the regular suites start.
require('../apps/api/test/test-policy.cjs');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { join, relative } = require('node:path');
const root = join(__dirname, '..');
const api = join(root, 'apps/api');
const dir = mkdtempSync(join(api, 'src/modules/fixture-'));
function run(cwd, command, args, expectedExit) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedExit, result.stderr || result.stdout.slice(0, 500));
  return JSON.parse(result.stdout);
}
try {
  writeFileSync(
    join(dir, 'valid.ts'),
    "import { EmployeesService } from '../hr'; export { EmployeesService };",
  );
  writeFileSync(
    join(dir, 'illegal.service.ts'),
    [
      "import { EmployeesRepository } from '../hr/employees/employees.repository';",
      "import { DatabaseService } from '../../database/database.service';",
      "import { PrismaClient } from '@prisma/client';",
      "import './cycle';",
    ].join('\n'),
  );
  writeFileSync(join(dir, 'cycle.ts'), "import './illegal.service';");
  const lint = run(api, 'pnpm', ['exec', 'eslint', relative(api, dir), '--format', 'json'], 1);
  const messages = (suffix) => lint.find((file) => file.filePath.endsWith(suffix)).messages;
  assert.deepEqual(messages('valid.ts'), []);
  const errors = messages('illegal.service.ts');
  assert(
    errors.some((m) => m.ruleId === 'boundaries/dependencies'),
    JSON.stringify(errors),
  );
  assert.equal(
    errors.filter((m) => m.ruleId === '@typescript-eslint/no-restricted-imports').length,
    2,
  );
  const graph = run(
    root,
    'pnpm',
    [
      'exec',
      'depcruise',
      relative(root, dir),
      '--config',
      '.dependency-cruiser.cjs',
      '--ts-config',
      'tsconfig.depcruise-api.json',
      '--output-type',
      'json',
    ],
    0,
  );
  const violations = graph.summary.violations;
  assert(!violations.some((v) => v.from.endsWith('/valid.ts')));
  for (const name of [
    'modules-use-public-index',
    'repositories-own-database-access',
    'no-circular',
  ]) {
    assert(
      violations.some((v) => v.rule.name === name),
      JSON.stringify(violations),
    );
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
