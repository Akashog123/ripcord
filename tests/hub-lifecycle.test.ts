import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, test, vi } from 'vitest';
import { Hub } from '../src/git/hub.js';
import { createGit } from '../src/git/git.js';
import { baseEnv, rawOutput } from '../src/process/run-process.js';
import { author, commit } from './helpers.js';
import { withHub } from './hub-fixture.js';

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, rm: vi.fn(actual.rm) };
});

test('opens concurrently, fetches full history and creates unique concurrent detached folders', async () => {
  await withHub(async ({ hub, path, origin, root, sha }) => {
    const options = { path: join(path, 'concurrent.git'), origin, redact: rawOutput };
    const opened = await Promise.all([Hub.open(options), Hub.open(options)]);
    expect(opened.map(item => item.path)).toEqual([options.path, options.path]);
    const originGit = createGit({ gitDir: join(origin, '.git'), workTree: origin, redact: rawOutput });
    await writeFile(join(origin, 'tracked.txt'), 'origin moved\n');
    const next = await commit(originGit, 'next');
    await hub.fetch();
    expect(await hub.git.resolveCommit('refs/remotes/origin/main')).toBe(next);
    const folders = await Promise.all([hub.folder(sha, { root, label: 'worker' }), hub.folder(sha, { root, label: 'worker' })]);
    expect(folders[0].path).not.toBe(folders[1].path);
    for (const folder of folders) {
      expect(folder.path).toMatch(/worker-[a-f\d]{8}$/u);
      expect((await folder.git.run(['rev-parse', 'HEAD'])).trim()).toBe(sha);
      expect((await folder.git.run(['rev-parse', '--abbrev-ref', 'HEAD'])).trim()).toBe('HEAD');
      expect(await readFile(join(folder.path, 'tracked.txt'), 'utf8')).toBe('initial\n');
    }
    expect(await Promise.all(folders.map(folder => hub.close(folder)))).toEqual([{ removed: true }, { removed: true }]);
  });
});

test('refuses shallow hubs, including after a clone from a shallow origin', async () => {
  await withHub(async ({ path, origin }) => {
    const shallow = join(path, 'shallow.git');
    const git = createGit({ gitDir: shallow, redact: rawOutput, env: baseEnv(process.env) });
    await git.run(['clone', '--bare', '--no-local', '--depth', '1', '--', origin, shallow]);
    await expect(Hub.open({ path: shallow, origin, redact: rawOutput })).rejects.toThrow('Shallow');
    await expect(Hub.open({ path: join(path, 'from-shallow.git'), origin: shallow, redact: rawOutput })).rejects.toThrow('Shallow');
  });
});

test('sweep removes damaged direct children only, and no marker means no deletion', async () => {
  await withHub(async ({ hub, root, sha }) => {
    await mkdir(root);
    await writeFile(join(root, '.ripcord-folders'), 'Ripcord disposable folders\n');
    const old = join(root, 'old-deadbeef');
    const stranger = join(root, 'stranger');
    const nested = join(stranger, 'nested-deadbeef');
    await mkdir(old);
    await mkdir(nested, { recursive: true });
    await rm(join(root, '.ripcord-folders'));
    expect(await hub.sweep(root)).toEqual([]);
    expect(await readdir(root)).toContain('old-deadbeef');
    await writeFile(join(root, '.ripcord-folders'), 'Ripcord disposable folders\n');
    const disposable = await hub.folder(sha, { root, label: 'worker' });
    await rm(join(disposable.path, '.git'));
    await writeFile(join(old, 'index.lock'), 'interrupted');
    expect(await hub.sweep(root)).toEqual([]);
    expect(await readdir(root)).toEqual(expect.arrayContaining(['.ripcord-folders', 'stranger']));
    expect(await readdir(stranger)).toEqual(['nested-deadbeef']);
    expect(await hub.git.run(['worktree', 'list', '--porcelain'])).not.toContain(disposable.path.replaceAll('\\', '/'));
  });
});

test('close unlinks an external junction without following it, outside any Git worktree', async () => {
  await withHub(async ({ hub, sha }) => {
    const { mkdtemp } = await import('node:fs/promises');
    const root = await mkdtemp(join(tmpdir(), 'ripcord-junction-'));
    try {
      const outside = join(root, 'outside');
      const folder = join(root, 'worker-deadbeef');
      await mkdir(outside);
      await mkdir(folder);
      await writeFile(join(root, '.ripcord-folders'), 'owned');
      await writeFile(join(outside, 'precious.txt'), 'untouched');
      await symlink(outside, join(folder, 'external'), process.platform === 'win32' ? 'junction' : 'dir');
      expect(await hub.close({ path: folder })).toEqual({ removed: true });
      expect(await readFile(join(outside, 'precious.txt'), 'utf8')).toBe('untouched');
      expect(await hub.git.resolveCommit(sha)).toBe(sha);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

test('close reports in-use files and sweep continues to other children', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'locked' });
    const removable = await hub.folder(sha, { root, label: 'removable' });
    const { rm: original } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const spy = vi.mocked(rm).mockImplementation(async (path, options) => {
      if (String(path) === folder.path) throw new Error('file is in use');
      return original(path, options);
    });
    try {
      expect(await hub.close(folder)).toEqual({ removed: false, reason: 'file is in use' });
      expect(await hub.sweep(root)).toEqual([{ path: folder.path, reason: 'file is in use' }]);
      const remaining = await readdir(root);
      expect(remaining).toContain(basename(folder.path));
      expect(remaining).not.toContain(basename(removable.path));
    } finally { spy.mockRestore(); }
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test('compose rejects new symlink and submodule tree entries without creating filesystem links', async () => {
  await withHub(async ({ hub, sha, path }) => {
    for (const mode of ['120000', '160000']) {
      const index = join(path, `index-${mode}`);
      await hub.git.run(['read-tree', sha], { index });
      const object = mode === '160000' ? sha : (await hub.git.run(['hash-object', '-w', '--stdin'], { input: '../outside' })).trim();
      await hub.git.run(['update-index', '--add', '--cacheinfo', `${mode},${object},new-link`], { index });
      const tree = (await hub.git.run(['write-tree'], { index })).trim();
      const from = (await hub.git.run(['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit-tree', tree, '-p', sha], { input: 'unsafe' })).trim();
      await expect(hub.compose({ base: sha, take: [{ from, paths: ['new-link'] }], message: 'bad', author })).rejects.toThrow('New symlinks and submodules');
    }
  });
});
