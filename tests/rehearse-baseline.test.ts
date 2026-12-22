import { expect, test } from 'vitest';
import { Verdict } from '../src/durable/errors.js';
import { baselineOf, compare, recountedBaseline } from '../src/rehearse/baseline.js';
import { testKey } from '../src/rehearse/events.js';
import { file, record } from './fixtures/results.js';

function stable(tests = [record()]): ReturnType<typeof baselineOf> {
  const suite = { files: [file(tests)] };
  return baselineOf(suite, suite);
}

const recount = [{ file: 'test/a.mjs', line: 1, old: 'const expectedErrors = 97;', new: 'const expectedErrors = 96;' }];

test.each(['pass', 'fail', 'skip', 'todo', 'unfinished'] as const)('A recounted title compares its %s state under the new name', status => {
  const baseline = stable([record('should expose 97 errors')]);
  const suite = { files: [file([record('should expose 96 errors', status)])] };
  const compared = compare(suite, recountedBaseline(suite, baseline, recount));
  expect(compared.differences).toMatchObject(status === 'pass' ? []
    : [{ kind: status === 'unfinished' ? 'fail' : status, test: { name: 'should expose 96 errors' } }]);
});

test('Recounting consumes a new test only once and preserves parents and file boundaries', () => {
  const baseline = stable([record('should expose 97 errors'), record('should expose 97 errors', 'pass', { occurrence: 2 }),
    record('should expose 97 errors', 'pass', { parents: ['other'], path: 'other > should expose 97 errors' })]);
  const suite = { files: [file([record('should expose 96 errors')])] };
  expect(compare(suite, recountedBaseline(suite, baseline, recount)).differences).toMatchObject([
    { kind: 'missing', test: { occurrence: 2 } }, { kind: 'missing', test: { parents: ['other'] } },
  ]);
  for (const lines of [[], recount.map(line => ({ ...line, file: 'test/other.mjs' })),
    [{ ...recount[0], file: 'test/a.mjs', line: 1, old: 'const count = 98;', new: 'const count = 96;' }]]) {
    expect(compare(suite, recountedBaseline(suite, baseline, lines)).differences).toHaveLength(3);
  }
});

test('A recounted duplicate can get a fresh occurrence number under its new name', () => {
  const baseline = stable([record('97 errors'), record('97 errors', 'pass', { occurrence: 2 })]);
  const suite = { files: [file([record('97 errors'), record('96 errors')])] };
  expect(compare(suite, recountedBaseline(suite, baseline, recount)).differences).toEqual([]);
});

test('Recounting does not accept extra numeric changes or an existing new name', () => {
  const baseline = stable([record('97 errors in 2 groups'), record('should expose 97 errors'), record('should expose 96 errors')]);
  const suite = { files: [file([record('96 errors in 1 groups'), record('should expose 96 errors')])] };
  expect(compare(suite, recountedBaseline(suite, baseline, recount)).differences).toMatchObject([
    { kind: 'missing', test: { name: '97 errors in 2 groups' } },
    { kind: 'missing', test: { name: 'should expose 97 errors' } },
  ]);
});

test('Recounted known red tests retain their old failure identity', () => {
  const baseline = stable([record(), record('97 errors', 'fail')]);
  const suite = { files: [file([record(), record('96 errors', 'fail')])] };
  expect(compare(suite, recountedBaseline(suite, baseline, recount)).differences).toEqual([]);
  const changed = { files: [file([record(), record('96 errors', 'fail', { errorName: 'TypeError' })])] };
  expect(compare(changed, recountedBaseline(changed, baseline, recount)).differences).toMatchObject([
    { kind: 'changed-failure', test: { name: '96 errors' } },
  ]);
});

test('Attributable failures survive a hung A file', () => {
  const baseline = stable([record('own'), record('hanging')]);
  const result = compare({ files: [file([record('own', 'fail'), record('hanging', 'unfinished')], { state: 'hung' })] }, baseline, [], 'a');
  expect(result.differences).toMatchObject([{ kind: 'file' }, { kind: 'fail', test: { name: 'own' } }, { kind: 'fail', test: { name: 'hanging' } }]);
});

test('A new did-not-exit note is a B file difference, but does not change A', () => {
  const before = file();
  const after = { ...before, note: 'did not exit' as const };
  const baseline = baselineOf({ files: [before] }, { files: [before] });
  expect(compare({ files: [after] }, baseline).differences).toEqual([{ file: 'test/a.mjs', key: null, test: null, kind: 'file' }]);
  expect(compare({ files: [after] }, baseline, [], 'a').differences).toEqual([]);
  expect(compare({ files: [after] }, baselineOf({ files: [after] }, { files: [after] })).differences).toEqual([]);
});

test('A known red test stays quiet when its failure is unchanged', () => {
  const tests = [record(), record('known', 'fail')];
  const baseline = stable(tests);
  expect(baseline.knownRed.map(entry => entry.test.name)).toEqual(['known']);
  expect(compare({ files: [file(tests)] }, baseline).differences).toEqual([]);
});

