import { expect, test } from 'vitest';
import { baselineOf, compare } from '../src/rehearse/baseline.js';
import { judge } from '../src/rehearse/witness.js';
import { commitLabel, refusalDescription } from '../src/pipeline/refusals.js';
import { file, record } from './fixtures/results.js';
import { oldTest, withChange } from './fixtures/repo.js';

function comparison(status: 'pass' | 'fail', state: 'complete' | 'hung' = 'complete') {
  const passing = { files: [file([record('later', 'pass', { line: 5 })])] };
  const baseline = baselineOf(passing, passing);
  return compare({ files: [file([record('later', status, { line: 5 })], { state, note: 'did not exit' })] }, baseline);
}

test('A complete B file that does not exit is explained by its newly failing tests', () => {
  expect(comparison('fail').differences).toMatchObject([{ kind: 'fail', test: { name: 'later' } }]);
  expect(comparison('fail').differences).toHaveLength(1);
});

test('A B file with no newly failing test still has unexplained process damage', () => {
  expect(comparison('pass').differences).toEqual([{ file: 'test/a.mjs', key: null, test: null, kind: 'file' }]);
  expect(comparison('fail', 'hung').differences).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'file' })]));
  const passing = { files: [file([record(), record('red', 'fail')])] };
  const baseline = baselineOf(passing, passing);
  const files = [file(passing.files[0]?.tests, { note: 'did not exit' })];
  expect(compare({ files }, baseline).differences).toMatchObject([{ kind: 'file' }]);
});

test.each(['skip', 'todo', 'missing', 'changed-failure', 'new-failure'] as const)('A %s difference does not explain a complete file that did not exit', kind => {
  const before = kind === 'changed-failure' ? record('later', 'fail') : record('later');
  const passing = { files: [file([record(), before])] };
  const baseline = baselineOf(passing, passing);
  let tests = [record(), record('later', 'fail', { errorName: 'TypeError' })];
  if (kind === 'skip' || kind === 'todo') tests = [record(), record('later', kind)];
  if (kind === 'missing') tests = [record()];
  if (kind === 'new-failure') tests = [record(), before, record('new', 'fail')];
  const result = compare({ files: [file(tests, { note: 'did not exit' })] }, baseline);
  expect(result.differences.map(entry => entry.kind)).toEqual(['file', kind]);
});

test('A later failing test explains a complete file that did not exit and names its commit', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('Add the later feature test', {
      'test/a.mjs': oldTest + "test('own', () => {});\ntest('later', () => { throw Error('later'); });\n",
    });
    const passing = { files: [file([record('later', 'pass', { line: 5 })])] };
    const baseline = baselineOf(passing, passing);
    const result = await judge({ baseline, a: { differences: [], ignored: [] }, b: comparison('fail'),
      hub: repo.hub, base, change });
    expect(result.verdict).toBe('tangled');
    expect(result.damage).toMatchObject([{ age: 'later', commit: base, title: 'Add the later feature test' }]);
    expect(result.damage).toHaveLength(1);
  });
});

test.each([
  ['#5768 later fix', '#5768'],
  ['#5768', '#5768'],
  ['Later fix (#1234)', '#1234'],
  ['Merge pull request #1234 from owner/fix', '#1234'],
  ['Later #5768 fix', 'aaaaaaaaaa'],
  ['#5768x later fix', 'aaaaaaaaaa'],
  ['Later fix', 'aaaaaaaaaa'],
])('Names refusal evidence from %s as %s', (title, expected) => {
  expect(commitLabel('a'.repeat(40), title)).toBe(expected);
});

test('Suite descriptions count only damage with a test and name the first such test', () => {
  const damage = [{ kind: 'file', file: 'test/reply-error.test.js', test: { name: 'not a broken test' }, age: 'older' },
    { test: { name: 'later test' }, title: 'Later fix (#1234)' },
    { test: { name: 'another test' }, title: 'Later fix (#1234)' }];
  expect(refusalDescription('suite', { witness: { verdict: 'damaged', damage } }))
    .toBe('broke 2 tests of #1234, "later test"');
});

test('Suite descriptions explain file-only damage and count additional files', () => {
  const row = { kind: 'file', file: 'test/reply-error.test.js', test: null };
  expect(refusalDescription('suite', { witness: { verdict: 'unclear', damage: [row] } }))
    .toBe('the test file test/reply-error.test.js did not end as it does today');
  expect(refusalDescription('suite', { damage: [row, row, { kind: 'file', file: 'test/b.js' }, { kind: 'file', file: 'test/c.js' }] }))
    .toBe('the test file test/reply-error.test.js did not end as it does today (and 2 more)');
});
