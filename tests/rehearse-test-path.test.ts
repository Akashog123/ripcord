import { lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { Verdict } from '../src/durable/errors.js';
import { putTestFile, readTestFile } from '../src/rehearse/test-path.js';
import { withDirectory } from './fixtures/repo.js';

vi.mock('node:fs/promises', async original => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, lstat: vi.fn(actual.lstat), readFile: vi.fn(actual.readFile),
    writeFile: vi.fn(actual.writeFile), rm: vi.fn(actual.rm) };
});
const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');

test.each(['file', 'directory'] as const)('Test reads, writes and deletes refuse a linked %s before touching it', async kind => {
  await withDirectory(async root => {
    const directory = join(root, 'test');
    const path = join(directory, 'a.mjs');
    await actual.mkdir(directory);
    await actual.writeFile(path, 'untouched');
    const link = kind === 'file' ? path : directory;
    vi.mocked(lstat).mockImplementation(async value => {
      const stat = await actual.lstat(value);
      if (resolve(String(value)) === link) stat.isSymbolicLink = () => true;
      return stat;
    });
    await expect(readTestFile(root, 'test/a.mjs')).rejects.toThrow(Verdict);
    await expect(putTestFile(root, 'test/a.mjs', 'replacement')).rejects.toThrow('this test file is a link');
    await expect(putTestFile(root, 'test/a.mjs', null)).rejects.toThrow(Verdict);
    expect(readFile).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
    expect(rm).not.toHaveBeenCalled();
    expect(await actual.readFile(path, 'utf8')).toBe('untouched');
  });
});

test('A regular test file can be read, replaced and removed', async () => {
  vi.mocked(lstat).mockImplementation(actual.lstat);
  await withDirectory(async root => {
    await putTestFile(root, 'test/a.mjs', 'before');
    expect(await readTestFile(root, 'test/a.mjs')).toBe('before');
    await putTestFile(root, 'test/a.mjs', 'after');
    expect(await readTestFile(root, 'test/a.mjs')).toBe('after');
    await putTestFile(root, 'test/a.mjs', null);
    expect(await readTestFile(root, 'test/a.mjs')).toBeNull();
  });
});
