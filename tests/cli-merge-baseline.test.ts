import { afterEach, expect, it, vi } from 'vitest';
import { baselineOf, compare } from '../src/rehearse/baseline.js';
import { compareChecks, type CheckResult } from '../src/rehearse/checks.js';
import { runSuite } from '../src/rehearse/suite.js';
import { runChecks } from '../src/rehearse/checks.js';
import { refreshMergeBaseline } from '../src/cli/merge-baseline.js';
import { parseTarget } from '../src/target/target.js';
import { file, record } from './fixtures/results.js';
vi.mock('../src/rehearse/suite.js', async original => ({ ...await original<typeof import('../src/rehearse/suite.js')>(), runSuite: vi.fn() }));
vi.mock('../src/rehearse/checks.js', async original => ({ ...await original<typeof import('../src/rehearse/checks.js')>(), runChecks: vi.fn() }));
afterEach(() => vi.resetAllMocks());
const target = parseTarget({ repo: 'test/repo', source: ['src/**'], tests: ['test/**'], testFiles: ['**/*.mjs'],
  runTest: ['--test', '--test-timeout=1000', '--test-reporter={reporter}', '{file}'], sonarProject: 'test',
  checks: [{ name: 'red', args: ['red.mjs'] }, { name: 'green', args: ['green.mjs'] }] });
const check = (name: string, passed: boolean): CheckResult => ({ name, passed, output: passed ? '' : 'same failure', exitCode: passed ? 0 : 1, timedOut: false });
function before() {
  const suite = { files: [file([record(), record('red', 'fail')]), file([record()], { file: 'test/green.mjs' })] };
  return baselineOf(suite, suite, [check('red', false), check('green', true)]);
}
it('rechecks only known red files and checks, and catches a failure restored by the merge', async () => {
  const baseline = before();
  vi.mocked(runSuite).mockResolvedValue({ files: [file([record(), record('red')])] });
  vi.mocked(runChecks).mockResolvedValue([check('red', true)]);
  const refreshed = await refreshMergeBaseline(baseline, { folder: 'untouched-main', nodeModules: 'deps/node_modules', target });
  expect(vi.mocked(runSuite).mock.calls[0]?.[0]).toMatchObject({ folder: 'untouched-main', files: ['test/a.mjs'] });
  expect(vi.mocked(runChecks).mock.calls[0]?.[0].target.checks.map(check => check.name)).toEqual(['red']);
  expect(refreshed.knownRed).toEqual([]);
  expect(refreshed.redChecks).toEqual([]);
  expect(compare({ files: baseline.files }, refreshed).differences).toMatchObject([{ kind: 'fail', test: { name: 'red' } }]);
  expect(compareChecks(refreshed.checks, baseline.checks).map(check => check.name)).toEqual(['red']);
  expect(baseline.knownRed).toHaveLength(1);
});
it('keeps an unchanged known failure and does not measure another full baseline', async () => {
  const baseline = before();
  vi.mocked(runSuite).mockResolvedValue({ files: [baseline.files[0] ?? file()] });
  vi.mocked(runChecks).mockResolvedValue([check('red', false)]);
  const refreshed = await refreshMergeBaseline(baseline, { folder: 'main', nodeModules: 'deps/node_modules', target });
  expect(refreshed).toEqual(baseline);
  expect(runSuite).toHaveBeenCalledOnce();
  expect(runChecks).toHaveBeenCalledOnce();
});
it('refuses an incomplete recheck and avoids all rechecks without known failures', async () => {
  vi.mocked(runSuite).mockResolvedValue({ files: [file([], { state: 'hung' })] });
  await expect(refreshMergeBaseline(before(), { folder: 'main', nodeModules: 'deps/node_modules', target })).rejects.toThrow('could not be checked');
  vi.clearAllMocks();
  const clean = baselineOf({ files: [file()] }, { files: [file()] });
  expect(await refreshMergeBaseline(clean, { folder: 'main', nodeModules: 'deps/node_modules', target })).toEqual(clean);
  expect(runSuite).not.toHaveBeenCalled();
  expect(runChecks).not.toHaveBeenCalled();
});
