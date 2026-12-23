import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Change } from '../../src/changes/history.js';
import { baselineOf, compare } from '../../src/rehearse/baseline.js';
import { testKey } from '../../src/rehearse/events.js';
import { checkTests } from '../../src/rehearse/own-tests.js';
import { undoTests } from '../../src/rehearse/undo-tests.js';
import { removedTests, unwrappedBaseline } from '../../src/rehearse/witness.js';
import { oldTest, source, target, withRepo, type Repo } from './repo.js';
import { file, record } from './results.js';

const block = (name: string, body: string): string => `test('${name}', async t => {\n${body}});\n`;

async function exactUndo(repo: Repo, change: Change): Promise<void> {
  const undo = await undoTests({ hub: repo.hub, base: change.commit, change, target, root: join(repo.root, 'exact') });
  assert.deepEqual(undo.conflicts, []);
  assert.deepEqual((await checkTests({ hub: repo.hub, base: change.commit, after: undo.commit, change })).problems, []);
}

export async function deletedBesideEdit(place: 'before' | 'after' | 'comment'): Promise<void> {
  await withRepo(async repo => {
    const deleted = block('deleted', '  older(1);\n');
    const parent = place === 'before' ? 'const limit = 1;\n' + deleted : deleted + 'const limit = 1;\n';
    await repo.commit('older coverage and constant', { 'test/a.mjs': oldTest + parent });
    const changed = place === 'comment' ? '// replaced coverage\n' : 'const limit = 2;\n';
    const commit = await repo.commit('replace constant and delete test', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + changed });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const today = place === 'comment' ? '// reworded by later author\n' : 'const limit = 3;\n';
    const base = await repo.commit('later replacement', { 'test/a.mjs': oldTest + today });
    const bad = await repo.commit('leave older test missing', { 'test/a.mjs': oldTest + today + '\n' });
    const problems = (await checkTests({ hub: repo.hub, base, after: bad, change })).problems;
    assert.ok(problems.some(problem => problem.includes('stood here before this change and was not put back.')));
    assert.ok(problems.some(problem => problem.includes('test "deleted" existed before this change')));
    const restored = place === 'before' ? today + deleted : deleted + today;
    const right = await repo.commit('restore deleted test', { 'test/a.mjs': oldTest + restored });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: right, change })).problems, []);
  });
}

export async function ownedDepthShift(kind: 'win' | 'platform' | 'describe'): Promise<void> {
  await withRepo(async repo => {
    const parent = block('value', '  older(1);\n  keep();\n');
    const condition = kind === 'platform' ? "process.platform === 'aix'" : 'win';
    const nested = (row: string, more: string): string => block('value', `  if (${condition}) {\n    ${row}\n${more}    keep();\n  }\n`);
    await repo.commit('older assertion and neighbour', { 'test/a.mjs': oldTest + parent });
    const changed = nested('newer(2);', '');
    const commit = await repo.commit('add condition around both rows', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + changed });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const wrap = (text: string): string => kind === 'describe' ? `describe('later', () => {\n${text}});\n` : text;
    const base = await repo.commit('later row and surroundings', { 'test/a.mjs': oldTest + wrap(nested('newer(2);', '    more();\n')) });
    const bad = await repo.commit('restore assertion inside owned condition', { 'test/a.mjs': oldTest + wrap(nested('older(1);', '    more();\n')) });
    assert.ok((await checkTests({ hub: repo.hub, base, after: bad, change })).problems
      .some(problem => problem.includes('now stands inside a block or comment')));
    const right = await repo.commit('remove owned condition', { 'test/a.mjs': oldTest + wrap(block('value', '  older(1);\n  more();\n  keep();\n')) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: right, change })).problems, []);
  });
}

export async function conditionalOwnCredit(): Promise<void> {
  await withRepo(async repo => {
    const parent = block('older', '  t.assert.ok(x);\n  keep();\n');
    const copy = block('copy', '  if (enabled) {\n    t.assert.ok(x);\n  }\n');
    const changed = block('older', '  t.assert.ok(y);\n  keep();\n') + copy;
    await repo.commit('older assertion', { 'test/a.mjs': oldTest + parent });
    const commit = await repo.commit('rewrite assertion and add conditional copy', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + changed });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const later = (assertion: string): string => `test('older', async (t) => {\n  t.assert.ok(${assertion});\n  more();\n} /* later */);\n` + copy;
    const base = await repo.commit('rewrite surrounding parent rows', { 'test/a.mjs': oldTest + later('y') });
    const bad = await repo.commit('retain only conditional copy', { 'test/a.mjs': oldTest + later('y') + '\n' });
    assert.ok((await checkTests({ hub: repo.hub, base, after: bad, change })).problems
      .includes('test/a.mjs: "t.assert.ok(x);" stood here before this change and was not put back.'));
    const right = await repo.commit('restore unconditional assertion', { 'test/a.mjs': oldTest + later('x') });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: right, change })).problems, []);
  });
}

