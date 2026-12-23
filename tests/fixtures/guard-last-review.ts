import assert from 'node:assert/strict';
import { checkTests } from '../../src/rehearse/own-tests.js';
import { oldTest, source, withRepo } from './repo.js';

const block = (name: string, body: string): string => `test('${name}', async t => {\n${body}});\n`;
const older = '  older(1);\n';
const keep = '  keep();\n';
const added = block('later', '  later();\n');

export async function deletedTestCase(nested: boolean): Promise<void> {
  await withRepo(async repo => {
    const wrap = (text: string): string => nested ? block('outer', text.replaceAll('test(', 'await t.test(') + keep) : text;
    const deleted = block('old one', older);
    await repo.commit('older test', { 'test/a.mjs': oldTest + wrap(deleted) });
    const commit = await repo.commit('delete older test', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + wrap('') });
    const change = await repo.change(commit);
    const today = oldTest + wrap(added);
    const base = await repo.commit('later test at deletion', { 'test/a.mjs': today });
    for (const replacement of ['', block('old one', '')]) {
      const after = await repo.commit('omit deleted coverage', { 'test/a.mjs': oldTest + wrap(replacement + added) });
      const result = await checkTests({ hub: repo.hub, base, after, change });
      assert.ok(result.problems.some(problem => problem.includes('stood here before this change and was not put back.')));
      if (!replacement) assert.ok(result.problems.some(problem => problem.includes('test "old one" existed before this change')));
    }
    const after = await repo.commit('restore deleted coverage', { 'test/a.mjs': oldTest + wrap(deleted + added) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after, change })).problems, []);
  });
}

export async function laterDeletedTestCase(nested: boolean): Promise<void> {
  await withRepo(async repo => {
    const wrap = (text: string): string => nested ? block('outer', text.replaceAll('test(', 'await t.test(') + keep) : text;
    const before = block('value', older);
    const changed = block('value', '  newer(2);\n');
    const deleted = block('old one', '  oldAssertion();\n');
    await repo.commit('older tests', { 'test/a.mjs': oldTest + wrap(before + deleted) });
    const commit = await repo.commit('edit value and remove older assertion', {
      'src/a.mjs': source(2), 'test/a.mjs': oldTest + wrap(changed + block('old one', '')) });
    const change = await repo.change(commit);
    const base = await repo.commit('later author deletes test', { 'test/a.mjs': oldTest + wrap(changed + added) });
    const after = await repo.commit('restore value without deleted test', { 'test/a.mjs': oldTest + wrap(before + added) });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after, change })).problems, []);
  });
}

export type RestoredDepth = 'owned condition' | 'later condition' | 'comment' | 'string' | 'describe';

export async function restoredDepthCase(kind: RestoredDepth): Promise<void> {
  await withRepo(async repo => {
    const parent = block('value', older + keep);
    const condition = (body: string): string => `  if (win) {\n${body}  }\n`;
    const enclose = (body: string): string => {
      if (kind === 'comment') return `  /*\n${body}  */\n`;
      if (kind === 'string') return '  const text = `\n' + body + '  `;\n';
      return condition(body);
    };
    const changed = block('value', enclose('    newer(2);\n') + keep);
    await repo.commit('older assertion', { 'test/a.mjs': oldTest + parent });
    const commit = await repo.commit('replace assertion', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + changed });
    const change = await repo.change(commit);
    const wrap = (text: string): string => kind === 'describe' ? `describe('suite', () => {\n${text}});\n` : text;
    const today = kind === 'later condition'
      ? block('value', '  if (off) {\n' + condition('    newer(2);\n') + '  }\n' + keep) : wrap(changed);
    const base = await repo.commit('later surroundings', { 'test/a.mjs': oldTest + today + added });
    const restored = kind === 'describe' ? parent : block('value', enclose(older) + keep);
    const candidate = kind === 'later condition'
      ? block('value', '  if (off) {\n' + older + '  }\n' + keep) : wrap(restored);
    const after = await repo.commit('restore assertion', { 'test/a.mjs': oldTest + candidate + added });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    if (kind === 'describe') assert.deepEqual(result.problems, []);
    else assert.ok(result.problems.some(problem => problem.includes('now stands inside a block or comment that did not contain it.')));
    const honest = kind === 'later condition' ? block('value', older + '  if (off) {\n  }\n' + keep) : wrap(parent);
    const right = await repo.commit('restore without hiding the assertion', { 'test/a.mjs': oldTest + honest + added });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: right, change })).problems, []);
  });
}
