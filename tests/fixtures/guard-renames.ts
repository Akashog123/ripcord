import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Change } from '../../src/changes/history.js';
import { baselineOf, compare } from '../../src/rehearse/baseline.js';
import { testKey } from '../../src/rehearse/events.js';
import { checkTests } from '../../src/rehearse/own-tests.js';
import type { SuiteResult } from '../../src/rehearse/suite.js';
import { declaredTests } from '../../src/rehearse/test-blocks.js';
import { undoTests } from '../../src/rehearse/undo-tests.js';
import { judge, removedTests, unwrappedBaseline } from '../../src/rehearse/witness.js';
import { oldTest, source, target, withRepo, type Repo } from './repo.js';
import { file, record } from './results.js';

const block = (name: string, body: string): string => `test('${name}', async t => {\n${body}});\n`;
const header = oldTest.replace('{ test }', '{ test, describe }') + "import { value } from '../src/a.mjs';\n";
const ownTest = "test('own', () => { assert.equal(value, 2); });\n";

function results(text: string, statuses: Record<string, 'pass' | 'fail' | 'skip'> = {}): SuiteResult {
  return { files: [file(declaredTests(text).filter(test => !test.suite).map(test => record(test.name, statuses[test.name] ?? 'pass', {
    parents: test.parents, path: [...test.parents, test.name].join(' > '), occurrence: test.occurrence,
    line: text.slice(0, test.start).split('\n').length,
  })))] };
}

async function exactUndo(repo: Repo, change: Change, base = change.commit): Promise<string> {
  const undo = await undoTests({ hub: repo.hub, base, change, target, root: join(repo.root, 'exact') });
  assert.deepEqual(undo.conflicts, []);
  assert.deepEqual((await checkTests({ hub: repo.hub, base, after: undo.commit, change })).problems, []);
  return undo.commit;
}

async function witness(repo: Repo, change: Change, base: string, final: string,
  before: SuiteResult, after: SuiteResult, aSuite: SuiteResult) {
  const baseline = baselineOf(before, before);
  const options = { hub: repo.hub, change, base, final, baseline };
  const bBaseline = await unwrappedBaseline({ ...options, suite: after });
  const removed = await removedTests({ ...options, baseline: bBaseline });
  const b = compare(after, bBaseline, removed);
  const judged = await judge({ ...options, bBaseline, a: compare(aSuite, baseline, [], 'a'), b });
  return { baseline, bBaseline, removed, b, judged };
}

export async function renamedAssertion(): Promise<void> {
  await withRepo(async repo => {
    const spacing = '  /* Keep title and assertion edits\n     in separate three-way merge regions. */\n\n';
    const older = block('value', spacing + '  assert.equal(value, 1);\n');
    const weak = block('value', spacing + '  assert.ok(value);\n');
    await repo.commit('older value test', { 'test/a.mjs': header + older });
    const commit = await repo.commit('weaken value and add own test', { 'src/a.mjs': source(2), 'test/a.mjs': header + weak + ownTest });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const renamed = weak.replace("'value'", "'value is set'");
    const base = await repo.commit('later title', { 'test/a.mjs': header + renamed + ownTest });
    const after = await repo.commit('drop own and leave weak assertion', { 'test/a.mjs': header + renamed });
    assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems
      .some(problem => problem.includes('"assert.equal(value, 1);" stood here before this change')));
    await exactUndo(repo, change, base);
  });
}

export async function renamedOuterDeletion(): Promise<void> {
  await withRepo(async repo => {
    const child = "  await t.test('child', () => { assert.ok(value); });\n";
    const body = '  assert.ok(true);\n  assert.ok(value);\n';
    await repo.commit('older subtest', { 'test/a.mjs': header + block('outer', body + child) });
    const commit = await repo.commit('delete subtest', { 'src/a.mjs': source(2), 'test/a.mjs': header + block('outer', body) });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const today = header + block('renamed outer', body);
    const base = await repo.commit('later outer title', { 'test/a.mjs': today });
    const after = await repo.commit('leave child missing', { 'test/a.mjs': today + '\n' });
    assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems
      .some(problem => problem.includes('stood here before this change and was not put back.')));
    await exactUndo(repo, change, base);
  });
}

