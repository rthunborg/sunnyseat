import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';

const preload = path.resolve(process.cwd(), 'test/e2e/helpers/planner-clock-preload.cjs');
const safeEnv: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_OPTIONS: '',
  NODE_ENV: 'development',
  SUNNYSEAT_E2E: '1',
  SUNNYSEAT_E2E_PLANNER_CLOCK: '1',
  SUNNYSEAT_SUN_ENGINE: 'seed',
  SUNNYSEAT_VENUE_STORE: 'seed',
  NEXT_PUBLIC_SUPABASE_URL: '',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
};

function run(code: string, env: NodeJS.ProcessEnv = safeEnv) {
  return spawnSync(process.execPath, ['--require', preload, '-e', code], {
    env,
    encoding: 'utf8',
    timeout: 10_000,
  });
}

test('isolated Date shifts the epoch but preserves native arguments, methods and elapsed timers', () => {
  const child = run(`
    const assert = require('node:assert/strict');
    const { performance } = require('node:perf_hooks');
    const anchor = Date.parse('2027-06-15T10:00:00.000Z');
    const start = Date.now();
    assert(start >= anchor && start < anchor + 10_000);
    assert(Math.abs(new Date().getTime() - start) < 1000);
    assert.equal(new Date('2001-02-03T04:05:06.000Z').toISOString(), '2001-02-03T04:05:06.000Z');
    assert.equal(new Date(0).toISOString(), '1970-01-01T00:00:00.000Z');
    assert.equal(new Date(Date.UTC(2001, 1, 3, 4, 5, 6)).toISOString(), '2001-02-03T04:05:06.000Z');
    assert(Number.isNaN(new Date(undefined).getTime()));
    assert(new Date() instanceof Date);
    class DerivedDate extends Date {}
    assert(new DerivedDate(0) instanceof DerivedDate);
    assert.equal(new DerivedDate(0).toISOString(), '1970-01-01T00:00:00.000Z');
    assert.equal(typeof Date(), 'string');
    assert.match(Date('ignored'), /2027/);
    const monotonic = performance.now();
    setTimeout(() => {
      assert(Date.now() - start >= 10);
      assert(performance.now() - monotonic >= 10);
      console.log('elapsed timers and Date semantics passed');
    }, 30);
  `);
  expect(child.status, child.stderr).toBe(0);
  expect(child.stdout).toContain('elapsed timers and Date semantics passed');
}, 15_000);

const rejectedEnvs: Partial<NodeJS.ProcessEnv>[] = [
  { SUNNYSEAT_E2E_PLANNER_CLOCK: '' },
  { NODE_ENV: 'production' },
  { SUNNYSEAT_SUN_ENGINE: 'real' },
  { SUNNYSEAT_VENUE_STORE: 'supabase' },
  { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid' },
];

test.each(rejectedEnvs)('preload refuses a non-isolated server (%j)', (override) => {
  const child = run('console.log("unexpected start")', { ...safeEnv, ...override });
  expect(child.status).not.toBe(0);
  expect(child.stderr).toContain('Seasonal planner clock is development E2E seed-server only');
  expect(child.stdout).not.toContain('unexpected start');
});

test('actual server planner parser accepts the forced fixture and rejects winter dates with the preload', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sunnyseat-planner-clock-'));
  const bundle = path.join(dir, 'venue-planner.cjs');
  try {
    // Bundle only the actual parser and its imports. No server, customer data,
    // provider calls or product behavior changes are involved in this proof.
    const build = spawnSync(process.execPath, ['-e',
      `require('esbuild').buildSync({ entryPoints: ['lib/services/venue-planner.ts'], outfile: ${JSON.stringify(bundle)}, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' })`], {
      env: { ...process.env, NODE_OPTIONS: '' },
      encoding: 'utf8',
      timeout: 10_000,
    });
    expect(build.status, build.stderr).toBe(0);
    const child = run(`
      const assert = require('node:assert/strict');
      const { parseVenuePlannerParams } = require(${JSON.stringify(bundle)});
      const valid = parseVenuePlannerParams(new URLSearchParams('date=2027-06-17&time=13:00'));
      const winter = parseVenuePlannerParams(new URLSearchParams('date=2027-12-17&time=13:00'));
      assert.deepEqual(valid, { ok: true, selection: { date: '2027-06-17', time: '13:00', isFutureDate: true } });
      assert.deepEqual(winter, { ok: false, detail: 'Planner date must be within the current sun season' });
      console.log(JSON.stringify({ valid, winter }));
    `);
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout).toContain('"isFutureDate":true');
    expect(child.stdout).toContain('Planner date must be within the current sun season');
  } finally {
    rmSync(bundle, { force: true });
    rmdirSync(dir);
  }
}, 20_000);
