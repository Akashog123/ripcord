import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Hub } from '../src/git/hub.js';
import { prepareRoot } from '../src/git/hub-files.js';
import { rawOutput } from '../src/process/run-process.js';
import { withHub } from './hub-fixture.js';
import { temporary } from './helpers.js';

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, writeFile: vi.fn(actual.writeFile), readdir: vi.fn(actual.readdir) };
});

test('folder refuses an unowned populated root and creates its marker exclusively without overwriting it', async () => {
  await withHub(async ({ hub, root, sha }) => {
    await mkdir(root);
    await writeFile(join(root, 'precious'), 'untouched');
    await expect(hub.folder(sha, { root, label: 'worker' })).rejects.toThrow('not owned');
    await expect(lstat(join(root, '.ripcord-folders'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(root, 'precious'), 'utf8')).toBe('untouched');
    await rm(join(root, 'precious'));
    const folder = await hub.folder(sha, { root, label: 'worker' });
    expect(vi.mocked(writeFile).mock.calls).toContainEqual([join(root, '.ripcord-folders'), 'Ripcord disposable folders\n', { flag: 'wx' }]);
    await writeFile(join(root, '.ripcord-folders'), 'keep this marker');
    const second = await hub.folder(sha, { root, label: 'second' });
    expect(await readFile(join(root, '.ripcord-folders'), 'utf8')).toBe('keep this marker');
    expect(await hub.close(folder)).toEqual({ removed: true });
    expect(await hub.close(second)).toEqual({ removed: true });
  });
});

test('root preparation accepts a marker created after the initial ownership check', async () => {
  const root = join(await temporary(), 'folders');
  await mkdir(root);
  const marker = join(root, '.ripcord-folders');
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const read = vi.mocked(readdir).mockImplementationOnce(async (...args: Parameters<typeof readdir>) => {
    expect(args[0]).toBe(root);
    await actual.writeFile(marker, 'concurrent owner', { flag: 'wx' });
    return actual.readdir(...args);
  });
  try {
    await prepareRoot(root);
    expect(await readFile(marker, 'utf8')).toBe('concurrent owner');
  } finally { read.mockRestore(); }
});

test('folder writes nothing through a linked root or marker, or a directory marker', async () => {
  await withHub(async ({ hub, sha }) => {
    const temp = await mkdtemp(join(tmpdir(), 'ripcord-root-'));
    try {
      const outside = join(temp, 'outside');
      const root = join(temp, 'folders');
      await mkdir(outside);
      await symlink(outside, root, process.platform === 'win32' ? 'junction' : 'dir');
      await expect(hub.folder(sha, { root, label: 'worker' })).rejects.toThrow('real directory');
      await expect(lstat(join(outside, '.ripcord-folders'))).rejects.toMatchObject({ code: 'ENOENT' });
      await rm(root);
      await mkdir(root);
      const marker = join(root, '.ripcord-folders');
      await symlink(outside, marker, process.platform === 'win32' ? 'junction' : 'dir');
      await expect(hub.folder(sha, { root, label: 'worker' })).rejects.toThrow('not owned');
      await rm(marker);
      await mkdir(marker);
      await expect(hub.folder(sha, { root, label: 'worker' })).rejects.toThrow('not owned');
    } finally { await rm(temp, { recursive: true, force: true }); }
  });
});

test('repository URL credentials are rejected without exposing them or running Git', async () => {
  await withHub(async ({ hub, path }) => {
    const run = vi.spyOn(hub.git, 'run');
    for (const url of ['https://private-user@example.invalid/repo', 'https://:private-password@example.invalid/repo']) {
      await expect(hub.fetchTags(url)).rejects.toThrow(/^Repository URLs must not contain credentials$/u);
      await expect(Hub.open({ path: join(path, 'credential.git'), origin: url, redact: rawOutput }))
        .rejects.toThrow(/^Repository URLs must not contain credentials$/u);
    }
    expect(run).not.toHaveBeenCalled();
    await expect(lstat(join(path, 'credential.git'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
