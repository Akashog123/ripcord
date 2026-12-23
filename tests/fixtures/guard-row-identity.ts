import assert from 'node:assert/strict';
import type { Change } from '../../src/changes/history.js';
import { baselineOf, compare } from '../../src/rehearse/baseline.js';
import { runSuite } from '../../src/rehearse/suite.js';
import { judge, removedTests, unwrappedBaseline } from '../../src/rehearse/witness.js';
import { oldTest, source, target, withFolder, withRepo, type Repo } from './repo.js';

const header = oldTest.replace('{ test }', '{ test, describe }') + "import { value } from '../src/a.mjs';\n";
const own = "test('own', () => { assert.equal(value, 2); });\n";
const block = (name: string, body: string): string => `test('${name}', async t => {\n${body}});\n`;
const suite = (name: string, body: string): string => `describe('${name}', () => {\n${body}});\n`;
const works = (name: string): string => block(name, '  assert.ok(value);\n');

async function measure(repo: Repo, commit: string) {
  const result = await withFolder(repo, commit, folder => runSuite({ folder, target }));
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0]?.state, 'complete');
  return result;
}

async function outcome(repo: Repo, change: Change, base: string, restored: string) {
  const final = await repo.commit('undo source and tests', { 'src/a.mjs': source(1), 'test/a.mjs': restored });
  const a = await repo.hub.compose({ base: final, take: [{ from: base, paths: ['test/a.mjs'] }],
    message: 'today tests on undone source', author: { name: 'Tester', email: 'test@localhost' } });
  const before = await measure(repo, base);
  assert.ok(before.files[0]?.tests.every(test => test.status === 'pass'));
  const after = await measure(repo, final);
  const baseline = baselineOf(before, before);
  const options = { hub: repo.hub, change, base, final, baseline };
  const bBaseline = await unwrappedBaseline({ ...options, suite: after });
  const removed = await removedTests({ ...options, baseline: bBaseline });
  const b = compare(after, bBaseline, removed);
  const judged = await judge({ ...options, bBaseline, b, a: compare(await measure(repo, a.commit), baseline, [], 'a') });
  return { b, judged, bBaseline };
}

export async function shiftedSuite(kind: 'own above' | 'later above' | 'deleted above'): Promise<void> {
  await withRepo(async repo => {
    const above = suite('above', works('above works'));
    const body = works('works');
    const original = header + (kind === 'deleted above' ? above : '') + suite('A', body);
    await repo.commit('older suites', { 'test/a.mjs': original });
    const changed = header + (kind === 'own above' ? above : '') + suite('B', body) + own;
    const commit = await repo.commit('rename A and alter preceding suites', { 'src/a.mjs': source(2), 'test/a.mjs': changed });
    const change = await repo.change(commit);
    const today = kind === 'later above' ? header + above + suite('B', body) + own : changed;
    const base = kind === 'later above' ? await repo.commit('later preceding suite', { 'test/a.mjs': today }) : commit;
    const restored = kind === 'later above' ? header + above + suite('A', body) : original;
    const result = await outcome(repo, change, base, restored);
    assert.deepEqual(result.b.differences, []);
    assert.equal(result.judged.verdict, 'exact');
    assert.deepEqual(result.bBaseline.files[0]?.tests.find(test => test.name === 'works')?.parents, ['A']);
  });
}

export async function unwrappedSuites(): Promise<void> {
  await withRepo(async repo => {
    const body = suite('s', works('x')) + suite('r', works('y'));
    await repo.commit('older sibling suites', { 'test/a.mjs': header + body });
    const indented = body.trimEnd().split('\n').map(row => '  ' + row).join('\n') + '\n';
    const commit = await repo.commit('wrap siblings', { 'src/a.mjs': source(2), 'test/a.mjs': header + suite('o', indented) + own });
    const result = await outcome(repo, await repo.change(commit), commit, header + body);
    assert.deepEqual(result.b.differences, []);
    assert.equal(result.judged.verdict, 'exact');
    assert.deepEqual(result.bBaseline.files[0]?.tests.find(test => test.name === 'x')?.parents, ['s']);
    assert.deepEqual(result.bBaseline.files[0].tests.find(test => test.name === 'y')?.parents, ['r']);
  });
}

export async function survivingChild(kind: 'skip' | 'conditional' | 'pass' | 'fail'): Promise<void> {
  await withRepo(async repo => {
    const padding = '  assert.ok(true);\n  assert.ok(value);\n  assert.equal(1, 1);\n';
    const outer = (name: string, value: number, child = ''): string => block(name, `  assert.equal(value, ${String(value)});\n` + padding + child);
    await repo.commit('older outer', { 'test/a.mjs': header + outer('outer', 1) });
    const prefix = kind === 'conditional' ? own : '';
    const commit = await repo.commit('rename and rewrite outer', { 'src/a.mjs': source(2),
      'test/a.mjs': header + prefix + outer('outer v2', 2) });
    const change = await repo.change(commit);
    const assertion = kind === 'fail' ? 'assert.equal(value, 2);' : 'assert.ok(value);';
    const skip = kind === 'skip' ? 'value === 1' : 'false';
    const child = kind === 'conditional'
      ? "  if (value === 2) await t.test('later child', () => { assert.ok(value); });\n"
      : `  await t.test('later child', { skip: ${skip} }, () => { ${assertion} });\n`;
    const later = kind === 'conditional' ? '' : works('later above');
    const base = await repo.commit('later preceding test and child', { 'test/a.mjs': header + later + prefix + outer('outer v2', 2, child) });
    const result = await outcome(repo, change, base, header + later + outer('outer', 1, child));
    const differences = result.b.differences.filter(entry => entry.test?.name === 'later child');
    assert.deepEqual(differences.map(entry => entry.kind), kind === 'pass' ? [] : [kind === 'conditional' ? 'missing' : kind]);
    assert.equal(result.judged.verdict, kind === 'pass' ? 'exact' : 'tangled');
    if (kind !== 'conditional') {
      assert.deepEqual(result.bBaseline.files[0]?.tests.find(test => test.name === 'later child')?.parents, ['outer']);
    }
  });
}

export async function removedHelperChildren(): Promise<void> {
  await withRepo(async repo => {
    const helper = "async function helper(t) {\n  await t.test('helper child', () => { assert.ok(value); });\n}\n";
    const original = header + helper;
    await repo.commit('older helper', { 'test/a.mjs': original });
    const commit = await repo.commit('add own caller', { 'src/a.mjs': source(2),
      'test/a.mjs': original + block('own caller', '  await helper(t);\n  assert.equal(value, 2);\n') });
    const result = await outcome(repo, await repo.change(commit), commit, original);
    assert.deepEqual(result.b.differences, []);
    assert.equal(result.judged.verdict, 'exact');
  });
}
