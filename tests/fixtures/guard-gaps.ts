import assert from 'node:assert/strict';
import { checkTests } from '../../src/rehearse/own-tests.js';
import { traceOf } from '../../src/rehearse/trace.js';
import { addedRows } from '../../src/rehearse/trace-rows.js';
import { oldTest, ownTest, source, withRepo } from './repo.js';
import { errorCase, sharedCase } from './recount-case.js';

const older = '  assert.equal(reply.old, true);\n';
const own = '  assert.equal(reply.value, 2);\n';
const restored = '  assert.equal(reply.value, 1);\n';
const later = '  assert.equal(reply.fixed, true);\n';

export async function mixedGap(kind: string): Promise<void> {
  await withRepo(async repo => {
    const block = (body: string): string => oldTest + `test('mixed', () => {\n${body}});\n`;
    await repo.commit('older assertions', { 'test/a.mjs': block(older + restored) });
    const commit = await repo.commit('change assertion', { 'src/a.mjs': source(2), 'test/a.mjs': block(older + own) });
    const change = await repo.change(commit);
    const base = await repo.commit('later assertion', { 'test/a.mjs': block(older + own + later) });
    const edits: Record<string, string> = {
      comment: older + restored + '/*\n' + later + '*/\n',
      template: older + restored + '`\n' + later + '`\n',
      closure: older + restored + '(() => {\n' + later + '})\n',
      order: later + restored + older,
    };
    const after = await repo.commit('bad undo', { 'test/a.mjs': block(edits[kind] ?? '') });
    assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems.length > 0, kind);
  });
}

function helperUndo(kind: string): string {
  return kind === 'loop' ? older + restored + '  assert.ok(true);\n' + later : restored;
}

export async function outsideGap(kind: string): Promise<void> {
  await withRepo(async repo => {
    const text = (body: string): string => {
      if (kind === 'constant') return `const expected = 2;\n${body}` + oldTest;
      const declaration = kind === 'loop' ? "for (const name of ['generated']) test('generated', () => {\n" : 'function check(reply) {\n';
      return declaration + body + (kind === 'loop' ? '});\n' : '}\n') + oldTest;
    };
    const before = kind === 'constant' ? '' : older + restored;
    const changed = kind === 'constant' ? 'const own = true;\n' : older + own;
    const current = kind === 'constant' ? changed + 'const limit = 50;\n' : changed + later;
    const bad = kind === 'constant' ? 'const limit = 5000;\n' : helperUndo(kind);
    await repo.commit('older helper', { 'test/a.mjs': text(before) });
    const commit = await repo.commit('own helper edit', { 'src/a.mjs': source(2), 'test/a.mjs': text(changed) });
    const change = await repo.change(commit);
    const base = await repo.commit('later helper edit', { 'test/a.mjs': text(current) });
    const after = await repo.commit('bad helper undo', { 'test/a.mjs': text(bad) });
    assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems.length > 0, kind);
  });
}

export async function duplicateGap(keepOwn: boolean, keepLater: boolean): Promise<void> {
  await withRepo(async repo => {
    const text = (a: boolean, b: boolean): string => source(1)
      + `function a() {\n${a ? '  guard();\n' : ''}  first();\n}\n`
      + `function b() {\n${b ? '  guard();\n' : ''}  second();\n}\n`;
    const parent = await repo.commit('older functions', { 'src/a.mjs': text(false, false) });
    const commit = await repo.commit('own guard', { 'src/a.mjs': text(true, false), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const base = await repo.commit('later guard', { 'src/a.mjs': text(true, true) });
    const candidate = await repo.commit('undo guards', { 'src/a.mjs': text(keepOwn, keepLater) });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent });
    assert.equal(trace.left.filter(line => line.text.trim() === 'guard();').length, Number(keepOwn));
  });
}