test('A newly red test is damage', () => {
  const result = compare({ files: [file([record('works', 'fail')])] }, stable());
  expect(result.differences).toMatchObject([{ kind: 'fail', test: { name: 'works' } }]);
});

test('A test that is gone is damage', () => {
  expect(compare({ files: [file([])] }, stable()).differences).toMatchObject([{ kind: 'missing' }]);
});

test('A new skip is damage', () => {
  expect(compare({ files: [file([record('works', 'skip')])] }, stable()).differences).toMatchObject([{ kind: 'skip' }]);
});

test('A new todo is damage', () => {
  expect(compare({ files: [file([record('works', 'todo')])] }, stable()).differences).toMatchObject([{ kind: 'todo' }]);
});

test('An unstable test is ignored', () => {
  const first = { files: [file([record(), record('flaky')])] };
  const second = { files: [file([record(), record('flaky', 'fail')])] };
  const result = compare(second, baselineOf(first, second));
  expect(result.differences).toEqual([]);
  expect(result.ignored.map(entry => entry.test.name)).toEqual(['flaky']);
});

test('A known red test that fails another way is damage', () => {
  const baseline = stable([record(), record('known', 'fail')]);
  const result = compare({ files: [file([record(), record('known', 'fail', { failureType: 'testTimeoutFailure' })])] }, baseline);
  expect(result.differences).toMatchObject([{ kind: 'changed-failure', test: { name: 'known' } }]);
});

test('A hung baseline file is excluded and named', () => {
  const complete = Array.from({ length: 19 }, (_, index) => file([record()], { file: `test/${String(index)}.mjs` }));
  const first = { files: [...complete, file([], { file: 'test/hang.mjs', state: 'hung' })] };
  const second = { files: [...complete, file([], { file: 'test/hang.mjs' })] };
  const baseline = baselineOf(first, second);
  expect(baseline.excluded).toEqual([{ file: 'test/hang.mjs', reason: 'hung/complete' }]);
  expect(baseline.files).toHaveLength(19);
});

test('Too many incomplete baseline files refuse the target', () => {
  expect(() => baselineOf({ files: [file([], { state: 'hung' })] }, { files: [file()] })).toThrow(Verdict);
});

test('A baseline without a stable passing test refuses the target', () => {
  const suite = { files: [file([record('known', 'fail')])] };
  expect(() => baselineOf(suite, suite)).toThrow(Verdict);
});

test('Removed tests of the change are not damage', () => {
  const baseline = stable();
  expect(compare({ files: [file([])] }, baseline, [`test/a.mjs:${testKey(record())}`]).differences).toEqual([]);
});

test('A removed test file of the change is not damage', () => {
  expect(compare({ files: [] }, stable(), ['test/a.mjs']).differences).toEqual([]);
});

test('Restored failing and unfinished tests and crashing files are new failures', () => {
  const suite = { files: [file([record(), record('restored', 'fail'), record('unfinished', 'unfinished')]),
    file([], { file: 'test/restored.mjs', state: 'crashed' })] };
  expect(compare(suite, stable()).differences).toMatchObject([
    { kind: 'new-failure', test: { name: 'restored' } },
    { kind: 'new-failure', test: { name: 'unfinished' } },
    { kind: 'new-failure', file: 'test/restored.mjs', test: null },
  ]);
});

test.each(['skip', 'todo'] as const)('A formerly %s test that fails is a difference', status => {
  const baseline = stable([record(), record('inactive', status)]);
  expect(compare({ files: [file([record(), record('inactive', 'fail')])] }, baseline).differences)
    .toMatchObject([{ kind: 'fail', test: { name: 'inactive' } }]);
});

test('Excluded files remain excluded even when an undo brings them back red', () => {
  const baseline = stable();
  baseline.excluded.push({ file: 'test/ignored.mjs', reason: 'crashed/complete' });
  expect(compare({ files: [file(), file([record('restored', 'fail')], { file: 'test/ignored.mjs', state: 'crashed' })] }, baseline)
    .differences).toEqual([]);
});

test.each([{ errorName: 'TypeError' }, { errorCode: 'ERR_OTHER' }])('Known red error identity changes: %j', error => {
  const baseline = stable([record(), record('red', 'fail', { errorName: 'Error', errorCode: 'ERR_OLD' })]);
  expect(compare({ files: [file([record(), record('red', 'fail', { errorName: 'Error', errorCode: 'ERR_OLD', ...error })])] }, baseline)
    .differences).toMatchObject([{ kind: 'changed-failure' }]);
});

test('Changing only a known red error message is not a new failure', () => {
  const baseline = stable([record(), record('red', 'fail', { message: 'old' })]);
  expect(compare({ files: [file([record(), record('red', 'fail', { message: 'new' })])] }, baseline).differences).toEqual([]);
});
