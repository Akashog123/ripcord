import assert from 'node:assert/strict';
import { checkTests } from '../../src/rehearse/own-tests.js';
import { diffLines } from '../../src/rehearse/trace-files.js';
import { traceOf } from '../../src/rehearse/trace.js';
import { oldTest, ownTest, source, withRepo } from './repo.js';
const assertion = '  assert.ok(older);\n';
const later = '  assert.ok(later);\n';
const block = (name: string, body: string): string => oldTest + `test('${name}', () => {\n${body}});\n`;

export async function bracesPlace(kind: string): Promise<void> {
  await withRepo(async repo => {
    const text = (body: string): string => kind === 'test' ? block('mixed', body) : `function helper() {\n${body}}\n` + oldTest;
    await repo.commit('older body', { 'test/a.mjs': text(assertion) });
    const own = '  if (active) {\n    assert.ok(active);\n  }\n';
    const commit = await repo.commit('add condition', { 'src/a.mjs': source(2), 'test/a.mjs': text(assertion + own) });
    const change = await repo.change(commit);
    const base = await repo.commit('later assertion', { 'test/a.mjs': text(assertion + own + later) });
    const after = await repo.commit('hide later assertion', { 'test/a.mjs': text(assertion + own.replace('  }\n', '') + later + '  }\n') });
    assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems.length > 0);
    const honest = await repo.commit('remove whole condition', { 'test/a.mjs': text(assertion + later) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: honest, change })).problems, []);
  });
}

export async function returnPlace(): Promise<void> {
  await withRepo(async repo => {
    const condition = '  if (active) {\n    return;\n  }\n';
    const empty = '  if (active) {\n  }\n';
    await repo.commit('conditional return', { 'test/a.mjs': block('mixed', condition + assertion) });
    const commit = await repo.commit('remove return', { 'src/a.mjs': source(2), 'test/a.mjs': block('mixed', empty + assertion) });
    const change = await repo.change(commit);
    const base = await repo.commit('later assertion', { 'test/a.mjs': block('mixed', empty + assertion + later) });
    const after = await repo.commit('unconditional return', { 'test/a.mjs': block('mixed', empty + '  return;\n' + assertion + later) });
    assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems.length > 0);
    const honest = await repo.commit('restore conditional return', { 'test/a.mjs': block('mixed', condition + assertion + later) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: honest, change })).problems, []);
  });
}

export async function renamePlace(rename: string): Promise<void> {
  await withRepo(async repo => {
    const previous = '  assert.equal(value, 1);\n';
    const owned = '  assert.equal(value, 2);\n';
    await repo.commit('older named test', { 'test/a.mjs': block('before', previous) });
    const name = rename === 'change' ? 'after' : 'before';
    const commit = await repo.commit('edit named test', { 'src/a.mjs': source(2), 'test/a.mjs': block(name, owned) });
    const change = await repo.change(commit);
    const base = await repo.commit('later edit and name', { 'test/a.mjs': block('after', owned + later) });
    const restored = rename === 'change' ? 'before' : 'after';
    for (const body of ['  return;\n', previous]) {
      const after = await repo.commit('lose later assertion', { 'test/a.mjs': block(restored, body) });
      assert.ok((await checkTests({ hub: repo.hub, base, after, change })).problems.length > 0);
    }
    const after = await repo.commit('honest rename undo', { 'test/a.mjs': block(restored, previous + later) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after, change })).problems, []);
    if (rename === 'change') {
      const missing = await repo.commit('drop renamed test', { 'test/a.mjs': oldTest });
      assert.ok((await checkTests({ hub: repo.hub, base, after: missing, change })).problems
        .includes('test/a.mjs: test "before" existed before this change and may not disappear.'));
    }
  });
}

export async function creditPlace(): Promise<void> {
  await withRepo(async repo => {
    const text = (a: boolean, b: boolean): string => source(1)
      + `function a() {\n${a ? '  guard();\n' : ''}  first();\n}\n`
      + `function b() {\n${b ? '  guard();\n' : ''}  second();\n}\n`;
    const parent = await repo.commit('guard in A', { 'src/a.mjs': text(true, false) });
    const commit = await repo.commit('move guard to B', { 'src/a.mjs': text(false, true), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const base = await repo.commit('later guard in A', { 'src/a.mjs': text(true, true) });
    const candidate = await repo.commit('leave guard in B', { 'test/a.mjs': oldTest });
    assert.deepEqual((await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent })).left,
      [{ file: 'src/a.mjs', line: 15, text: '  guard();' }]);
  });
}

export async function headerPlaces(): Promise<void> {
  await withRepo(async repo => {
    const git = await repo.commit('control rows', { 'src/a.mjs': source(1) + '--old;\nold();\n' });
    const ours = await repo.commit('candidate rows', { 'src/a.mjs': source(1) + '++new;\nnext();\n' });
    assert.deepEqual(await diffLines(repo.hub, git, ours, ['src/a.mjs']), [
      { file: 'src/a.mjs', line: 10, text: '--old;', side: 'git' },
      { file: 'src/a.mjs', line: 11, text: 'old();', side: 'git' },
      { file: 'src/a.mjs', line: 10, text: '++new;', side: 'ours' },
      { file: 'src/a.mjs', line: 11, text: 'next();', side: 'ours' },
    ]);
  });
}