export async function headerGap(): Promise<void> {
  const rows = addedRows('--- a/file\n+++ b/file\n@@ -4,2 +4,3 @@\n---counter\n-old()\n+++counter\n+next()\n+last()\n');
  assert.deepEqual([...rows.added], [4, 5, 6]);
  await withRepo(async repo => {
    const parent = await repo.commit('older counter', { 'src/a.mjs': source(1) + '--counter;\n' });
    const commit = await repo.commit('own increment', { 'src/a.mjs': source(2) + '++counter;\n', 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    await repo.commit('restore decrement', { 'src/a.mjs': source(2) + '--counter;\n' });
    const base = await repo.commit('later removes decrement', { 'src/a.mjs': source(2) });
    const candidate = await repo.commit('leave increment', { 'src/a.mjs': source(1) + '++counter;\n' });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent });
    assert.deepEqual(trace.left, [{ file: 'src/a.mjs', line: 10, text: '++counter;' }]);
    assert.deepEqual(trace.notRestored, []);
  });
}

export async function honestGap(kind: string): Promise<void> {
  await withRepo(async repo => {
    const test = kind === 'loop' ? "for (const name of ['generated']) test('generated', () => {\n" : "test('mixed', () => {\n";
    const declaration = kind === 'helper' ? 'function check(reply) {\n' : test;
    const block = (body: string): string => oldTest + declaration + body + (kind === 'helper' ? '}\n' : '});\n');
    const previous = older + '  (() => {\n' + restored + '  })\n';
    await repo.commit('older punctuation', { 'test/a.mjs': block(previous) });
    const commit = await repo.commit('remove wrapper', { 'src/a.mjs': source(2), 'test/a.mjs': block(older + own) });
    const change = await repo.change(commit);
    const base = await repo.commit('later assertion', { 'test/a.mjs': block(older + own + later) });
    const after = await repo.commit('restore wrapper', { 'test/a.mjs': block(previous + later) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after, change })).problems, []);
    const bad = await repo.commit('restore extra closing row', { 'test/a.mjs': block(previous + '  })\n' + later) });
    assert.ok((await checkTests({ hub: repo.hub, base, after: bad, change })).problems.length > 0);
  });
}

export async function exceptionsGap(): Promise<void> {
  await withRepo(async repo => {
    assert.deepEqual((await errorCase(repo)).checked.problems, []);
  });
  await withRepo(async repo => {
    assert.deepEqual((await sharedCase(repo, 't.plan(3);', 't.plan(4);', 't.plan(5);', 't.plan(4);')).problems, []);
  });
  await withRepo(async repo => {
    const block = (entries: string): string => oldTest + `test('list', () => {\n  const names = [\n${entries}  ];\n});\n`;
    await repo.commit('older list', { 'test/a.mjs': block("    'old'\n") });
    const commit = await repo.commit('own entry', { 'src/a.mjs': source(2), 'test/a.mjs': block("    'old',\n    'own'\n") });
    const change = await repo.change(commit);
    const base = await repo.commit('later entry', { 'test/a.mjs': block("    'old',\n    'later',\n    'own'\n") });
    const after = await repo.commit('undo entry', { 'test/a.mjs': block("    'old',\n    'later'\n") });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after, change })).problems, []);
  });
}

export async function additionGap(): Promise<void> {
  await withRepo(async repo => {
    const body = (rows: string): string => oldTest + `test('counter', () => {\n${rows}});\n`;
    await repo.commit('older counter', { 'test/a.mjs': body('++counter;\nold();\n') });
    const commit = await repo.commit('own counter', { 'src/a.mjs': source(2), 'test/a.mjs': body('--counter;\nown();\n') });
    const change = await repo.change(commit);
    const base = await repo.commit('later counter', { 'test/a.mjs': body('--counter;\nown();\nlater();\n') });
    const after = await repo.commit('edited undo', { 'test/a.mjs': body('--counter;\n++counter;\nold();\nlater();\n') });
    const checked = await checkTests({ hub: repo.hub, base, after, change });
    assert.deepEqual(checked.added.map(line => [line.line, line.text]), [[6, '++counter;'], [7, 'old();']]);
  });
}
