import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Check the gate alone, without starting another test runner or touching any real user settings.
it('allows an ordinary checkout and blocks an opted-in user before suite startup', () => {
  const home = mkdtempSync(join(tmpdir(), 'cottonil-policy-'));
  try {
    const policy = join(home, 'test-policy.cjs');
    copyFileSync(join(__dirname, '../test/test-policy.cjs'), policy);
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home };
    delete env.GITHUB_ACTIONS;
    const run = () => spawnSync(process.execPath, [policy], { env, cwd: home, encoding: 'utf8' });
    expect(run().status).toBe(0);
    const dir = join(home, '.config', 'cottonil-erp');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'ci-only'), '');
    const blocked = run();
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain('Tests are CI-only');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
