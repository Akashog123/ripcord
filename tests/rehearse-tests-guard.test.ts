import { expect, test, vi } from 'vitest';
import { baselineOf } from '../src/rehearse/baseline.js';
import { splitTests } from '../src/rehearse/test-blocks.js';
import { file, record } from './fixtures/results.js';
import { checkTests, planTests } from '../src/rehearse/own-tests.js';
import { oldTest, ownTest, source, withChange, withRepo } from './fixtures/repo.js';

import { inventoryMatches, matchingDeclaration } from '../src/rehearse/test-matching.js';

vi.setConfig({ testTimeout: 90_000 });

test('A baseline line cannot make a different literal title look recognised', () => {
  expect(matchingDeclaration(oldTest, record('generated'))).toBeUndefined();
  expect(inventoryMatches(oldTest, [record('old'), record('generated')])).toBe(false);
  expect(matchingDeclaration('test(`${name} title`, () => {});', record('computed title', 'pass', { line: 1 })))
    .toMatchObject({ name: '${name} title', computed: true });
});

test.concurrent('Weakening an older assertion is a problem with the test name', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const after = await repo.commit('weaken old assertion', { 'test/a.mjs': oldTest.replace('assert.equal(1, 1)', 'assert.ok(true)') + ownTest });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    expect(result.problems).toContain(`test/a.mjs:3: "${oldTest.split('\n')[2]?.replace('assert.equal(1, 1)', 'assert.ok(true)') ?? ''}" is neither in today's file at this place nor a row that the change removed here.`);
  });
});

test.concurrent('Deleting an older test is a problem with the test name', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const after = await repo.commit('delete old test', { 'test/a.mjs': oldTest.split('\n').slice(0, 2).join('\n') + '\n' + ownTest });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    expect(result.problems.some(problem => problem.includes('"old"') && /disappear|removed/u.test(problem))).toBe(true);
  });
});

test.concurrent('Skipping an older test is a problem with the test name', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const after = await repo.commit('skip old test', { 'test/a.mjs': oldTest.replace("test('old'", "test.skip('old'") + ownTest });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    expect(result.problems).toContain(`test/a.mjs:3: "${oldTest.split('\n')[2]?.replace("test('old'", "test.skip('old'") ?? ''}" is neither in today's file at this place nor a row that the change removed here.`);
  });
});

test.concurrent('Touching a test of a later change is a problem with the test name', async () => {
  await withChange(async (repo, change) => {
    const later = "test('later', () => { assert.equal(2, 2); });\n";
    const base = await repo.commit('later checks', { 'test/a.mjs': oldTest + ownTest + later });
    const after = await repo.commit('weaken later test', { 'test/a.mjs': oldTest + ownTest + later.replace('assert.equal(2, 2)', 'assert.ok(true)') });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    expect(result.problems).toContain(`test/a.mjs:5: "${later.trim().replace('assert.equal(2, 2)', 'assert.ok(true)')}" is neither in today's file at this place nor a row that the change removed here.`);
  });
});

test.concurrent('A new test in the way is a problem with the test name', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const after = await repo.commit('invent a test', { 'test/a.mjs': oldTest + ownTest + "test('intruder', () => {});\n" });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    expect(result.problems).toContain('test/a.mjs:5: "test(\'intruder\', () => {});" is neither in today\'s file at this place nor a row that the change removed here.');
  });
});

test.concurrent('Removing only tests added by the change is allowed', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const after = await repo.commit('remove own test', { 'test/a.mjs': oldTest });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
    expect(await planTests({ hub: repo.hub, base, change })).toMatchObject([{ file: 'test/a.mjs', action: 'restore', content: oldTest }]);
  });
});

test('An emoji in a masked string does not consume the following test declarations', async () => {
  await withRepo(async repo => {
    const original = oldTest + "const label = '😀';\ntest('second', () => { assert.equal(2, 2); });\ntest('third', () => {});\n";
    await repo.commit('older coverage', { 'test/a.mjs': original });
    const base = await repo.commit('own coverage', { 'src/a.mjs': source(2), 'test/a.mjs': original + ownTest });
    const change = await repo.change(base);
    const after = await repo.commit('drop older tests', { 'test/a.mjs': oldTest + ownTest });
    expect(splitTests(original).blocks.map(block => block.name)).toEqual(['old', 'second', 'third']);
    const result = await checkTests({ hub: repo.hub, base, after, change });
    expect(result.problems.some(problem => problem.includes('second'))).toBe(true);
    expect(result.problems.some(problem => problem.includes('third'))).toBe(true);
  });
});

test.each(['loop', 'helper'])('Generated tests made by a %s report foreign edits without throwing', async kind => {
  await withRepo(async repo => {
    const generated = kind === 'loop' ? "for (const name of ['generated']) test(name, () => {});\n" : "registerTests();\n";
    const original = oldTest + generated;
    await repo.commit('generated coverage', { 'test/a.mjs': original });
    const base = await repo.commit('own coverage', { 'src/a.mjs': source(2), 'test/a.mjs': original + ownTest });
    const change = await repo.change(base);
    const after = await repo.commit('remove generated coverage', { 'test/a.mjs': oldTest });
    const suite = { files: [file([record('old'), record('generated'), record('own')])] };
    const checked = await checkTests({ hub: repo.hub, base, after, change, baseline: baselineOf(suite, suite) });
    expect(checked.problems).toContain(`test/a.mjs: "${generated.trim()}" is not from the change and is missing.`);
  });
});

const nested = (assertion: string, hook = 'prepare()', own = true): string =>
  `describe('suite', () => {\n  beforeEach(() => ${hook});\n  it('old nested', () => ${assertion});\n`
  + (own ? "  it('own nested', () => assert.ok(true));\n" : '') + '});\n';

test.each(['assertion', 'hook'] as const)('Adding a nested test does not make an old %s editable', async part => {
  await withRepo(async repo => {
    await repo.commit('existing suite', { 'test/a.mjs': nested('assert.equal(1, 1)', 'prepare()', false) });
    const base = await repo.commit('add nested coverage', { 'src/a.mjs': source(2), 'test/a.mjs': nested('assert.equal(1, 1)') });
    const change = await repo.change(base);
    const after = await repo.commit('weaken unrelated coverage', { 'test/a.mjs': part === 'assertion'
      ? nested('assert.ok(true)') : nested('assert.equal(1, 1)', 'weaken()') });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    const row = part === 'assertion' ? "it('old nested', () => assert.ok(true));" : 'beforeEach(() => weaken());';
    expect(result.problems).toContain(`test/a.mjs:${part === 'assertion' ? '3' : '2'}: "${row}" is neither in today's file at this place nor a row that the change removed here.`);
  });
});

test('Removing only the added nested test leaves its suite protected and unchanged', async () => {
  await withRepo(async repo => {
    const original = nested('assert.equal(1, 1)', 'prepare()', false);
    await repo.commit('existing suite', { 'test/a.mjs': original });
    const base = await repo.commit('add nested coverage', { 'src/a.mjs': source(2), 'test/a.mjs': nested('assert.equal(1, 1)') });
    const change = await repo.change(base);
    const after = await repo.commit('remove own nested test', { 'test/a.mjs': original });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
  });
});
