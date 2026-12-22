import { mkdir, mkdtemp, readFile, rm, rmdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { GitError } from '../src/git/git.js';
import { SnapshotRefused } from '../src/git/hub.js';
import { addDisk } from '../src/git/snapshot-safety.js';
import { runProcess } from '../src/process/run-process.js';
import { author } from './helpers.js';
import { withHub } from './hub-fixture.js';

vi.mock('../src/process/run-process.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/process/run-process.js')>();
  return { ...actual, runProcess: vi.fn(actual.runProcess) };
});

test('snapshots restore every executable configuration change before adding files', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'config' });
    const original = await readFile(join(hub.path, 'config'));
    for (const key of ['filter.bad.clean', 'include.path', 'includeIf.onbranch:main.path', 'core.hooksPath',
      'core.fsmonitor', 'core.sshCommand', 'diff.bad.command']) {
      await hub.git.run(['config', '--local', key, 'unsafe-command']);
      vi.mocked(runProcess).mockClear();
      const saved = await hub.snapshot(folder, { parent: sha, message: 'restored', author });
      expect(saved.changed).toEqual([]);
      expect(await readFile(join(hub.path, 'config'))).toEqual(original);
      expect(vi.mocked(runProcess).mock.calls.some(([options]) => options.args.includes('add'))).toBe(true);
    }
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test('snapshot refuses an external junction before Git can read it', async () => {
  await withHub(async ({ hub, sha }) => {
    const temp = await mkdtemp(join(tmpdir(), 'ripcord-link-'));
    try {
      const outside = join(temp, 'outside');
      const folder = join(temp, 'folder');
      await mkdir(outside);
      await mkdir(folder);
      await writeFile(join(outside, 'precious.txt'), 'private outside content');
      await symlink(outside, join(folder, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
      vi.mocked(runProcess).mockClear();
      await expect(hub.snapshot({ path: folder, commit: sha, git: hub.git }, { parent: sha, message: 'refused', author }))
        .rejects.toBeInstanceOf(SnapshotRefused);
      expect(vi.mocked(runProcess).mock.calls.some(([options]) => options.args.includes('add'))).toBe(false);
      expect(await readFile(join(outside, 'precious.txt'), 'utf8')).toBe('private outside content');
    } finally { await rm(temp, { recursive: true, force: true }); }
  });
});

test('checkout restores executable configuration before worktree add', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const original = await readFile(join(hub.path, 'config'));
    await hub.git.run(['config', '--local', 'filter.planted.smudge', 'unsafe-command']);
    const actual = await vi.importActual<typeof import('../src/process/run-process.js')>('../src/process/run-process.js');
    const spy = vi.mocked(runProcess).mockImplementation(async options => {
      expect(await readFile(join(hub.path, 'config'))).toEqual(original);
      return actual.runProcess(options);
    });
    try {
      const folder = await hub.folder(sha, { root, label: 'restored' });
      expect(await readFile(join(folder.path, 'tracked.txt'), 'utf8')).toBe('initial\n');
      await hub.close(folder);
    } finally { spy.mockRestore(); }
  });
});

test.skipIf(process.platform !== 'win32')('a junction replacing a parent symlink is refused before indexing', async () => {
  await withHub(async ({ hub, path, sha }) => {
    const index = join(path, 'parent-index');
    await hub.git.run(['read-tree', sha], { index });
    const blob = (await hub.git.run(['hash-object', '-w', '--stdin'], { input: 'outside' })).trim();
    await hub.git.run(['update-index', '--add', '--cacheinfo', `120000,${blob},link`], { index });
    const tree = (await hub.git.run(['write-tree'], { index })).trim();
    const parent = (await hub.git.run(['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit-tree', tree, '-p', sha], { input: 'symlink parent' })).trim();
    const temp = await mkdtemp(join(tmpdir(), 'ripcord-parent-link-'));
    const link = join(temp, 'plain', 'link');
    try {
      await mkdir(join(temp, 'outside'));
      await mkdir(join(temp, 'plain'));
      await writeFile(join(temp, 'outside', 'precious'), 'private');
      await symlink(join(temp, 'outside'), link, 'junction');
      vi.mocked(runProcess).mockClear();
      await expect(hub.snapshot({ path: join(temp, 'plain'), commit: parent, git: hub.git }, { parent, message: 'refused', author })).rejects.toBeInstanceOf(SnapshotRefused);
      expect(vi.mocked(runProcess).mock.calls.some(([options]) => options.args.includes('add'))).toBe(false);
      expect(await readFile(join(temp, 'outside', 'precious'), 'utf8')).toBe('private');
    } finally {
      await rmdir(link);
      await rm(temp, { recursive: true, force: true });
    }
  });
});

test('snapshot overrides personal ignore and attributes files accepted by this Git', async () => {
  await withHub(async ({ hub, root, path, sha }) => {
    const ignored = join(path, 'personal-ignore');
    const attributes = join(path, 'personal-attributes');
    await writeFile(ignored, 'build/\n');
    await writeFile(attributes, '*.js -text\n');
    await hub.git.run(['config', '--local', 'core.excludesFile', ignored]);
    await hub.git.run(['config', '--local', 'core.attributesFile', attributes]);
    const folder = await hub.folder(sha, { root, label: 'restore' });
    await mkdir(join(folder.path, 'build'));
    await writeFile(join(folder.path, 'build', 'restored.js'), 'restored\r\n');
    const saved = await hub.snapshot(folder, { parent: sha, message: 'restored', author });
    expect(await hub.git.run(['show', `${saved.commit}:build/restored.js`])).toBe('restored\r\n');
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test.each(['invalid path', 'does not have a commit checked out', 'Filename too long', 'is outside repository',
  'unable to index file', 'unable to stat', 'beyond a symbolic link'])('unaddable folder files are refused: %s', async message => {
  const failure = new GitError('add', message, 128);
  await expect(addDisk({ run: () => Promise.reject(failure), resolveCommit: vi.fn() }, 'index')).rejects.toBeInstanceOf(SnapshotRefused);
});

test.each(['No space left on device', 'Permission denied', 'unable to write', 'index.lock', 'unrecognized failure',
  'unable to index file: No space left on device', 'unable to stat file: Permission denied',
  'unable to index file: unable to write', 'unable to index file: index.lock'])
('infrastructure errors preserve the original GitError: %s', async message => {
  for (const code of [128, null]) {
    const failure = new GitError('add', message, code);
    await expect(addDisk({ run: () => Promise.reject(failure), resolveCommit: vi.fn() }, 'index')).rejects.toBe(failure);
  }
});

test('composition lists the index once, applies later overlapping takes and checks only the diff for links', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'source' });
    await mkdir(join(folder.path, 'directory'));
    await writeFile(join(folder.path, 'directory', 'new.txt'), 'new');
    const saved = await hub.snapshot(folder, { parent: sha, message: 'source', author });
    const run = vi.spyOn(hub.git, 'run');
    const composed = await hub.compose({ base: sha, take: [{ from: saved.commit, paths: ['directory', 'tracked.txt'] },
      { from: sha, paths: ['directory'] }], message: 'selected', author });
    expect(run.mock.calls.filter(([args]) => args.includes('ls-files'))).toHaveLength(1);
    expect(run.mock.calls.some(([args]) => args.includes('diff-tree') && args.includes('--raw'))).toBe(true);
    expect(run.mock.calls.some(([args]) => args.includes('ls-tree') && !args.includes('--literal-pathspecs'))).toBe(false);
    expect(composed.tree).toBe((await hub.git.run(['rev-parse', `${sha}^{tree}`])).trim());
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});
