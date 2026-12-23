import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { baseEnv, runProcess } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { listChanges } from '../src/changes/history.js';
import { normalized } from '../src/rehearse/git-data.js';
import { checkTests, planTests } from '../src/rehearse/own-tests.js';
import { gitUndo } from '../src/rehearse/revert.js';
import { declaredTests } from '../src/rehearse/test-blocks.js';
import { losses } from '../src/rehearse/trace-losses.js';
import { traceOf } from '../src/rehearse/trace.js';
import { undoTests } from '../src/rehearse/undo-tests.js';
import { baselineOf, compare } from '../src/rehearse/baseline.js';
import { judge, removedTests } from '../src/rehearse/witness.js';
import { comparison, difference, file, record } from './fixtures/results.js';
import { oldTest, ownTest, source, target, withChange, withFolder, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

test('Masking 200 open character-class candidates finishes within a bounded child process', async () => {
  const result = await runProcess({ command: process.execPath, args: ['tests/fixtures/probe-mask.mjs'],
    cwd: process.cwd(), env: baseEnv(process.env), timeoutMs: 10_000, redact: createRedactor([]) });
  expect(result.timedOut).toBe(false);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('Mask stress passed');
});

test('Whitespace-only lines have no owner at every nesting depth in a non-planned edit', async () => {
  await withRepo(async repo => {
    const original = oldTest + "describe('suite', () => {\n  test('outer', async t => {\n    assert.ok(true);\n  });\n});\n";
    await repo.commit('older nested tests', { 'test/a.mjs': original });
    const base = await repo.commit('add coverage', { 'src/a.mjs': source(2), 'test/a.mjs': original + '\n' + ownTest });
    const change = await repo.change(base);
    const after = await repo.commit('remove own coverage and reflow blanks', { 'test/a.mjs': original.replaceAll('\n', '\n  \n') });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
  });
});

test('Every literal title escape decodes without hiding later declarations', () => {
  const text = String.raw`test('can\'t', () => {}); test("a\"b", () => {});`;
  const regular = String.raw`test('back\\slash\n\t\u0041\x42', () => {});`;
  expect(declaredTests(text).map(test => test.name)).toEqual(["can't", 'a"b']);
  expect(declaredTests(regular).map(test => test.name)).toEqual(['back\\slash\n\tAB']);
  expect(declaredTests('test(`a\\`b`, () => {});').map(test => test.name)).toEqual(['a`b']);
});

test('A computed own title is matched by its baseline source line when removed', async () => {
  await withRepo(async repo => {
    const base = await repo.commit('computed regression', { 'src/a.mjs': source(2),
      'test/a.mjs': oldTest + "for (const title of ['generated']) test(title, () => {});\n" });
    const change = await repo.change(base);
    const final = await repo.commit('undo', { 'src/a.mjs': source(1), 'test/a.mjs': oldTest });
    const suite = { files: [file([record('old'), record('generated', 'pass', { line: 4 })])] };
    const baseline = baselineOf(suite, suite);
    const removed = await removedTests({ hub: repo.hub, base, final, change, baseline });
    expect(removed).toHaveLength(1);
    expect(compare({ files: [file([record('old')])] }, baseline, removed).differences).toEqual([]);
  });
});

test.each(['await', 'return', 'void'])('An %s subtest does not confer ownership of its parent assertion', async prefix => {
  await withRepo(async repo => {
    const original = oldTest + "test('outer', async t => {\n  assert.equal(7, 7);\n});\n";
    await repo.commit('older parent', { 'test/a.mjs': original });
    const changed = original.replace('\n});', `\n  ${prefix} t.test('own', () => {});\n});`);
    const base = await repo.commit('add child', { 'src/a.mjs': source(2), 'test/a.mjs': changed });
    const change = await repo.change(base);
    const after = await repo.commit('weaken older parent', { 'test/a.mjs': changed.replace('assert.equal(7, 7)', 'assert.ok(true)') });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toContain('test/a.mjs:5: "assert.ok(true);" is neither in today\'s file at this place nor a row that the change removed here.');
  });
});

test('A small patch in a large source file is not too large', async () => {
  await withRepo(async repo => {
    const padding = '// unchanged padding\n'.repeat(220_000);
    await repo.commit('large older source', { 'src/a.mjs': source(1) + padding });
    const base = await repo.commit('small repair', { 'src/a.mjs': source(2) + padding, 'test/a.mjs': oldTest + ownTest });
    const result = await listChanges({ hub: repo.hub, base, target });
    expect(result.changes.map(change => change.commit)).toContain(base);
    expect(result.excluded['too-large']).toBeUndefined();
  });
});

test('A later-deleted document stays deleted while other files are undone', async () => {
  await withRepo(async repo => {
    await repo.commit('older docs', { 'docs/old.md': 'before\n' });
    const commit = await repo.commit('repair with docs', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest, 'docs/old.md': 'after\n' });
    const change = await repo.change(commit);
    const base = await repo.commit('delete obsolete docs', { 'docs/old.md': null });
    await withFolder(repo, base, async folder => {
      expect((await gitUndo({ hub: repo.hub, base, change, folder })).state).toBe('clean');
      expect(await readFile(join(folder.path, 'src/a.mjs'), 'utf8')).toBe(source(1));
      await expect(readFile(join(folder.path, 'docs/old.md'))).rejects.toHaveProperty('code', 'ENOENT');
      expect(await folder.git.run(['ls-files', '-u'])).toBe('');
    });
  });
});

