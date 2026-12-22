import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { gitUndo } from '../src/rehearse/revert.js';
import { oldTest, ownTest, source, target, withChange, withFolder, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

test.concurrent('A clean undo restores the source and tests', async () => {
  await withChange(async (repo, change) => withFolder(repo, repo.head, async folder => {
    const result = await gitUndo({ hub: repo.hub, base: repo.head, change, folder, target });
    expect(result.state).toBe('clean');
    expect(result.conflicts).toEqual({ source: [], tests: [], other: [] });
    expect(await readFile(join(folder.path, 'src/a.mjs'), 'utf8')).toBe(source(1));
    expect(await readFile(join(folder.path, 'test/a.mjs'), 'utf8')).toBe(oldTest);
  }));
});

test.concurrent('An undo reports conflicts from the index', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('later value', { 'src/a.mjs': source(3) });
    await withFolder(repo, base, async folder => {
      const result = await gitUndo({ hub: repo.hub, base, change, folder, target });
      expect(result.state).toBe('conflict');
      expect(result.conflicts.source).toEqual(['src/a.mjs']);
      expect(await folder.git.run(['ls-files', '-u'])).toContain('src/a.mjs');
    });
  });
});

test.concurrent('An undo follows a source file that was renamed later even without an explicit target', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('rename the source', { 'src/a.mjs': null, 'src/renamed.mjs': source(2) });
    await withFolder(repo, base, async folder => {
      const result = await gitUndo({ hub: repo.hub, base, change, folder });
      expect(result.state).toBe('clean');
      expect(result.files.source).toEqual(['src/renamed.mjs']);
      expect(await readFile(join(folder.path, 'src/renamed.mjs'), 'utf8')).toBe(source(1));
      expect(existsSync(join(folder.path, 'src/a.mjs'))).toBe(false);
    });
  });
});

test.concurrent('A file deleted by the change comes back', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('delete source', { 'src/a.mjs': null, 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    await withFolder(repo, commit, async folder => {
      expect((await gitUndo({ hub: repo.hub, base: commit, change, folder, target })).state).toBe('clean');
      expect(await readFile(join(folder.path, 'src/a.mjs'), 'utf8')).toBe(source(1));
    });
  });
});

test.concurrent('A file added by the change goes away', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('add source', { 'src/new.mjs': 'export const added = true;\n', 'test/a.mjs': oldTest + ownTest });
    const change = await repo.change(commit);
    await withFolder(repo, commit, async folder => {
      expect((await gitUndo({ hub: repo.hub, base: commit, change, folder, target })).state).toBe('clean');
      expect(existsSync(join(folder.path, 'src/new.mjs'))).toBe(false);
    });
  });
});

test.concurrent('An already undone change has nothing left to undo', async () => {
  await withChange(async (repo, change) => {
    const base = await repo.commit('restore the original content', { 'src/a.mjs': source(1), 'test/a.mjs': oldTest });
    await withFolder(repo, base, async folder => {
      const result = await gitUndo({ hub: repo.hub, base, change, folder, target });
      expect(result.state).toBe('gone');
      expect(await folder.git.run(['diff', '--name-only', base])).toBe('');
    });
  });
});

test.concurrent('An undo of a merge uses its first parent', async () => {
  await withRepo(async repo => {
    const side = await repo.commit('side', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const merge = await repo.commit('Merge pull request #7', {}, [repo.initial, side]);
    const change = await repo.change(merge);
    await withFolder(repo, merge, async folder => {
      expect((await gitUndo({ hub: repo.hub, base: merge, change, folder, target })).state).toBe('clean');
      expect(await readFile(join(folder.path, 'src/a.mjs'), 'utf8')).toBe(source(1));
    });
  });
});
