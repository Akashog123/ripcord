import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { gitUndo, isDocument } from '../src/rehearse/revert.js';
import { oldTest, ownTest, source, target, withChange, withFolder, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });

test.each(['md', 'mdx', 'markdown', 'rst', 'adoc', 'txt'])('Clean %s documents are undone, unlike histories, licences and other files', async extension => {
  await withRepo(async repo => {
    const document = `docs/errors.${extension}`;
    const kept = ['docs/cHaNgElOg.md', 'nested/LICENSE.txt', 'config.json'];
    await repo.commit('older files', Object.fromEntries([document, ...kept].map(file => [file, 'old\n'])));
    const commit = await repo.commit('feature and documents', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest,
      ...Object.fromEntries([document, ...kept].map(file => [file, 'new\n'])) });
    const change = await repo.change(commit);
    await withFolder(repo, commit, async folder => {
      const undo = await gitUndo({ hub: repo.hub, base: commit, change, folder, target });
      expect(undo.documents).toEqual([document]);
      expect(undo.kept).toEqual([...kept].sort((a, b) => a.localeCompare(b)));
      expect(await readFile(join(folder.path, document), 'utf8')).toBe('old\n');
      for (const file of kept) expect(await readFile(join(folder.path, file), 'utf8')).toBe('new\n');
    });
  });
});

test.each(['CHANGELOG', 'CHANGES', 'HISTORY', 'RELEASES', 'RELEASE_NOTES', 'NEWS', 'LICENSE', 'LICENCE', 'NOTICE'])(
  '%s is not a document in any case or folder', name => {
    expect(isDocument(`nested/${name.toLowerCase()}.Md`)).toBe(false);
    expect(isDocument(`nested/${name}`)).toBe(false);
  });

test('A conflicting document keeps today without making an otherwise clean undo conflict', async () => {
  await withRepo(async repo => {
    await repo.commit('older document', { 'docs/Errors.md': 'old\n' });
    const commit = await repo.commit('feature', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest, 'docs/Errors.md': 'own\n' });
    const change = await repo.change(commit);
    const base = await repo.commit('later document', { 'docs/Errors.md': 'later\n' });
    await withFolder(repo, base, async folder => {
      const undo = await gitUndo({ hub: repo.hub, base, change, folder, target });
      expect(undo).toMatchObject({ state: 'clean', documents: [], kept: ['docs/Errors.md'] });
      expect(await readFile(join(folder.path, 'docs/Errors.md'), 'utf8')).toBe('later\n');
      expect(await folder.git.run(['ls-files', '-u'])).toBe('');
    });
  });
});

test('Only a document left to undo is still gone', async () => {
  await withRepo(async repo => {
    await repo.commit('older document', { 'docs/Errors.md': 'old\n' });
    const commit = await repo.commit('feature', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest, 'docs/Errors.md': 'own\n' });
    const change = await repo.change(commit);
    const base = await repo.commit('source and tests already undone', { 'src/a.mjs': source(1), 'test/a.mjs': oldTest });
    await withFolder(repo, base, async folder => {
      expect(await gitUndo({ hub: repo.hub, base, change, folder, target })).toMatchObject({ state: 'gone', documents: ['docs/Errors.md'], kept: [] });
    });
  });
});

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