export async function commaOwnCredit(): Promise<void> {
  await withRepo(async repo => {
    const arrays = (first: string, second: string): string => oldTest + `const first = [\n${first}];\nconst second = [\n${second}];\n`;
    const row = '  { a: 1 }';
    await repo.commit('older table row', { 'test/a.mjs': arrays(row + '\n', '  { b: 2 }\n') });
    const commit = await repo.commit('move table row', { 'src/a.mjs': source(2), 'test/a.mjs': arrays('', '  { b: 2 },\n' + row + '\n') });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const second = '  { b: 2 },\n' + row + ',\n  { c: 3 }\n';
    const base = await repo.commit('later comma and row', { 'test/a.mjs': arrays('', second) });
    const bad = await repo.commit('leave row in the wrong array', { 'test/a.mjs': arrays('', second) + '\n' });
    assert.ok((await checkTests({ hub: repo.hub, base, after: bad, change })).problems
      .some(problem => problem.includes('stood here before this change and was not put back.')));
    const right = await repo.commit('restore row to original array', { 'test/a.mjs': arrays(row + '\n', second) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: right, change })).problems, []);
  });
}

export async function loopSuiteAliases(): Promise<void> {
  await withRepo(async repo => {
    const loop = "for (const name of ['one', 'two']) {\n  test(name, () => {});\n}\n";
    await repo.commit('older dynamic titles', { 'test/a.mjs': oldTest + loop });
    const commit = await repo.commit('wrap dynamic tests', { 'src/a.mjs': source(2),
      'test/a.mjs': oldTest + "describe('suite', () => {\n" + loop + '});\n' });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const final = await repo.commit('unwrap dynamic tests', { 'test/a.mjs': oldTest + loop });
    const tests = ['one', 'two'].map(name => record(name, 'pass', { parents: ['suite'], path: `suite > ${name}`, line: 6 }));
    const before = { files: [file([record('old'), ...tests])] };
    const baseline = baselineOf(before, before);
    const options = { hub: repo.hub, base: commit, final, change, baseline };
    assert.deepEqual(await removedTests(options), []);
    for (const status of ['pass', 'skip', 'fail'] as const) {
      const suite = { files: [file([record('old'), record('one', status, { line: 5 }), record('two', 'pass', { line: 5 })])] };
      const renamed = await unwrappedBaseline({ ...options, suite });
      assert.deepEqual(compare(suite, renamed).differences.map(entry => entry.kind), status === 'pass' ? [] : [status]);
      assert.deepEqual(renamed.files[0]?.tests[1]?.parents, []);
    }
    const missing = { files: [file([record('old'), record('one', 'pass', { line: 5 })])] };
    const renamed = await unwrappedBaseline({ ...options, suite: missing });
    assert.deepEqual(compare(missing, renamed).differences.map(entry => entry.kind), ['missing']);
    const redTests = [record('old'), record('one', 'fail', { parents: ['suite'], path: 'suite > one', line: 6 })];
    const red = { files: [file(redTests)] };
    const failing = { files: [file([record('old'), record('one', 'fail', { line: 5 })])] };
    const knownRed = await unwrappedBaseline({ ...options, baseline: baselineOf(red, red), suite: failing });
    assert.deepEqual(compare(failing, knownRed).differences, []);
  });
}

export async function removedHelperSubtests(): Promise<void> {
  await withRepo(async repo => {
    const helper = "async function helper(t) {\n  await t.test('child', () => {});\n}\n";
    await repo.commit('older helper', { 'test/a.mjs': oldTest + helper });
    const commit = await repo.commit('introduce parent calling helper', { 'src/a.mjs': source(2),
      'test/a.mjs': oldTest + helper + block('own', '  await helper(t);\n') });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const final = await repo.commit('remove own parent but keep helper', { 'test/a.mjs': oldTest + helper });
    const own = record('own', 'pass', { line: 7 });
    const child = record('child', 'pass', { parents: ['own'], path: 'own > child', line: 5 });
    const before = { files: [file([record('old'), own, child])] };
    const baseline = baselineOf(before, before);
    const removed = await removedTests({ hub: repo.hub, base: commit, final, change, baseline });
    assert.deepEqual(removed, [own, child].map(test => `test/a.mjs:${testKey(test)}`));
    assert.deepEqual(compare({ files: [file([record('old')])] }, baseline, removed).differences, []);
    const retained = await removedTests({ hub: repo.hub, base: commit, final: commit, change, baseline });
    assert.deepEqual(retained, []);
  });
}

export async function laterDeletedOuter(): Promise<void> {
  await withRepo(async repo => {
    const child = "  await t.test('child', () => { older(1); });\n";
    await repo.commit('older outer and child', { 'test/a.mjs': oldTest + block('outer', child + '  keep();\n') });
    const commit = await repo.commit('delete child only', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + block('outer', '  keep();\n') });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const base = await repo.commit('later author deletes outer', { 'test/a.mjs': oldTest });
    const after = await repo.commit('leave both deleted', { 'test/a.mjs': oldTest + '\n' });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after, change })).problems, []);
  });
}
