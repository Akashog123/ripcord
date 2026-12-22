import { afterEach, expect, it, vi } from 'vitest';
import { baselineOf, compare, measureBaseline } from '../src/rehearse/baseline.js';
import { compareChecks, type CheckResult, runChecks } from '../src/rehearse/checks.js';
import { runSuite } from '../src/rehearse/suite.js';
import { parseTarget } from '../src/target/target.js';
import type { Hub } from '../src/git/hub.js';
import { file, record } from './fixtures/results.js';
vi.mock('../src/rehearse/suite.js', async original => ({ ...await original<typeof import('../src/rehearse/suite.js')>(), runSuite: vi.fn() }));
vi.mock('../src/rehearse/checks.js', async original => ({ ...await original<typeof import('../src/rehearse/checks.js')>(), runChecks: vi.fn() }));
afterEach(() => vi.resetAllMocks());
const target = parseTarget({ repo: 'test/repo', source: ['src/**'], tests: ['test/**'], testFiles: ['**/*.mjs'],
  runTest: ['--test', '--test-timeout=1000', '--test-reporter={reporter}', '{file}'], sonarProject: 'test',
  checks: [{ name: 'red', args: ['red.mjs'] }, { name: 'green', args: ['green.mjs'] }] });
const check = (name: string, passed: boolean): CheckResult => ({ name, passed, output: passed ? '' : 'same failure', exitCode: passed ? 0 : 1, timedOut: false });
function options() {
  const folder = vi.fn(() => Promise.resolve('untouched-main'));
  const close = vi.fn();
  const hub = { folder, close } as unknown as Hub;
  return { hub, base: 'c'.repeat(40), root: 'root', nodeModules: 'deps/node_modules', target, folder, close };
}
it('measures all of main twice, retaining its own red and unstable tests', async () => {
  const stable = record('stable'), red = record('already red', 'fail');
  vi.mocked(runSuite).mockResolvedValueOnce({ files: [file([stable, red, record('flaky')])] })
    .mockResolvedValueOnce({ files: [file([stable, red, record('flaky', 'fail')])] });
  vi.mocked(runChecks).mockResolvedValue([check('red', false), check('green', true)]);
  const input = options();
  const baseline = await measureBaseline(input);
  expect(runSuite).toHaveBeenCalledTimes(2);
  expect(vi.mocked(runSuite).mock.calls.every(([call]) => call.files === undefined)).toBe(true);
  expect(baseline.knownRed.map(test => test.test.name)).toEqual(['already red']);
  expect(baseline.unstable.map(test => test.test.name)).toEqual(['flaky']);
  expect(baseline.redChecks).toEqual(['red']);
  expect(input.folder).toHaveBeenCalledWith(input.base, { root: input.root, label: 'baseline' });
  expect(input.close).toHaveBeenCalledTimes(2);
});
it('does not allow a formerly red test or check to break again after main fixed it', async () => {
  const today = { files: [file([record(), record('red')])] };
  vi.mocked(runSuite).mockResolvedValue(today);
  vi.mocked(runChecks).mockResolvedValue([check('red', true), check('green', true)]);
  const baseline = await measureBaseline(options());
  const old = baselineOf({ files: [file([record(), record('red', 'fail')])] }, { files: [file([record(), record('red', 'fail')])] }, [check('red', false), check('green', true)]);
  expect(compare({ files: old.files }, baseline).differences).toMatchObject([{ kind: 'fail', test: { name: 'red' } }]);
  expect(compareChecks(baseline.checks, old.checks).map(check => check.name)).toContain('red');
});
it('refuses a main baseline whose files do not complete', async () => {
  vi.mocked(runSuite).mockResolvedValue({ files: [file([], { state: 'hung' })] });
  vi.mocked(runChecks).mockResolvedValue([]);
  await expect(measureBaseline(options())).rejects.toThrow('Too many baseline files did not complete');
});
