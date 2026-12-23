import { expect, test, vi } from 'vitest';
import { gitUndo } from '../src/rehearse/revert.js';
import { traceOf } from '../src/rehearse/trace.js';
import { oldTest, ownTest, source, withChange, withFolder, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

test('Documents of the change are allowed but never judged, unlike unrelated documents', async () => {
  await withRepo(async repo => {
    const parent = await repo.commit('old docs', { 'docs/guide.md': 'Old guide\n', 'docs/unrelated.md': 'Leave alone\n' });
    const commit = await repo.commit('feature docs', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest,
      'docs/guide.md': 'Feature guide\n' });
    const change = await repo.change(commit);
    const base = await repo.commit('later docs', { 'docs/guide.md': 'Feature guide\nLater note\n' });
    for (const text of ['Old guide\n', 'Feature guide\nNew note\n']) {
      const candidate = await repo.commit('candidate', { 'src/a.mjs': source(1), 'docs/guide.md': text,
        'docs/unrelated.md': 'Unexpected edit\n' });
      const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent });
      expect(trace.outside).toEqual(['docs/unrelated.md']);
      for (const lines of [trace.left, trace.added, trace.notRestored, trace.olderLost, trace.gitDiff]) {
        expect(lines.some(line => line.file === 'docs/guide.md')).toBe(false);
      }
      expect(trace.dropped).toEqual([]);
    }
  });
});

test.each([false, true])('A moved validation cannot hide behind its parent copy, renamed: %s', async renamed => {
  await withRepo(async repo => {
    const body = (moved: boolean): string => source(1) + 'function check(x) {\n'
      + (moved ? '  validate(x);\n' : '') + '  prepare(x);\n  apply(x);\n'
      + (moved ? '' : '  validate(x);\n') + '  finish(x);\n}\n';
    const parent = await repo.commit('older validation', { 'src/a.mjs': body(false) });
    const commit = await repo.commit('move validation', { 'src/a.mjs': body(true), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const file = renamed ? 'src/renamed.mjs' : 'src/a.mjs';
    const base = renamed ? await repo.commit('rename', { 'src/a.mjs': null, [file]: body(true) }) : commit;
    const bad = await traceOf({ hub: repo.hub, base, candidate: base, change, gitCommit: parent });
    expect(bad.left).toContainEqual({ file, line: 11, text: '  validate(x);' });
    const candidate = await repo.commit('undo move', { [file]: body(false) });
    expect((await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent })).left).toEqual([]);
  });
});

test('Blame alignment on an equal line that Git slides is not retained code', async () => {
  await withRepo(async repo => {
    const parent = await repo.commit('one validation', { 'src/a.mjs': source(1) + 'validate(x);\n' });
    const commit = await repo.commit('duplicate validation', { 'src/a.mjs': source(2) + 'validate(x);\nvalidate(x);\n', 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    const candidate = await repo.commit('undo with later padding', { 'src/a.mjs': source(1) + 'validate(x);\n// later padding\n' });
    expect((await traceOf({ hub: repo.hub, base: commit, candidate, change, gitCommit: parent })).left).toEqual([]);
  });
});

test('A removed guard must be restored with its original multiplicity', async () => {
  await withRepo(async repo => {
    const guard = 'if (!user.isAdmin) throw Error();\n';
    const parent = await repo.commit('older guards', { 'src/a.mjs': source(1) + guard + guard });
    const base = await repo.commit('remove guards', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(base);
    const candidate = await repo.commit('restore only one guard', { 'src/a.mjs': source(1) + guard });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent });
    expect(trace.notRestored).toEqual([{ file: 'src/a.mjs', line: 11, text: guard.trim() }]);
    expect(trace.olderLost).toEqual([]);
  });
});

test('Older lost code is reported unless the Git undo explains its removal', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const candidate = await repo.commit('remove older padding too', { 'src/a.mjs': source(1).replace('export const pad0 = 0;\n', '') });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: repo.initial });
    expect(trace.olderLost).toEqual([{ file: 'src/a.mjs', line: 2, text: 'export const pad0 = 0;' }]);
    expect(trace.notRestored).toEqual([]);
  });
});

test('A guard deliberately removed by later work is not demanded back', async () => {
  await withRepo(async repo => {
    const guard = 'if (!user.isAdmin) throw Error();\n';
    const parent = await repo.commit('older guard', { 'src/a.mjs': source(1) + guard });
    const commit = await repo.commit('remove guard', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    await repo.commit('bring guard back', { 'src/a.mjs': source(2) + guard });
    const base = await repo.commit('remove guard deliberately', { 'src/a.mjs': source(2) });
    const candidate = await repo.commit('undo value only', { 'src/a.mjs': source(1) });
    expect((await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: parent })).notRestored).toEqual([]);
  });
});

