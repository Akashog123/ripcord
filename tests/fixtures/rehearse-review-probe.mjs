import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listChanges, changeTitle } from '../../src/changes/history.js';
import { Unavailable, Verdict } from '../../src/durable/errors.js';
import { baselineOf, compare } from '../../src/rehearse/baseline.js';
import { runChecks } from '../../src/rehearse/checks.js';
import { checkTests } from '../../src/rehearse/own-tests.js';
import { splitTests } from '../../src/rehearse/test-blocks.js';
import { traceOf } from '../../src/rehearse/trace.js';
import { undoTests } from '../../src/rehearse/undo-tests.js';
import { removedTests, suiteNumbers } from '../../src/rehearse/witness.js';
import { oldTest, ownTest, source, target, withFolder, withRepo } from './repo.js';
import { difference, file, record } from './results.js';

assert.deepEqual(splitTests("test('first', () => '😀');\ntest('second', () => {});\n").blocks.map(block => block.name), ['first', 'second']);
assert.equal(changeTitle('Merge commit from fork', 'Merge commit from fork\n\nfix: input validation\n\nCo-authored-by: Tester', null), 'fix: input validation');
const results = [record(), record('red', 'fail'), record('skip', 'skip')];
const suite = { files: [file(results)] };
assert.deepEqual(suiteNumbers(suite, baselineOf(suite, suite), [difference(record('works', 'fail'))]),
  { passed: 1, failed: 0, skipped: 1, knownRed: 1, same: 2, files: 1, durationMs: 0 });

await withRepo(async repo => {
  await assert.rejects(runChecks({ folder: repo.working, nodeModules: repo.working,
    target: { ...target, checks: [{ name: 'lint', args: ['missing-lint-entry.mjs'] }] } }),
  error => error instanceof Unavailable && error.message.startsWith('The check "lint" cannot start:'));
  const original = oldTest + "test('outer', async t => {\n  await t.test('old child', () => {});\n});\n";
  await repo.commit('older nesting', { 'test/a.mjs': original });
  const base = await repo.commit('nested regression', { 'src/a.mjs': source(2),
    'test/a.mjs': original.replace('\n});', "\n  await t.test('own child', () => {});\n});") });
  const change = await repo.change(base);
  const final = await repo.commit('undo nested regression', { 'src/a.mjs': source(1), 'test/a.mjs': original });
  const older = [record('old'), record('outer', 'pass', { line: 4 }), record('old child', 'pass', { parents: ['outer'], line: 5 })];
  const child = record('own child', 'pass', { parents: ['outer'], line: 6 });
  const run = { files: [file([...older, child])] };
  const baseline = baselineOf(run, run);
  const removed = await removedTests({ hub: repo.hub, base, final, change, baseline });
  assert.equal(removed.length, 1);
  assert.deepEqual(compare({ files: [file(older)] }, baseline, removed).differences, []);
  assert.deepEqual((await checkTests({ hub: repo.hub, base, after: final, change, baseline })).problems, []);
  const generated = baselineOf({ files: [file([record('generated')])] }, { files: [file([record('generated')])] });
  await assert.rejects(checkTests({ hub: repo.hub, base, after: final, change, baseline: generated }), Verdict);
});

await withRepo(async repo => {
  const guard = 'if (!user.isAdmin) throw Error();\n';
  const parent = await repo.commit('old guards', { 'src/a.mjs': source(1) + guard + guard });
  const base = await repo.commit('remove guards', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
  const change = await repo.change(base);
  const candidate = await repo.commit('incomplete restoration', { 'src/a.mjs': source(1) + guard });
  const trace = await traceOf({ hub: repo.hub, base, candidate, change, files: [], gitCommit: parent });
  assert.deepEqual(trace.notRestored, [{ file: 'src/a.mjs', line: 11, text: guard.trim() }]);
  const bad = await repo.commit('also damage older code', { 'src/a.mjs': source(1).replace('export const pad0 = 0;\n', '') + guard + guard,
    'src/extra.mjs': 'export const extra = 1;\n' });
  const damaged = await traceOf({ hub: repo.hub, base, candidate: bad, change, files: [], gitCommit: parent });
  assert.deepEqual(damaged.olderLost, [{ file: 'src/a.mjs', line: 2, text: 'export const pad0 = 0;' }]);
  assert.deepEqual(damaged.outside, ['src/extra.mjs']);
});

await withRepo(async repo => {
  const path = join(repo.working, 'test/data.bin');
  const original = Buffer.from([0, 255, 128, 65, 13, 10, 254]);
  await writeFile(path, original);
  await repo.commit('old binary');
  await writeFile(path, Buffer.from([0, 254, 129, 66, 13, 10, 255]));
  const commit = await repo.commit('change binary', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
  const change = await repo.change(commit);
  const restored = await undoTests({ hub: repo.hub, base: commit, change, root: join(repo.root, 'undo-tests'), target });
  await withFolder(repo, restored.commit, async folder => { assert.deepEqual(await readFile(join(folder.path, 'test/data.bin')), original); });
  await writeFile(path, Buffer.from([0, 253, 130, 67, 13, 10, 252]));
  const base = await repo.commit('later binary');
  await assert.rejects(undoTests({ hub: repo.hub, base, change, root: join(repo.root, 'undo-tests'), target }), Verdict);
});

await withRepo(async repo => {
  await repo.commit('Fix CVE-2020-8192', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
  const side = await repo.commit('finish regression');
  const base = await repo.commit('Merge pull request #77 from team/repair', {}, [repo.initial, side]);
  assert.equal((await listChanges({ hub: repo.hub, base, target })).changes[0]?.flaw, 'CVE-2020-8192');
  const large = await repo.commit('large patch (#105)', { 'src/a.mjs': source(3) + `// ${'x'.repeat(4_300_000)}\n`,
    'test/a.mjs': oldTest + ownTest + '// extra\n' });
  const surveyed = await listChanges({ hub: repo.hub, base: large, target });
  assert.equal(surveyed.excluded['too-large'], 1);
  assert.equal(surveyed.changes[0]?.commit, base);
});
console.log('Rehearsal review probes passed.');
