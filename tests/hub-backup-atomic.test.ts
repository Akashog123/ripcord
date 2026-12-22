import { mkdir, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { saveConfig } from '../src/git/hub-config.js';
import { temporary } from './helpers.js';

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, open: vi.fn(actual.open), rename: vi.fn(actual.rename) };
});

const config = '[core]\n bare = true\n[remote "origin"]\n url = fixture\n';
const git = { run: vi.fn(() => Promise.resolve('')), resolveCommit: vi.fn(() => Promise.resolve('')) };

async function fixture() {
  const path = join(await temporary(), 'hub.git');
  await mkdir(path);
  await writeFile(join(path, 'config'), config);
  return path;
}

test('a config backup is flushed and closed before its random sibling is renamed into place', async () => {
  const path = await fixture();
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const events: string[] = [];
  const opens = vi.mocked(open).mockImplementation(async (file, flags, mode) => {
    const handle = await actual.open(file, flags, mode);
    const sync = handle.sync.bind(handle);
    const close = handle.close.bind(handle);
    vi.spyOn(handle, 'sync').mockImplementation(async () => { await sync(); events.push('sync'); });
    vi.spyOn(handle, 'close').mockImplementation(async () => { await close(); events.push('close'); });
    return handle;
  });
  const renames = vi.mocked(rename).mockImplementation(async (from, to) => {
    expect(String(from)).toMatch(/\.config-[a-f\d]{16}\.tmp$/u);
    expect(String(to)).toBe(`${path}.config`);
    expect(events).toEqual(['sync', 'close']);
    await expect(readFile(`${path}.config`)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(from, 'utf8')).toBe(config);
    await actual.rename(from, to);
  });
  try {
    await saveConfig(git, path);
    expect(await readFile(`${path}.config`, 'utf8')).toBe(config);
    expect(renames).toHaveBeenCalledOnce();
  } finally { opens.mockRestore(); renames.mockRestore(); }
});

test.each(['writeFile', 'sync'] as const)('an interrupted backup %s never publishes a partial backup', async method => {
  const path = await fixture();
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const failure = new Error('interrupted backup');
  const spy = vi.mocked(open).mockImplementation(async (file, flags, mode) => {
    const handle = await actual.open(file, flags, mode);
    vi.spyOn(handle, method).mockRejectedValue(failure);
    return handle;
  });
  try {
    await expect(saveConfig(git, path)).rejects.toBe(failure);
    await expect(readFile(`${path}.config`)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await readdir(join(path, '..'))).filter(name => name.startsWith('hub.git.config'))).toEqual([]);
  } finally { spy.mockRestore(); }
  await saveConfig(git, path);
  expect(await readFile(`${path}.config`, 'utf8')).toBe(config);
});

test.each(['', '[core]\n bare = true\n', '[remote "origin"]\n url = fixture\n', '[core]\n bare = false\n[remote "origin"]\n'])
('an invalid existing config backup is refused with the folder to delete: %j', async contents => {
  const path = await fixture();
  await writeFile(`${path}.config`, contents);
  await expect(saveConfig(git, path)).rejects.toThrow(`Delete ${path}`);
  expect(await readFile(`${path}.config`, 'utf8')).toBe(contents);
});

test('saving again never overwrites a valid backup with the changed config', async () => {
  const path = await fixture();
  await saveConfig(git, path);
  await writeFile(join(path, 'config'), 'changed');
  await saveConfig(git, path);
  expect(await readFile(`${path}.config`, 'utf8')).toBe(config);
  await rm(join(path, 'config'));
});