export async function sameTitleDifferentParents(): Promise<void> {
  await withRepo(async repo => {
    const suite = (name: string, child: string): string => `describe('${name}', () => {\n${child}});\n`;
    const child = "  test('works', () => { assert.ok(value); });\n";
    await repo.commit('two older suites', { 'test/a.mjs': header + suite('A', child) + suite('B', child) });
    const changed = header + suite('A', '') + suite('B', child);
    const commit = await repo.commit('delete A child', { 'src/a.mjs': source(2), 'test/a.mjs': changed });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const today = header + suite('A', '') + suite('B', '');
    const base = await repo.commit('later author deletes B child', { 'test/a.mjs': today });
    const after = await repo.commit('leave both children missing', { 'test/a.mjs': today + '\n' });
    assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems
      .some(problem => problem.includes('stood here before this change and was not put back.')));
    await exactUndo(repo, change, base);
  });
}

export async function renamedOuterChildren(status: 'pass' | 'skip'): Promise<void> {
  await withRepo(async repo => {
    const body = '  const enabled = true;\n  assert.ok(enabled);\n  assert.ok(value);\n  assert.ok(true);\n';
    const skip = status === 'skip' ? 'value === 1' : 'value === 0';
    const child = `  await t.test('later child', { skip: ${skip} }, () => { assert.ok(value); });\n`;
    await repo.commit('older outer title', { 'test/a.mjs': header + block('outer', body) });
    const commit = await repo.commit('rename outer and add own test', { 'src/a.mjs': source(2),
      'test/a.mjs': header + ownTest + block('outer v2', body) });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const today = header + ownTest + block('outer v2', body + child);
    const base = await repo.commit('later conditional child', { 'test/a.mjs': today });
    const final = await exactUndo(repo, change, base);
    const restored = header + block('outer', body + child);
    const before = results(today);
    const raw = await removedTests({ hub: repo.hub, base, final, change, baseline: baselineOf(before, before) });
    const oldChild = before.files[0]?.tests.find(test => test.name === 'later child');
    assert.ok(oldChild);
    assert.ok(!raw.includes(`test/a.mjs:${testKey(oldChild)}`));
    const after = results(restored, { 'later child': status });
    const checked = await witness(repo, change, base, final, before, after, results(today, { own: 'fail', 'later child': status }));
    assert.deepEqual(checked.b.differences.map(entry => entry.kind), status === 'pass' ? [] : ['skip']);
    assert.equal(checked.judged.verdict, status === 'pass' ? 'exact' : 'tangled');
    assert.deepEqual(checked.bBaseline.files[0]?.tests.find(test => test.name === 'later child')?.parents, ['outer']);
  });
}

export async function renamedSuite(later: boolean, status: 'pass' | 'fail'): Promise<void> {
  await withRepo(async repo => {
    const assertion = status === 'fail' ? '  assert.equal(value, 2);\n' : '  assert.ok(value);\n';
    const body = block('works', (later ? '  assert.ok(value);\n' : assertion) + '  assert.ok(true);\n  assert.equal(1, 1);\n');
    const extra = later ? block('later', assertion) : '';
    const suite = (name: string, added: string): string => `describe('${name}', () => {\n${body}${added}});\n`;
    await repo.commit('older suite A', { 'test/a.mjs': header + suite('A', '') });
    const commit = await repo.commit('rename suite and add own test', { 'src/a.mjs': source(2), 'test/a.mjs': header + ownTest + suite('B', '') });
    const change = await repo.change(commit);
    await exactUndo(repo, change);
    const today = header + ownTest + suite('B', extra);
    const base = later ? await repo.commit('later test under renamed suite', { 'test/a.mjs': today }) : commit;
    const final = await exactUndo(repo, change, base);
    const restored = header + suite('A', extra);
    const damaged = later ? 'later' : 'works';
    const after = results(restored, { [damaged]: status });
    const checked = await witness(repo, change, base, final, results(today), after, results(today, { own: 'fail' }));
    assert.deepEqual(checked.b.differences.map(entry => entry.kind), status === 'pass' ? [] : ['fail']);
    const failedVerdict = later ? 'tangled' : 'damaged';
    assert.equal(checked.judged.verdict, status === 'pass' ? 'exact' : failedVerdict);
    assert.ok(checked.bBaseline.files[0]?.tests.filter(test => test.name !== 'old' && test.name !== 'own')
      .every(test => test.parents[0] === 'A'));
  });
}
