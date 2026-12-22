import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { author, commit, repository } from './helpers.js';
import { withHub } from './hub-fixture.js';

const markers = '<<<<<<< ours\nlocal\n=======\nremote\n>>>>>>> theirs\n';

test.each(['committed', 'branch', 'half-staged', 'skip-worktree', 'missing-git', 'conflict'] as const)
('snapshot saves actual disk after %s, without changing the surrounding repository', async state => {
  await withHub(async ({ hub, sha, root }) => {
    const folder = await hub.folder(sha, { root, label: 'snapshot' });
    if (state === 'branch') await folder.git.run(['checkout', '-b', 'agent-branch']);
    await writeFile(join(folder.path, 'tracked.txt'), 'first edit\n');
    if (state === 'committed') await commit(folder.git, 'agent commit');
    if (state === 'half-staged') await folder.git.run(['add', 'tracked.txt']);
    if (state === 'skip-worktree') await folder.git.run(['update-index', '--skip-worktree', 'tracked.txt']);
    const content = state === 'conflict' ? markers : 'actual disk\n';
    await writeFile(join(folder.path, 'tracked.txt'), content);
    await writeFile(join(folder.path, 'new file.txt'), 'untracked\n');
    await rm(join(folder.path, 'removed.txt'));
    if (state === 'conflict') {
      const entry = (await folder.git.run(['ls-files', '--stage', 'tracked.txt'])).split(/\s+/u);
      const blob = entry[1];
      if (!blob) throw new Error('No fixture blob');
      await folder.git.run(['update-index', '--index-info'], { input:
        `0 ${'0'.repeat(sha.length)}\ttracked.txt\n100644 ${blob} 1\ttracked.txt\n100644 ${blob} 2\ttracked.txt\n100644 ${blob} 3\ttracked.txt\n` });
    }
    if (state === 'missing-git') await rm(join(folder.path, '.git'));
    const snapshot = await hub.snapshot(folder, { parent: sha, message: 'saved disk', author });
    expect(snapshot.changed.toSorted((a, b) => a.localeCompare(b))).toEqual(['new file.txt', 'removed.txt', 'tracked.txt']);
    expect(snapshot.ignored).toEqual([]);
    expect(await hub.git.run(['show', `${snapshot.commit}:tracked.txt`])).toBe(content);
    expect(await hub.git.run(['show', `${snapshot.commit}:new file.txt`])).toBe('untracked\n');
    expect((await hub.git.run(['rev-parse', `${snapshot.commit}^`])).trim()).toBe(sha);
    expect(await hub.close(folder)).toEqual({ removed: true });
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test('snapshot refuses a new nested repository rather than silently saving a gitlink', async () => {
  await withHub(async ({ hub, sha, root }) => {
    const folder = await hub.folder(sha, { root, label: 'nested' });
    await repository(join(folder.path, 'nested-repo'));
    await expect(hub.snapshot(folder, { parent: sha, message: 'nested', author })).rejects.toThrow('New symlinks and submodules');
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test('compose changes, adds and deletes only selected paths and supports concurrent keep', async () => {
  await withHub(async ({ hub, sha, root }) => {
    const folder = await hub.folder(sha, { root, label: 'source' });
    await writeFile(join(folder.path, 'tracked.txt'), 'new content\n');
    await mkdir(join(folder.path, 'directory'));
    await writeFile(join(folder.path, 'directory', 'new.txt'), 'new directory\n');
    await writeFile(join(folder.path, 'not-selected.txt'), 'do not copy\n');
    await rm(join(folder.path, 'removed.txt'));
    const snapshot = await hub.snapshot(folder, { parent: sha, message: 'source', author });
    const composed = await hub.compose({ base: sha,
      take: [{ from: snapshot.commit, paths: ['tracked.txt', 'directory', 'removed.txt'] }], message: 'selected', author });
    expect(composed.changed.toSorted((a, b) => a.localeCompare(b))).toEqual(['directory/new.txt', 'removed.txt', 'tracked.txt']);
    expect(await hub.git.run(['show', `${composed.commit}:tracked.txt`])).toBe('new content\n');
    expect(await hub.kept('change-1')).toBeUndefined();
    await Promise.all([hub.keep('change-1', composed.commit), hub.keep('change-1', composed.commit)]);
    expect(await hub.kept('change-1')).toBe(composed.commit);
    await expect(hub.keep('change-1', sha)).rejects.toThrow('different commit');
    await hub.keep('change-1', composed.commit);
    const check = await hub.folder(composed.commit, { root, label: 'check' });
    expect(await readFile(join(check.path, 'directory', 'new.txt'), 'utf8')).toBe('new directory\n');
    await expect(readFile(join(check.path, 'not-selected.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    await hub.close(folder);
    await hub.close(check);
  });
});

test('all commit methods reject revisions and hostile labels or composition paths', async () => {
  await withHub(async ({ hub, sha, root }) => {
    await expect(hub.folder('HEAD', { root, label: 'safe' })).rejects.toThrow('full commit');
    for (const label of ['', '../outside', 'with_space', 'x'.repeat(41)]) {
      await expect(hub.folder(sha, { root, label })).rejects.toThrow('label');
    }
    await expect(hub.keep('safe', '--help')).rejects.toThrow('full commit');
    await expect(hub.compose({ base: sha, take: [{ from: sha, paths: ['../outside'] }], message: 'bad', author })).rejects.toThrow('relative');
    await expect(hub.compose({ base: 'HEAD', take: [], message: 'bad', author })).rejects.toThrow('full commit');
  });
});
