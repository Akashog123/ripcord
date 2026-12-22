import { mkdir, rename, rm, writeFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { finishClone } from '../src/git/hub-files.js';
import { recoverHub } from '../src/git/recover.js';
import { temporary } from './helpers.js';

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, rm: vi.fn(actual.rm), rename: vi.fn(actual.rename) };
});

test.each(['EBUSY', 'EPERM', 'EACCES'])('recovery retries %s instead of abandoning a busy index lock', async code => {
  const path = await temporary();
  const lock = join(path, 'index.lock');
  await writeFile(lock, 'unfinished checkout');
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  let attempts = 0;
  const spy = vi.mocked(rm).mockImplementation((target, options) => {
    if (String(target) === lock && ++attempts <= 4) return Promise.reject(Object.assign(new Error('busy'), { code }));
    return actual.rm(target, options);
  });
  try {
    expect(await recoverHub(path)).toEqual([lock]);
    expect(attempts).toBe(5);
    await expect(lstat(lock)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally { spy.mockRestore(); }
});

test('recovery keeps retrying past ten seconds but surfaces the original error after thirty', async () => {
  const path = await temporary();
  const lock = join(path, 'index.lock');
  await writeFile(lock, 'unfinished');
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const failure = Object.assign(new Error('still busy'), { code: 'EBUSY' });
  let time = 0;
  let attempts = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => time);
  const spy = vi.mocked(rm).mockImplementation((target, options) => {
    if (String(target) !== lock) return actual.rm(target, options);
    attempts++;
    time += 10_000;
    return Promise.reject(failure);
  });
  try {
    await expect(recoverHub(path)).rejects.toBe(failure);
    expect(attempts).toBe(3);
    expect(await lstat(lock)).toMatchObject({ size: 10 });
  } finally { clock.mockRestore(); spy.mockRestore(); }
});

test('finishing a clone tolerates a scanner holding the destination for more than one hundred milliseconds', async () => {
  const path = await temporary();
  const source = join(path, 'finished');
  const destination = join(path, 'hub.git');
  await mkdir(source);
  await writeFile(join(source, 'precious'), 'complete');
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const started = performance.now();
  let attempts = 0;
  const spy = vi.mocked(rename).mockImplementation((from, to) => {
    attempts++;
    if (performance.now() - started < 125) return Promise.reject(Object.assign(new Error('scanner'), { code: attempts % 2 ? 'EPERM' : 'EBUSY' }));
    return actual.rename(from, to);
  });
  try {
    await finishClone(source, destination);
    expect(performance.now() - started).toBeGreaterThanOrEqual(125);
    expect(attempts).toBeGreaterThanOrEqual(2);
    expect((await lstat(destination)).isDirectory()).toBe(true);
    await expect(lstat(source)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally { spy.mockRestore(); }
});

test('finishing a clone stops at ten seconds and preserves a completed source on failure', async () => {
  const path = await temporary();
  const source = join(path, 'finished');
  await mkdir(source);
  let time = 0;
  const failure = Object.assign(new Error('scanner'), { code: 'EPERM' });
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => time);
  const spy = vi.mocked(rename).mockImplementation(() => { time += 5_000; return Promise.reject(failure); });
  try {
    await expect(finishClone(source, join(path, 'hub.git'))).rejects.toBe(failure);
    expect(time).toBe(10_000);
    expect((await lstat(source)).isDirectory()).toBe(true);
  } finally { clock.mockRestore(); spy.mockRestore(); }
});
