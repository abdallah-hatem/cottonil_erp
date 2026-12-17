// Proves the custom lint guards fail: each fixture must report exactly the expected count of the
// rule it targets. Run from apps/web (`pnpm lint:guards`, part of `pnpm lint`).
import { ESLint } from 'eslint';

const EXPECTATIONS = [
  { file: 'eslint-fixtures/money-input.bad.tsx', rule: 'cottonil-forms/money-input', count: 11 },
  { file: 'eslint-fixtures/money-input.good.tsx', rule: 'cottonil-forms/money-input', count: 0 },
];

const eslint = new ESLint();
let failed = false;
for (const { file, rule, count } of EXPECTATIONS) {
  const [result] = await eslint.lintFiles([file]);
  const hits = (result?.messages ?? []).filter((m) => m.ruleId === rule);
  const fatal = (result?.messages ?? []).filter((m) => m.fatal);
  if (fatal.length || hits.length !== count) {
    failed = true;
    console.error(`✗ ${file}: expected ${count} × ${rule}, got ${hits.length}`);
    for (const m of [...fatal, ...hits]) console.error(`  ${m.line}:${m.column} ${m.message}`);
  } else {
    console.log(`✓ ${file}: ${count} × ${rule}`);
  }
}
process.exit(failed ? 1 : 0);
