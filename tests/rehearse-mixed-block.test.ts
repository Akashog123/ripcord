import { expect, test, vi } from 'vitest';
import { checkTests, planTests } from '../src/rehearse/own-tests.js';
import { oldTest, ownTest, source, withRepo } from './fixtures/repo.js';
import { sharedCase } from './fixtures/recount-case.js';

vi.setConfig({ testTimeout: 90_000 });

const older = '  assert.equal(1, 1);\n';
const own = '  assert.equal(value, 2);\n';
const later = '  assert.equal(fixed, true);\n';
const block = (body: string): string => oldTest + `test('mixed', () => {\n${body}});\n`;

test.each([
  ['remove later assertion', (text: string) => text.replace(later, '')],
  ['weaken later assertion', (text: string) => text.replace(later, '  assert.ok(true);\n')],
  ['remove older assertion', (text: string) => text.replace(older, '')],
  ['skip test', (text: string) => text.replace("test('mixed'", "test.skip('mixed'")],
  ['empty test', () => block('')],
  ['invent assertion', (text: string) => text.replace(later, later + '  assert.ok(true);\n')],
  ['lose a repeated assertion', (text: string) => text.replace(later, '')],
] as const)('An assertion of the change does not permit: %s', async (label, edit) => {
  await withRepo(async repo => {
    await repo.commit('older test', { 'test/a.mjs': block(older) });
    const commit = await repo.commit('change #10', { 'src/a.mjs': source(2), 'test/a.mjs': block(older + own) });
    const change = await repo.change(commit);
    const repetitions = label === 'lose a repeated assertion' ? later + later : later;
    const base = await repo.commit('fix #11', { 'test/a.mjs': block(older + own + repetitions) });
    expect((await planTests({ hub: repo.hub, base, change }))[0]?.action).toBe('edit');
    const after = await repo.commit('bad undo', { 'test/a.mjs': edit(block(older + repetitions)) });
    const checked = await checkTests({ hub: repo.hub, base, after, change });
    expect(checked.problems.some(problem => /^test\/a\.mjs:\d+: ".+" is neither in today's file at this place nor a row that the change removed here\.$/u.test(problem))).toBe(true);
  });
});

test.each([false, true])('A mixed conflict can be undone, restoring a replaced assertion: %s', async replaced => {
  await withRepo(async repo => {
    const previous = replaced ? '  assert.equal(value, 1);\n' : '';
    await repo.commit('older test', { 'test/a.mjs': block(older + previous) });
    const commit = await repo.commit('change #10', { 'src/a.mjs': source(2), 'test/a.mjs': block(older + own) });
    const change = await repo.change(commit);
    const base = await repo.commit('fix #11', { 'test/a.mjs': block(older + own + later) });
    const after = await repo.commit('right undo', { 'test/a.mjs': block(older + previous + later).replace(later, later.trimEnd() + '  \n') });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
  });
});

test.each([false, true])('A row may lose its comma only when it becomes the last one: keepOwn=%s', async keepOwn => {
  await withRepo(async repo => {
    const list = (entries: string): string => block(`  const names = [\n${entries}  ];\n  assert.ok(names);\n`);
    await repo.commit('older list', { 'test/a.mjs': list("    'old'\n") });
    const commit = await repo.commit('own list entry', { 'src/a.mjs': source(2), 'test/a.mjs': list("    'old',\n    'own'\n") });
    const change = await repo.change(commit);
    const base = await repo.commit('later entry before own', { 'test/a.mjs': list("    'old',\n    'later',\n    'own'\n") });
    const after = await repo.commit('adjust comma', { 'test/a.mjs': list("    'old',\n    'later'\n" + (keepOwn ? "    'own'\n" : '')) });
    const checked = await checkTests({ hub: repo.hub, base, after, change });
    if (keepOwn) expect(checked.problems.length).toBeGreaterThan(0);
    else expect(checked.problems).toEqual([]);
  });
});

test('An introduced test remains removable after later work in its body', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('own test', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const base = await repo.commit('later body', { 'test/a.mjs': oldTest + ownTest.replace('assert.ok(true)', 'assert.equal(2, 2)') });
    const after = await repo.commit('remove whole test', { 'test/a.mjs': oldTest });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
  });
});

test('A mixed block keeps the permitted recount exception', async () => {
  await withRepo(async repo => {
    const checked = await sharedCase(repo, 't.plan(3);', 't.plan(4);', 't.plan(5);', 't.plan(4);');
    expect(checked.problems).toEqual([]);
    expect(checked.recounted).toHaveLength(1);
  });
});
