import { expect, test, vi } from 'vitest';
import { checkTests } from '../src/rehearse/own-tests.js';
import { oldTest, source, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });
const block = (name: string, rows: string): string => `test('${name}', () => {\n${rows}});\n`;
const older = '  assert.equal(v, 1);\n';
const own = '  assert.equal(v, 2);\n';
const later = '  assert.ok(later);\n';

async function review(parent: string, changed: string, today: string, candidate: string): Promise<string[]> {
  return withRepo(async repo => {
    await repo.commit('parent tests', { 'test/a.mjs': oldTest + parent });
    const commit = await repo.commit('change tests', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + changed });
    const change = await repo.change(commit);
    const base = await repo.commit('later tests', { 'test/a.mjs': oldTest + today });
    const after = await repo.commit('candidate tests', { 'test/a.mjs': oldTest + candidate });
    return (await checkTests({ hub: repo.hub, base, after, change })).problems;
  });
}

test.each([false, true])('The whole-file order rejoins parent rows split across new tests: nested=%s', async nested => {
  const wrap = (text: string): string => nested ? `describe('suite', () => {\n${text}});\n` : text;
  const tail = '  checkTail();\n';
  const parent = wrap(block('defaults to false', older + tail));
  const changed = wrap(block('defaults to true', own) + block('takes old tail', tail)
    + (nested ? block('another new test', '  checkNew();\n') : ''));
  const today = wrap(block('defaults to true', own) + block('takes old tail', tail + later)
    + (nested ? block('another new test', '  checkNew();\n') : ''));
  expect(await review(parent, changed, today, wrap(block('defaults to false', older + tail + later)))).toEqual([]);
  expect((await review(parent, changed, today, parent)).length).toBeGreaterThan(0);
});

test('Rows added only before the first test can be removed', async () => {
  const parent = block('value', older);
  const changed = 'const own = 2;\n' + parent;
  expect(await review(parent, changed, changed + block('later', later), parent + block('later', later))).toEqual([]);
});

test('A wholly replaced test is restored while both replacements, including later edits, disappear', async () => {
  const parent = "test('throws on null', () => assert.throws(run));\n";
  const changed = block('returns null', '  assert.equal(run(), null);\n')
    + block('returns default', '  assert.equal(run(), fallback);\n');
  const today = block('returns null', '  assert.equal(run(), null);\n' + later)
    + block('returns default', '  assert.equal(run(), fallback);\n');
  expect(await review(parent, changed, today, parent)).toEqual([]);
  expect((await review(parent, changed, today, '')).length).toBeGreaterThan(0);
});

test('A later comma-only edit of an owned last element remains removable', async () => {
  const list = (rows: string): string => block('value', `  const values = {\n${rows}  };\n  check(values);\n`);
  const parent = list('    a: 1,\n');
  const changed = list('    a: 1,\n    b: 2\n');
  const today = list('    a: 1,\n    b: 2,\n    c: 3\n');
  expect(await review(parent, changed, today, list('    a: 1,\n    c: 3\n'))).toEqual([]);
  expect((await review(parent, changed, today, parent)).length).toBeGreaterThan(0);
});

test('An added test file can disappear after a later import edit', async () => {
  await withRepo(async repo => {
    const changed = "import { test } from 'node:test';\n" + block('own', own);
    const commit = await repo.commit('new test file', { 'src/a.mjs': source(2), 'test/new.mjs': changed });
    const change = await repo.change(commit);
    const base = await repo.commit('later import', { 'test/new.mjs': changed.replace("'node:test'", "'custom-test'") });
    const after = await repo.commit('delete introduced file', { 'test/new.mjs': null });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
  });
});

test.each(['', '  assert.ok(true);\n'])('A removed older assertion must return: %j', async body => {
  const problems = await review(block('value', older), block('value', own), block('value', own) + block('later', later),
    block('value', body) + block('later', later));
  expect(problems).toContain('test/a.mjs: "assert.equal(v, 1);" stood here before this change and was not put back.');
});

test.each(["test('value', () => {});\n", "test('value', () => assert.ok(true));\n"])(
  'A rewritten older one-line test must return whole: %s', async candidate => {
    const parent = "test('value', () => assert.equal(v, 1));\n";
    const changed = "test('value', () => assert.equal(v, 2));\n";
    expect((await review(parent, changed, changed + block('later', later), candidate + block('later', later))).length)
      .toBeGreaterThan(0);
  });

test('A rewritten row of a later author creates no restoration requirement', async () => {
  const parent = block('value', older);
  const changed = block('value', own);
  const today = block('value', '  assert.equal(v, 3);\n');
  expect(await review(parent, changed, today, today + '\n')).toEqual([]);
});

test('An existing foreign duplicate cannot supply the required older assertion', async () => {
  const parent = block('value', older + older);
  const changed = block('value', own + older);
  const today = block('value', own + older + later);
  expect((await review(parent, changed, today, block('value', older + later))).length).toBeGreaterThan(0);
});
