import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { createGit } from '../src/git/git.js';
import { Hub } from '../src/git/hub.js';
import { rawOutput } from '../src/process/run-process.js';
import { withHub } from './hub-fixture.js';

test('recovery deletes only owned leftovers and never traverses a link or junction', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ripcord-recovery-'));
  try {
    const path = join(root, 'hub.git');
    const origin = 'https://example.invalid/source.git';
    const git = createGit({ gitDir: path, redact: rawOutput });
    await git.run(['init', '--bare', path]);
    await git.run(['remote', 'add', 'origin', origin]);
    const hub = await Hub.open({ path, origin, redact: rawOutput });
    const run = vi.spyOn(hub.git, 'run');
    const locks = ['index.lock', 'HEAD.lock', 'packed-refs.lock', 'config.lock',
      'refs/heads/main.lock', 'refs/nested/deep/ref.lock', 'worktrees/crashed/index.lock',
      'worktrees/crashed/refs/worktree/ref.lock'].map(name => join(path, name));
    for (const lock of locks) {
      await mkdir(dirname(lock), { recursive: true });
      await writeFile(lock, 'interrupted');
    }
    const index = join(path, 'ripcord-index-aB123z');
    const clone = `${path}-clone-0123456789abcdef`;
    const outside = join(root, 'outside');
    for (const directory of [index, clone, outside]) await mkdir(directory);
    await writeFile(join(outside, 'precious.lock'), 'untouched');
    await writeFile(join(index, 'index'), 'interrupted');
    await writeFile(join(clone, 'config.lock'), 'interrupted');
    const links = [join(path, 'refs', 'linked'), join(path, 'worktrees', 'linked'),
      join(path, 'ripcord-index-linked'), `${path}-clone-linked`, join(index, 'linked'), join(clone, 'linked')];
    for (const link of links) await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    const preserved = [join(path, 'ordinary-file'), join(path, 'objects', 'unrelated.lock'),
      join(path, 'ordinary-locked'), join(root, 'other.git-clone-interrupted')];
    for (const file of preserved) await writeFile(file, 'untouched');
    const backups = [join(path, 'ripcord-index-backup'), `${path}-clone-backup`, `${path}-clone-0123456789abcdeg`];
    for (const backup of backups) {
      await mkdir(backup);
      await writeFile(join(backup, 'precious'), 'untouched');
    }
    const nestedLocked = join(path, 'worktrees', 'crashed', 'refs', 'worktree', 'locked');
    await writeFile(nestedLocked, 'keep');
    const registrationLocked = join(path, 'worktrees', 'crashed', 'locked');
    await writeFile(registrationLocked, 'initializing');
    locks.push(registrationLocked);
    const directoryLock = join(path, 'directory.lock');
    await mkdir(directoryLock);
    const skipped = 'Worktree prune skipped because a registration contains a link.';
    expect((await hub.recover()).toSorted((a, b) => a.localeCompare(b)))
      .toEqual([...locks, index, clone, skipped].toSorted((a, b) => a.localeCompare(b)));
    expect(run).not.toHaveBeenCalledWith(['worktree', 'prune', '--expire', 'now']);
    for (const deleted of [...locks, index, clone]) await expect(lstat(deleted)).rejects.toMatchObject({ code: 'ENOENT' });
    for (const file of preserved) expect(await readFile(file, 'utf8')).toBe('untouched');
    expect(await readFile(join(outside, 'precious.lock'), 'utf8')).toBe('untouched');
    for (const link of links.slice(0, 4)) expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect((await lstat(directoryLock)).isDirectory()).toBe(true);
    for (const backup of backups) expect(await readFile(join(backup, 'precious'), 'utf8')).toBe('untouched');
    expect(await readFile(nestedLocked, 'utf8')).toBe('keep');
    expect(await hub.recover()).toEqual([skipped]);
    const alias = join(root, 'alias.git');
    await symlink(path, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const linkedHub = await Hub.open({ path: alias, origin, redact: rawOutput });
    await expect(linkedHub.recover()).rejects.toThrow('real directory');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('recovery requires index ownership evidence and accepts marker-only interrupted indexes', async () => {
  await withHub(async ({ hub }) => {
    const run = vi.spyOn(hub.git, 'run');
    const owned = join(hub.path, 'ripcord-index-abcdef');
    const unowned = join(hub.path, 'ripcord-index-aBc123');
    const invalid = join(hub.path, 'ripcord-index-not-random');
    for (const path of [owned, unowned, invalid]) await mkdir(path);
    await writeFile(join(unowned, 'precious'), 'untouched');
    const empty = join(hub.path, 'ripcord-index-123456');
    await mkdir(empty);
    for (const path of [owned, invalid]) await writeFile(join(path, '.ripcord-index'), 'Ripcord temporary index\n');
    expect((await hub.recover()).toSorted((a, b) => a.localeCompare(b))).toEqual([owned, empty].toSorted((a, b) => a.localeCompare(b)));
    await expect(lstat(empty)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(unowned, 'precious'), 'utf8')).toBe('untouched');
    expect(run).toHaveBeenCalledWith(['worktree', 'prune', '--expire', 'now']);
    await expect(lstat(owned)).rejects.toMatchObject({ code: 'ENOENT' });
    for (const path of [unowned, invalid]) expect((await lstat(path)).isDirectory()).toBe(true);
  });
});

test.each(['close', 'sweep'] as const)('%s unlocks an initializing worktree registration before pruning', async operation => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'interrupted' });
    const registration = (await folder.git.run(['rev-parse', '--git-dir'])).trim();
    await writeFile(join(registration, 'locked'), 'initializing');
    await rm(join(folder.path, '.git'));
    if (operation === 'close') expect(await hub.close(folder)).toEqual({ removed: true });
    else expect(await hub.sweep(root)).toEqual([]);
    await expect(lstat(folder.path)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(lstat(registration)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await hub.git.run(['worktree', 'list', '--porcelain'])).not.toContain(folder.path.replaceAll('\\', '/'));
  });
});
