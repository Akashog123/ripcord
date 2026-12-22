import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import { Hub, SnapshotRefused } from '../src/git/hub.js';
import { GitError, createGit } from '../src/git/git.js';
import { addDisk } from '../src/git/snapshot-safety.js';
import { rawOutput } from '../src/process/run-process.js';
import { author, temporary } from './helpers.js';
import { withHub } from './hub-fixture.js';

test.each(['timedOut', 'aborted'] as const)('a Windows-style exit 1 with %s remains the original GitError', async flag => {
  const path = await temporary();
  const git = createGit({ gitDir: path, redact: rawOutput, runner: () => Promise.resolve({
    exitCode: 1, signal: null, stdout: '', stderr: 'unable to index file',
    timedOut: flag === 'timedOut', aborted: flag === 'aborted', truncated: false, lingering: false, durationMs: 0,
  }) });
  let original: unknown;
  try { await git.run(['add', '--all']); } catch (error) { original = error; }
  expect(original).toBeInstanceOf(GitError);
  expect(original).toMatchObject({ [flag]: true, exitCode: 1 });
  if (!(original instanceof GitError)) throw new Error('Expected the original GitError');
  await expect(addDisk({ ...git, run: () => Promise.reject(original) }, 'index')).rejects.toBe(original);
  expect(original).not.toBeInstanceOf(SnapshotRefused);
});

test('startup restores the original shared config across a restart and removes worktree config', async () => {
  await withHub(async ({ hub, root, sha, origin }) => {
    const original = await readFile(join(hub.path, 'config'));
    expect(await readFile(`${hub.path}.config`)).toEqual(original);
    const folder = await hub.folder(sha, { root, label: 'config' });
    await hub.git.run(['config', '--local', 'core.hooksPath', 'planted']);
    await hub.git.run(['config', '--local', 'filter.planted.clean', 'planted']);
    await hub.git.run(['config', '--local', 'extensions.worktreeConfig', 'true']);
    const worktree = join(hub.path, 'config.worktree');
    await writeFile(worktree, '[filter "planted"]\n clean = planted\n');
    const reopened = await Hub.open({ path: hub.path, origin, redact: rawOutput });
    expect(await readFile(`${hub.path}.config`)).toEqual(original);
    expect(await reopened.recover()).toEqual([worktree, 'Shared Git configuration restored from backup.']);
    expect(await readFile(join(hub.path, 'config'))).toEqual(original);
    await expect(readFile(worktree)).rejects.toMatchObject({ code: 'ENOENT' });
    await writeFile(join(folder.path, 'tracked.txt'), 'safe snapshot');
    const saved = await reopened.snapshot(folder, { parent: sha, message: 'safe', author });
    expect(await reopened.git.run(['show', `${saved.commit}:tracked.txt`])).toBe('safe snapshot');
    expect(await reopened.recover()).toEqual([]);
    expect(await reopened.close(folder)).toEqual({ removed: true });
  });
});

test('worktreeConfig alone is restored before checkout and snapshot', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'extension' });
    await hub.git.run(['config', '--local', 'extensions.worktreeConfig', 'true']);
    const fresh = await hub.folder(sha, { root, label: 'safe' });
    await hub.git.run(['config', '--local', 'extensions.worktreeConfig', 'true']);
    expect((await hub.snapshot(folder, { parent: sha, message: 'safe', author })).changed).toEqual([]);
    expect(await hub.close(fresh)).toEqual({ removed: true });
    expect(await hub.recover()).toEqual(['Shared Git configuration restored from backup.']);
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test('snapshot reports all ignored paths with collapsed directories, never missing or tracked files', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'ignored' });
    await mkdir(join(folder.path, 'build'));
    await writeFile(join(folder.path, '.gitignore'), 'build/\n*.ignored\ntracked.txt\nmissing.txt\n');
    await writeFile(join(folder.path, 'build', 'nested.txt'), 'restored');
    await Promise.all(Array.from({ length: 55 }, (_, index) => writeFile(join(folder.path, `${String(index)}.ignored`), 'restored')));
    const saved = await hub.snapshot(folder, { parent: sha, message: 'ignored report', author });
    expect(saved.ignoredComplete).toBe(true);
    expect(saved.ignored.toSorted((a, b) => a.localeCompare(b)))
      .toEqual(['build/', ...Array.from({ length: 55 }, (_, index) => `${String(index)}.ignored`)].toSorted((a, b) => a.localeCompare(b)));
    for (const name of saved.ignored.filter(name => name !== 'build/')) {
      expect(await readFile(join(folder.path, name), 'utf8')).toBe('restored');
    }
    expect(saved.changed).toEqual(['.gitignore']);
    expect(await hub.git.run(['show', `${saved.commit}:tracked.txt`])).toBe('initial\n');
    expect(await hub.git.run(['ls-tree', '-r', '--name-only', saved.commit])).not.toContain('build/');
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test('four workers serialize worktree metadata, with checkout explicitly naming its folder', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const run = hub.git.run.bind(hub.git);
    let active = 0;
    let peak = 0;
    const spy = vi.spyOn(hub.git, 'run').mockImplementation(async (args, options) => {
      if (args[0] !== 'worktree') return run(args, options);
      active++;
      peak = Math.max(peak, active);
      try { await delay(5); return await run(args, options); }
      finally { active--; }
    });
    try {
      const cycles = Array.from({ length: 4 }, async () => {
        const folder = await hub.folder(sha, { root, label: 'parallel' });
        expect(await readFile(join(folder.path, 'tracked.txt'), 'utf8')).toBe('initial\n');
        expect(await hub.close(folder)).toEqual({ removed: true });
      });
      await Promise.all(cycles);
      expect(peak).toBe(1);
      const adds = spy.mock.calls.filter(([args]) => args[1] === 'add');
      expect(adds).toHaveLength(4);
      for (const [args] of adds) expect(args).toEqual(['worktree', 'add', '--no-checkout', '--detach', expect.any(String), sha]);
    } finally { spy.mockRestore(); }
  });
});

test('a failed metadata call does not poison the queue and close succeeds if the folder is gone', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const run = hub.git.run.bind(hub.git);
    const spy = vi.spyOn(hub.git, 'run').mockImplementation((args, options) => args[0] === 'worktree'
      ? Promise.reject(new Error('metadata unavailable')) : run(args, options));
    await expect(hub.folder(sha, { root, label: 'failed' })).rejects.toThrow('metadata unavailable');
    spy.mockRestore();
    const folder = await hub.folder(sha, { root, label: 'gone' });
    const failedPrune = vi.spyOn(hub.git, 'run').mockImplementation(async (args, options) => {
      if (args[1] === 'prune') throw new Error('metadata unavailable');
      return run(args, options);
    });
    try {
      expect(await hub.close(folder)).toEqual({ removed: true });
      await expect(readFile(join(folder.path, 'tracked.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { failedPrune.mockRestore(); }
    await rm(folder.path, { recursive: true, force: true });
  });
});
