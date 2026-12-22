import { lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { createGit, GitError } from '../src/git/git.js';
import { finishClone } from '../src/git/hub-files.js';
import { rawOutput, runProcess } from '../src/process/run-process.js';
import { author, repository, temporary } from './helpers.js';
import { withHub } from './hub-fixture.js';

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, mkdtemp: vi.fn(actual.mkdtemp), rename: vi.fn(actual.rename), rm: vi.fn(actual.rm) };
});

test('Git pins locale, durability and personal files, with a stable absent hook path and no per-call temporary directory', async () => {
  const path = await temporary();
  await repository(path);
  vi.mocked(mkdtemp).mockClear();
  const hooks: string[] = [];
  const git = createGit({ gitDir: join(path, '.git'), workTree: path, redact: rawOutput,
    env: { ...process.env, LC_ALL: 'fr_FR', LANGUAGE: 'fr' }, runner: async options => {
      expect(options.env).toMatchObject({ LC_ALL: 'C', LANGUAGE: 'C', GIT_CONFIG_GLOBAL: '/dev/null' });
      expect(options.args).toEqual(expect.arrayContaining(['core.fsync=all', 'core.excludesFile=', 'core.attributesFile=']));
      const hook = options.args.find(arg => arg.startsWith('core.hooksPath='))?.slice('core.hooksPath='.length);
      if (!hook) throw new Error('Missing isolated hook path');
      await expect(lstat(hook)).rejects.toMatchObject({ code: 'ENOENT' });
      hooks.push(hook);
      return runProcess(options);
    } });
  expect(await git.run(['config', '--get', 'core.fsync'])).toBe('all\n');
  await git.resolveCommit('HEAD');
  expect(hooks[0]).toBe(hooks[1]);
  expect(mkdtemp).not.toHaveBeenCalled();
});

test('temporary cleanup failures preserve Git success and the original error and remain recoverable', async () => {
  await withHub(async ({ hub, root, sha }) => {
    const folder = await hub.folder(sha, { root, label: 'cleanup' });
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const failed: string[] = [];
    const cleanup = vi.mocked(rm).mockImplementation((path, options) => {
      if (/^ripcord-index-[A-Za-z\d]{6}$/u.test(basename(String(path)))) {
        expect(options).toMatchObject({ maxRetries: 3 });
        failed.push(String(path));
        return Promise.reject(new Error('file in use'));
      }
      return actual.rm(path, options);
    });
    try {
      const saved = await hub.snapshot(folder, { parent: sha, message: 'saved', author });
      expect(saved.commit).toMatch(/^[a-f\d]{40,64}$/u);
      await expect(hub.compose({ base: 'f'.repeat(40), take: [], message: 'bad', author })).rejects.toBeInstanceOf(GitError);
      expect(warning).toHaveBeenCalledTimes(2);
      expect(failed).toHaveLength(2);
    } finally { cleanup.mockRestore(); warning.mockRestore(); }
    expect((await hub.recover()).toSorted((a, b) => a.localeCompare(b))).toEqual(failed.toSorted((a, b) => a.localeCompare(b)));
    expect(await hub.close(folder)).toEqual({ removed: true });
  });
});

test('finishing a clone retries transient Windows rename failures', async () => {
  const path = await temporary();
  const source = join(path, 'source');
  const destination = join(path, 'hub.git');
  await mkdir(source);
  const mocked = vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EPERM' }))
    .mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' }));
  try {
    const before = mocked.mock.calls.length;
    await finishClone(source, destination);
    expect(mocked.mock.calls.length - before).toBe(3);
    expect((await lstat(destination)).isDirectory()).toBe(true);
  } finally { mocked.mockRestore(); }
});
