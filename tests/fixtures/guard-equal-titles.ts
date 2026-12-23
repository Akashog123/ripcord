import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Change } from '../../src/changes/history.js';
import { baselineOf, compare } from '../../src/rehearse/baseline.js';
import { testKey } from '../../src/rehearse/events.js';
import { runSuite } from '../../src/rehearse/suite.js';
import { undoTests } from '../../src/rehearse/undo-tests.js';
import { judge, removedTests, unwrappedBaseline } from '../../src/rehearse/witness.js';
import { oldTest, source, target, withFolder, withRepo, type Repo } from './repo.js';

const header = oldTest.replace('{ test }', '{ test, describe }') + "import { value } from '../src/a.mjs';\n";
const suite = (name: string, body: string): string => `describe('${name}', () => {\n${body}});\n`;
const test = (name: string, assertion: string): string => `  test('${name}', () => {\n    ${assertion}\n  });\n`;
const keep = test('keep', 'assert.ok(value);');
const own = test('own', 'assert.equal(value, 2);');

async function measure(repo: Repo, commit: string) {
  const result = await withFolder(repo, commit, folder => runSuite({ folder, target }));
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0]?.state, 'complete');
  return result;
}

async function evaluate(repo: Repo, change: Change, base: string) {
  const undone = await undoTests({ hub: repo.hub, base, change, target, root: join(repo.root, 'undo') });
  assert.deepEqual(undone.conflicts, []);
  const final = await repo.hub.compose({ base: undone.commit, take: [{ from: change.parent, paths: change.files.source }],
    message: 'undo source', author: { name: 'Tester', email: 'test@localhost' } });
  const a = await repo.hub.compose({ base: final.commit, take: [{ from: base, paths: ['test/a.mjs'] }],
    message: 'today tests on undone source', author: { name: 'Tester', email: 'test@localhost' } });
  const before = await measure(repo, base);
  assert.ok(before.files[0]?.tests.every(entry => entry.status === 'pass'));
  const after = await measure(repo, final.commit);
  const baseline = baselineOf(before, before);
  const options = { hub: repo.hub, change, base, final: final.commit, baseline };
  const bBaseline = await unwrappedBaseline({ ...options, suite: after });
  const removed = await removedTests({ ...options, baseline: bBaseline });
  const b = compare(after, bBaseline, removed);
  const judged = await judge({ ...options, bBaseline, b, a: compare(await measure(repo, a.commit), baseline, [], 'a') });
  const keys = bBaseline.files.flatMap(file => file.tests.map(testKey));
  assert.equal(new Set(keys).size, keys.length);
  return { before, after, bBaseline, b, judged, options };
}

export async function equalTitles(kind: 'restored title' | 'existing key', skip: boolean): Promise<void> {
  await withRepo(async repo => {
    const originalName = kind === 'restored title' ? 'X' : 'A';
    const name = kind === 'restored title' ? 'works' : 'x';
    const older = test(name, 'assert.ok(value);');
    await repo.commit('older suite', { 'test/a.mjs': header + suite(originalName, older + keep) });
    const changedBody = kind === 'restored title' ? test('own two', 'assert.equal(value, 2);') : older;
    const changed = header + own + suite('B', changedBody + keep);
    const commit = await repo.commit('rename suite and replace coverage', { 'src/a.mjs': source(2), 'test/a.mjs': changed });
    const change = await repo.change(commit);
    const later = `  test('${name}', { skip: ${skip ? 'value === 1' : 'false'} }, () => { assert.ok(value); });\n`;
    const today = kind === 'restored title'
      ? header + own + suite('B', changedBody + keep + later)
      : changed + suite('A', later);
    const base = await repo.commit('later equal title', { 'test/a.mjs': today });
    const result = await evaluate(repo, change, base);
    assert.deepEqual(result.b.differences.map(entry => entry.kind), skip ? ['skip'] : []);
    assert.equal(result.judged.verdict, skip ? 'tangled' : 'exact');
    const laterParent = kind === 'restored title' ? 'B' : 'A';
    const baselineLater = result.before.files[0]?.tests.find(entry => entry.name === name && entry.parents[0] === laterParent);
    assert.ok(baselineLater);
    const aliased = result.bBaseline.files[0]?.tests.find(entry => entry.line === baselineLater.line && entry.name === name);
    assert.ok(aliased);
    assert.deepEqual(aliased.parents, [originalName]);
    assert.equal(aliased.occurrence, 2);
    if (kind === 'existing key') {
      const partial = { files: result.after.files.map(file => ({ ...file,
        tests: file.tests.filter(entry => entry.name !== name || entry.occurrence !== 2) })) };
      const baseline = await unwrappedBaseline({ ...result.options, suite: partial });
      const keys = baseline.files.flatMap(file => file.tests.map(testKey));
      assert.equal(new Set(keys).size, keys.length);
      assert.deepEqual(compare(partial, baseline, await removedTests({ ...result.options, baseline })).differences
        .map(entry => entry.kind), ['missing']);
    }
  });
}

export async function equalTitleLoop(): Promise<void> {
  await withRepo(async repo => {
    const loop = "  for (const name of ['same', 'other', 'same']) test(name, () => { assert.ok(value); });\n";
    await repo.commit('older one-row loop', { 'test/a.mjs': header + suite('A', loop + keep) });
    const commit = await repo.commit('rename loop suite', { 'src/a.mjs': source(2),
      'test/a.mjs': header + own + suite('B', loop + keep) });
    const result = await evaluate(repo, await repo.change(commit), commit);
    assert.deepEqual(result.b.differences, []);
    assert.equal(result.judged.verdict, 'exact');
    const repeated = result.bBaseline.files[0]?.tests.filter(entry => entry.name === 'same');
    assert.ok(repeated);
    assert.deepEqual(repeated.map(entry => entry.parents), [['A'], ['A']]);
    assert.deepEqual(repeated.map(entry => entry.occurrence), [1, 2]);
    assert.equal(repeated[0]?.line, repeated[1]?.line);
  });
}
