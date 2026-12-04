const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const app = join(__dirname, '..');
const out = mkdtempSync(join(tmpdir(), 'mesto-mobile-unit-'));
function run(args, env = process.env) {
  const child = spawnSync(process.execPath, args, { cwd: app, env, stdio: 'inherit' });
  if (child.error) throw child.error;
  return child.status ?? 1;
}
try {
  const tsc = require.resolve('typescript/bin/tsc');
  let status = run([tsc, '-p', 'tsconfig.unit.json', '--outDir', out]);
  if (!status) status = run(['--test', 'tests/spots.test.cjs', 'tests/map-navigation.test.cjs', 'tests/theme.test.cjs'], { ...process.env, MESTO_TEST_BUILD: out });
  process.exitCode = status;
} finally { rmSync(out, { recursive: true, force: true }); }