test.concurrent('A line of the change that remains is listed as left behind', async () => {
  await withChange(async (repo, change) => {
    const trace = await traceOf({ hub: repo.hub, base: repo.head, candidate: repo.head, change,
      gitCommit: repo.initial });
    expect(trace.left).toEqual([{ file: 'src/a.mjs', line: 1, text: 'export const value = 2;' }]);
    expect(trace.sameAsGit).toBe(false);
  });
});

test.concurrent('Lines of later work that were lost are named with their commit and title', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('keep the later feature', { 'src/a.mjs': source(2) + 'export const laterFeature = true;\n' });
    const candidate = await repo.commit('drop too much', { 'src/a.mjs': source(1), 'test/a.mjs': oldTest });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change });
    expect(trace.dropped).toEqual([{ commit: base, title: 'keep the later feature', lines: 1 }]);
    expect(trace.left).toEqual([]);
  });
});

test.concurrent('A candidate equal to the Git undo is reported as the same as Git', async () => {
  await withChange(async (repo, change) => withFolder(repo, repo.head, async folder => {
    expect((await gitUndo({ hub: repo.hub, base: repo.head, change, folder })).state).toBe('clean');
    const snapshot = await repo.hub.snapshot(folder, { parent: repo.head, message: 'control undo',
      author: { name: 'Tester', email: 'test@localhost' } });
    const trace = await traceOf({ hub: repo.hub, base: repo.head, candidate: repo.initial, change,
      gitCommit: snapshot.commit });
    expect(trace.sameAsGit).toBe(true);
    expect(trace.diff).toBeNull();
    expect(trace.left).toEqual([]);
    expect(trace.added).toEqual([]);
  }));
});

test.concurrent('Moving a line of the change does not hide it from the trace', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const moved = source(2).split('\n');
    const first = moved.shift() ?? '';
    const candidate = await repo.commit('move the changed line', { 'src/a.mjs': moved.join('\n') + first + '\n' });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: repo.initial });
    expect(trace.left).toEqual([{ file: 'src/a.mjs', line: 9, text: 'export const value = 2;' }]);
    expect(trace.added).toEqual([]);
  });
});

test.concurrent('Moving later work does not report it as lost', async () => {
  await withChange(async (repo, change) => {
    const later = 'export const laterFeature = true;\n';
    const base = await repo.commit('later feature', { 'src/a.mjs': source(2) + later });
    const candidate = await repo.commit('move later work and undo', { 'src/a.mjs': later + source(1), 'test/a.mjs': oldTest });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: repo.initial });
    expect(trace.dropped).toEqual([]);
    expect(trace.left).toEqual([]);
  });
});

test.concurrent('Indentation alone adds no source line', async () => {
  await withChange(async (repo, change) => {
    const base = repo.head;
    const candidate = await repo.commit('indent the undo', { 'src/a.mjs': source(1).replaceAll('export ', '  export ') });
    const trace = await traceOf({ hub: repo.hub, base, candidate, change, gitCommit: repo.initial });
    expect(trace.added).toEqual([]);
    expect(trace.left).toEqual([]);
  });
});

test('Tracing a renamed source retains the history of its original name', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('rename source on main', { 'src/a.mjs': null, 'src/renamed.mjs': source(2) });
    const trace = await traceOf({ hub: repo.hub, base, candidate: base, change });
    expect(trace.left).toEqual([{ file: 'src/renamed.mjs', line: 1, text: 'export const value = 2;' }]);
    expect(trace.untraceable).toEqual([]);
  });
});

test('A source deleted on main is untraceable and cannot compare equal to Git', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('delete source on main', { 'src/a.mjs': null });
    const trace = await traceOf({ hub: repo.hub, base, candidate: base, change });
    expect(trace.untraceable).toEqual(['src/a.mjs']);
    expect(trace.sameAsGit).toBeNull();
  });
});

test('Trace covers extra candidate files and explains both sides of a Git difference, capped at twenty lines', async () => {
  await withChange(async (repo, change) => {
    const candidate = await repo.commit('too much new code', { 'src/extra.mjs': Array.from({ length: 30 }, (_, index) => `export const x${String(index)} = 1;\n`).join('') });
    const trace = await traceOf({ hub: repo.hub, base: change.commit, candidate, change,
      gitCommit: repo.initial });
    expect(trace.added.some(line => line.file === 'src/extra.mjs')).toBe(true);
    expect(trace.outside).toEqual(['src/extra.mjs']);
    expect(trace.sameAsGit).toBe(false);
    expect(trace.gitDiff).toHaveLength(20);
    expect(trace.gitDiff).toContainEqual({ file: 'src/a.mjs', line: 1, text: 'export const value = 1;', side: 'git' });
    expect(trace.gitDiff).toContainEqual({ file: 'src/a.mjs', line: 1, text: 'export const value = 2;', side: 'ours' });
  });
});
