import { expect, test, vi } from 'vitest';
import { checkTests } from '../src/rehearse/own-tests.js';
import { blame } from '../src/rehearse/git-data.js';
import { preservesFile } from '../src/rehearse/test-preservation.js';
import { origin } from '../src/rehearse/git-data.js';
import { oldTest, source, withRepo } from './fixtures/repo.js';
import { errorCase, errorFile, ownError, sharedCase } from './fixtures/recount-case.js';

vi.setConfig({ testTimeout: 90_000 });

test.each([false, true])('An exact planned undo preserves counter evidence, with later work: %s', async later => {
  await withRepo(async repo => {
    await repo.commit('older count', { 'test/a.mjs': errorFile(95, false, false) });
    const commit = await repo.commit('own count', { 'src/a.mjs': source(2), 'test/a.mjs': errorFile(96, true, false) });
    const change = await repo.change(commit);
    const base = later ? await repo.commit('later disjoint test', { 'test/a.mjs': errorFile(96, true, true) }) : commit;
    const after = await repo.commit('exact count undo', { 'test/a.mjs': errorFile(95, false, later) });
    const checked = await checkTests({ hub: repo.hub, base, after, change });
    expect(checked.problems).toEqual([]);
    expect(checked.recounted).toEqual([{ file: 'test/a.mjs', line: 1,
      old: 'const expectedErrors = 96;', new: 'const expectedErrors = 95;' }]);
    const wrong = await repo.commit('wrong count undo', { 'test/a.mjs': errorFile(94, false, later) });
    const refused = await checkTests({ hub: repo.hub, base, after: wrong, change });
    expect(refused.problems.length).toBeGreaterThan(0);
    expect(refused.recounted).toEqual([]);
  });
});

test('A computed title does not prevent removing an introduced test and recounting a shared conflict line', async () => {
  await withRepo(async repo => {
    const result = await errorCase(repo);
    expect(result.plan[0]).toMatchObject({ action: 'edit' });
    expect(result.plan[0]?.content).toContain('<<<<<<<');
    expect(result.checked.problems).toEqual([]);
    expect(result.checked.recounted).toEqual([{ file: 'test/a.mjs', line: 1,
      old: 'const expectedErrors = 97;', new: 'const expectedErrors = 96;' }]);
  });
});

test.each([
  ['a later assertion in the conflict region', (text: string) => text.replace('assert.equal(2, 2)', 'assert.ok(true)')],
  ['a number on a line the change never wrote', (text: string) => text.replace('assert.equal(1, 1)', 'assert.equal(1, 0)')],
  ['a later neighbouring test', (text: string) => text.replace(/test\('later error'[\s\S]*$/u, '')],
] as const)('Still refuses %s', async (_label, edit) => {
  await withRepo(async repo => {
    const { checked } = await errorCase(repo, edit);
    expect(checked.problems.length).toBeGreaterThan(0);
  });
});

test('The entire introduced block belongs to the change even when blame slides its closing lines', async () => {
  await withRepo(async repo => {
    const older = oldTest + ownError.replace('own error', 'older error');
    await repo.commit('older block with common ending', { 'test/a.mjs': older });
    const commit = await repo.commit('insert own before older', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownError + older.slice(oldTest.length) });
    const change = await repo.change(commit);
    const base = await repo.commit('later changes own test', { 'test/a.mjs': (oldTest + ownError + older.slice(oldTest.length)).replace('const error =', 'const error = /* later */') });
    const origins = await blame(repo.hub, base, 'test/a.mjs');
    expect(origins.some(line => line.text.trim() === '});' && line.commit !== change.commit)).toBe(true);
    const after = await repo.commit('remove own block including blank', { 'test/a.mjs': older });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
  });
});

test('A shared plan count is recounted but a nonnumeric rewrite is refused', async () => {
  await withRepo(async repo => {
    const checked = await sharedCase(repo, 't.plan(3);', 't.plan(4);', 't.plan(5);', 't.plan(4);');
    expect(checked.problems).toEqual([]);
    expect(checked.recounted).toMatchObject([{ old: '  t.plan(5);', new: '  t.plan(4);' }]);
  });
  await withRepo(async repo => {
    expect((await sharedCase(repo, 't.plan(3);', 't.plan(4);', 't.plan(5);', 't.skip(4);')).problems.length).toBeGreaterThan(0);
  });
});

test('A shared list can lose only the entry the change inserted', async () => {
  const before = "const names = ['old'];";
  const own = "const names = ['old', 'own'];";
  const later = "const names = ['old', 'own', 'later'];";
  await withRepo(async repo => {
    const checked = await sharedCase(repo, before, own, later, "const names = ['old', 'later'];");
    expect(checked.problems).toEqual([]);
    expect(checked.recounted).toHaveLength(1);
  });
  await withRepo(async repo => {
    expect((await sharedCase(repo, before, own, later, own)).problems.length).toBeGreaterThan(0);
  });
});

test('Ambiguous computed names and loop declarations all use the whole-file rule', () => {
  const unique = 'test(`unique ${count}`, () => {});\n';
  const duplicate = 'test(`same ${count}`, () => {});\n';
  const loop = 'for (const count of counts) {\n  test(`loop ${count}`, () => {});\n}\n';
  const code = unique + duplicate + duplicate + loop;
  const rows = code.trimEnd().split('\n').map((text, index) => ({ text, line: index + 1,
    original: index + 1, commit: 'parent', title: '', time: 0 }));
  const data = { parent: rows, changed: rows, today: rows, own: new Set<string>() };
  expect(new Set(rows.map(origin)).size).toBe(rows.length);
  expect(preservesFile(code, code, data)).toBe(true);
  for (const removed of [unique, duplicate, loop]) expect(preservesFile(code, code.replace(removed, ''), data)).toBe(false);
});

test('A line outside Git conflict regions cannot be recounted', async () => {
  await withRepo(async repo => {
    await repo.commit('older count', { 'test/a.mjs': errorFile(95, false, false) });
    const commit = await repo.commit('own count', { 'src/a.mjs': source(2), 'test/a.mjs': errorFile(96, true, false) });
    const change = await repo.change(commit);
    const base = await repo.commit('later disjoint test', { 'test/a.mjs': errorFile(96, true, true) });
    const after = await repo.commit('wrong count', { 'test/a.mjs': errorFile(94, false, true) });
    const checked = await checkTests({ hub: repo.hub, base, after, change });
    expect(checked.recounted).toEqual([]);
  });
});