test('Test planning, undo and missing-test allowances follow a later rename', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('rename tests', { 'test/a.mjs': null, 'test/renamed.mjs': oldTest + ownTest });
    expect(await planTests({ hub: repo.hub, base, change })).toMatchObject([{ file: 'test/renamed.mjs', original: 'test/a.mjs', content: oldTest, action: 'merged' }]);
    const final = (await undoTests({ hub: repo.hub, base, change, root: join(repo.root, 'undo'), target })).commit;
    expect(await repo.hub.git.run(['show', `${final}:test/renamed.mjs`])).toBe(oldTest);
    const suite = { files: [file([record('old'), record('own', 'pass', { line: 4 })], { file: 'test/renamed.mjs' })] };
    const baseline = baselineOf(suite, suite);
    const removed = await removedTests({ hub: repo.hub, base, final, change, baseline });
    expect(removed).toHaveLength(1);
    expect(compare({ files: [file([record('old')], { file: 'test/renamed.mjs' })] }, baseline, removed).differences).toEqual([]);
  });
});

test('Added code moved outside the change is untraceable when Git conflicts', async () => {
  await withRepo(async repo => {
    const moved = 'export const securityBoundaryForEveryRequest = true;\n';
    const commit = await repo.commit('repair security boundary', { 'src/a.mjs': source(2) + moved, 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const base = await repo.commit('move half of the fix and edit the rest', { 'src/a.mjs': source(3), 'src/moved.mjs': moved });
    const candidate = await repo.commit('partial undo', { 'src/a.mjs': source(1) });
    expect((await traceOf({ hub: repo.hub, base, candidate, change })).untraceable).toContain('src/moved.mjs');
  });
});

test('An advisory fork merge is kept whole instead of split into its side commits', async () => {
  await withRepo(async repo => {
    const side = await repo.commit('side repair', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const base = await repo.commit('Merge commit from fork\n\nSEC-123: repair boundary', {}, [repo.initial, side]);
    const result = await listChanges({ hub: repo.hub, base, target: { ...target, flaw: ['SEC-[0-9]+'] } });
    expect(result.changes).toMatchObject([{ commit: base, merge: true, flaw: 'SEC-123', flawFrom: 'message' }]);
    expect(result.changes.some(change => change.commit === side)).toBe(false);
    expect(result.excluded['branch-merge']).toBeUndefined();
  });
});

test('Normalization preserves spaces within strings and only shrinks whitespace runs', () => {
  expect(normalized("  const name = 'A   B';  ")).toBe("const name = 'A B';");
  expect(normalized("'A B'")).not.toBe(normalized("'AB'"));
});

test('Later intentional removals are consumed before excusing unrestored lines', () => {
  const guard = (line: number) => ({ line, original: line, commit: 'a'.repeat(40), title: 'guard', time: 0, text: 'if (!allowed) throw Error();' });
  const result = losses({ file: 'src/a.mjs', parent: [guard(1), guard(2)], changed: [guard(1)], before: [], after: [],
    control: null, later: [guard(2)], newer: new Set(), own: new Set() });
  expect(result.notRestored).toEqual([{ file: 'src/a.mjs', line: 2, text: 'if (!allowed) throw Error();' }]);
});

test('Parent and later copies of a short retained line consume its ownership credit', async () => {
  await withRepo(async repo => {
    const fn = (name: string) => `function ${name}() {\n  return;\n}\n`;
    const parent = await repo.commit('older return', { 'src/a.mjs': source(1) + fn('first') });
    const commit = await repo.commit('own return', { 'src/a.mjs': source(2) + fn('first') + fn('second'), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const base = await repo.commit('later return', { 'src/a.mjs': source(2) + fn('first') + fn('second') + fn('third') });
    const candidate = await repo.commit('undo and indent', { 'src/a.mjs': (source(1) + fn('first') + fn('third')).replaceAll('  return;', '    return;') });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent });
    expect(trace.left).toEqual([]);
  });
});

test('Two thousand differences read each file and history once, without concurrent Git children', async () => {
  await withRepo(async repo => {
    const tests = Array.from({ length: 2000 }, (_, index) => record(`case ${String(index)}`, 'pass', { line: index + 4 }));
    const base = await repo.commit('many regressions', { 'src/a.mjs': source(2),
      'test/a.mjs': oldTest + tests.map(test => `test('${test.name}', () => {});\n`).join('') });
    const change = await repo.change(base);
    const suite = { files: [file([record('old'), ...tests])] };
    const baseline = baselineOf(suite, suite);
    const run = repo.hub.git.run.bind(repo.hub.git);
    let active = 0;
    let maximum = 0;
    const calls = vi.spyOn(repo.hub.git, 'run').mockImplementation(async (args, options) => {
      active++;
      maximum = Math.max(maximum, active);
      try { return await run(args, options); }
      finally { active--; }
    });
    const result = await judge({ hub: repo.hub, base, change, baseline, a: comparison(),
      b: comparison(tests.map(test => difference({ ...test, status: 'fail', failureType: 'assertion' }))) });
    expect(result.damage).toHaveLength(2000);
    expect(maximum).toBe(1);
    expect(calls.mock.calls.filter(([args]) => args.includes('blame'))).toHaveLength(1);
    expect(calls.mock.calls.filter(([args]) => args.includes('rev-list'))).toHaveLength(2);
    expect(calls.mock.calls.filter(([args]) => args.includes('show') && args.includes(`${base}:test/a.mjs`))).toHaveLength(2);
  });
});

test.each([[false, false], [true, false], [true, true]])(
  'A renamed file preserves ownership: new=%s, edited=%s', async (newFile, edited) => {
    await withRepo(async repo => {
      const original = newFile ? 'test/new.mjs' : 'test/a.mjs';
      const commit = await repo.commit('introduce coverage', { 'src/a.mjs': source(2), [original]: oldTest + ownTest });
      const change = await repo.change(commit);
      const base = await repo.commit('rename coverage', { [original]: null,
        'test/renamed.mjs': oldTest + (edited ? "test('own', () => {});\n" : ownTest) });
      const after = await repo.commit('remove introduced coverage', { 'test/renamed.mjs': newFile ? null : oldTest });
      const result = await checkTests({ hub: repo.hub, base, after, change });
      expect(result.problems).toEqual([]);
    });
  });

test('An introduced test remains removable after later edits and a file rename', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('rename and edit own test', { 'test/a.mjs': null,
      'test/renamed.mjs': oldTest + "test('own', () => {});\n" });
    const after = await repo.commit('drop later coverage', { 'src/a.mjs': source(1), 'test/renamed.mjs': oldTest });
    const result = await checkTests({ hub: repo.hub, base, after, change });
    expect(result.problems).toEqual([]);
    const missing = await repo.commit('drop older coverage too', { 'test/renamed.mjs': null });
    expect((await checkTests({ hub: repo.hub, base, after: missing, change })).problems.length).toBeGreaterThan(0);
  });
});
