import { expect, test, vi } from 'vitest';
import { sameRefusal } from '../src/pipeline/refusals.js';
import type { AttemptFacts } from '../src/pipeline/tools.js';
import { Unavailable } from '../src/durable/errors.js';
import { runProcess } from '../src/process/run-process.js';
import { compareChecks, runChecks, type CheckResult } from '../src/rehearse/checks.js';
import { baselineOf } from '../src/rehearse/baseline.js';
import { file } from './fixtures/results.js';
import { target, withDirectory } from './fixtures/repo.js';

vi.mock('../src/process/run-process.js', async original => ({
  ...await original<typeof import('../src/process/run-process.js')>(), runProcess: vi.fn(),
}));
test.each([
  { stderr: "Error: Cannot find module 'lint.mjs'", exitCode: 1 },
  { stderr: '', exitCode: 127 },
  { stderr: "Error: Cannot find package 'eslint'", exitCode: 1 },
  { spawnError: new Error('ENOENT'), exitCode: null },
])('A check that never starts names the unavailable check: %j', async extra => {
  await withDirectory(async root => {
    vi.mocked(runProcess).mockResolvedValueOnce({ signal: null, stdout: '', stderr: '',
      timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 0, ...extra });
    await expect(runChecks({ folder: root, nodeModules: root, target: { ...target, checks: [{ name: 'lint', args: ['lint.mjs'] }] } }))
      .rejects.toThrow('The check "lint" cannot start:');
  });
});

test('A code diagnostic remains an allowed red baseline check and is named', () => {
  const suite = { files: [file()] };
  const red = check({ output: 'src/a.ts:1:2 error Invalid assignment' });
  expect(baselineOf(suite, suite, [red]).redChecks).toEqual(['lint']);
  expect(compareChecks([red], [red])).toEqual([]);
});

test.each([0, 1])('TS2307 is a code diagnostic, not a missing checker (exit %i)', async exitCode => {
  await withDirectory(async root => {
    vi.mocked(runProcess).mockResolvedValueOnce({ exitCode, signal: null, stdout: "src/a.ts(1,1): error TS2307: Cannot find module './gone.js'", stderr: '',
      timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 0 });
    const results = await runChecks({ folder: root, nodeModules: root, target: { ...target, checks: [{ name: 'typecheck', args: ['checker.mjs'] }] } });
    expect(results).toMatchObject([{ name: 'typecheck', passed: exitCode === 0, exitCode }]);
  });
});

test.each(["Error: Cannot find module './gone.js'", 'Error [ERR_MODULE_NOT_FOUND]: missing', "  code: 'MODULE_NOT_FOUND'"])('A check known to start on base can report loader diagnostics: %s', async output => {
  await withDirectory(async root => {
    vi.mocked(runProcess).mockResolvedValueOnce({ exitCode: 1, signal: null, stdout: output, stderr: '',
      timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 0 });
    const before = check({ passed: true, output: '', exitCode: 0 });
    const after = await runChecks({ folder: root, nodeModules: root, baselineChecks: [before], target: { ...target, checks: [{ name: 'lint', args: ['checker.mjs'] }] } });
    expect(compareChecks([before], after)).toMatchObject([{ name: 'lint', output }]);
  });
});

test('Repeated diagnostics, changed exits and capped output are not lost', () => {
  expect(compareChecks([check()], [check({ output: 'old diagnostic\nold diagnostic' })])).toMatchObject([{ output: 'old diagnostic' }]);
  expect(compareChecks([check()], [check({ exitCode: 2 })])).toMatchObject([{ exitCode: 2 }]);
  expect(() => compareChecks([check()], [check({ truncated: true })])).toThrow(Unavailable);
  expect(() => compareChecks([check({ truncated: true })], [check()])).toThrow(Unavailable);
});

const check = (extra: Partial<CheckResult> = {}): CheckResult => ({
  name: 'lint', passed: false, output: 'old diagnostic', exitCode: 1, timedOut: false, ...extra,
});

test.each([undefined, check({ passed: true, exitCode: 0 }), check()])('Refusal checks omit folders before truncation: %j', before => {
  const green = check({ passed: true, exitCode: 0 });
  const baseline = before ? [before] : [];
  const output = (folder: string, position: string) => folder + '\\src\\a.ts\n  ' + position + ' error New rule';
  const first = compareChecks(baseline, [check({ folder: 'C:\\first', output: output('C:\\first', '12:4') })]);
  const second = compareChecks(baseline, [check({ folder: 'C:/second', output: output('C:/second', '92:6') })]);
  expect(first[0]).not.toHaveProperty('folder');
  expect(first[0]?.output).not.toContain('first');
  expect(first[0]?.output).toContain('<folder>/src/a.ts');
  const attempt = (number: number, checks: CheckResult[]): AttemptFacts => ({ number, step: 'suite', result: 'failed',
    why: 'lint', minutes: 0, rewrite: null, final: null, evidence: { witness: { checks: checks.map(row => ({ ...row })), verdict: 'damaged' } } });
  expect(sameRefusal([attempt(1, first), attempt(2, second)])).toBe(true);
  const different = second.map(row => ({ ...row, output: row.output.replace('New rule', 'Other rule') }));
  expect(sameRefusal([attempt(1, first), attempt(2, different)])).toBe(false);
  const longFolder = 'C:/' + 'long'.repeat(600);
  expect(compareChecks([green], [check({ folder: longFolder, output: longFolder + '/src/a.ts:1:2 bad' })])[0]?.output)
    .toBe('<folder>/src/a.ts:1:2 bad');
});

test('A red baseline check still reports new diagnostics', () => {
  expect(compareChecks([check()], [check({ output: 'old diagnostic\nnew error' })]))
    .toMatchObject([{ passed: false, output: 'new error' }]);
});

test('Diagnostic positions, colours and disposable folders do not create differences', () => {
  const before = check({ folder: 'C:\\first', output: '\u001b[31mC:\\first\\src\\a.ts:12:4 old diagnostic\u001b[0m' });
  const after = check({ folder: 'C:\\second', output: 'C:\\second\\src\\a.ts:92:6 old diagnostic' });
  expect(compareChecks([before], [after])).toEqual([]);
  expect(compareChecks([check({ output: '  12:4 error old diagnostic' })],
    [check({ output: '  92:6 error old diagnostic' })])).toEqual([]);
});

test.each([{ timedOut: true }, { exitCode: null }])('Incomplete checks are unavailable on either side: %j', extra => {
  expect(() => compareChecks([check(extra)], [check()])).toThrow(Unavailable);
  expect(() => compareChecks([check()], [check(extra)])).toThrow(Unavailable);
});

test('A missing check is unavailable rather than silently ignored', () => {
  expect(() => compareChecks([check()], [])).toThrow(Unavailable);
});

test.each([{ timedOut: true }, { spawnError: new Error('could not start') }])('A check that cannot run is unavailable: %j', extra => {
  return withDirectory(async root => {
    vi.mocked(runProcess).mockResolvedValueOnce({ exitCode: null, signal: null, stdout: '', stderr: '',
      timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 0, ...extra });
    await expect(runChecks({ folder: root, nodeModules: root, target: { ...target, checks: [{ name: 'lint', args: ['check.mjs'] }] } }))
      .rejects.toThrow(Unavailable);
  });
});
