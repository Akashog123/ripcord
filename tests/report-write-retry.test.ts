import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeReports } from '../src/report/index.js';
import { retryBusy } from '../src/git/hub-files.js';
import { fullNight } from './fixtures/report-night.js';

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, rename: vi.fn(actual.rename), stat: vi.fn(actual.stat) };
});
const folders: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(rename).mockReset();
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  vi.mocked(rename).mockImplementation(actual.rename);
  vi.mocked(stat).mockReset();
  vi.mocked(stat).mockImplementation(actual.stat);
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});
async function temporary(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'ripcord-report-retry-'));
  folders.push(folder);
  return folder;
}

describe('report recovery', () => {
  it.each(['MORNING_REPORT.md', 'morning-report.html'])('retries a busy rename of %s and finishes both files', async (target) => {
    const folder = await temporary();
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let blocked = false;
    vi.mocked(rename).mockImplementation(async (source, destination) => {
      if (basename(String(destination)) === target && !blocked) {
        blocked = true;
        throw Object.assign(new Error('Open in another program'), { code: 'EBUSY' });
      }
      return actual.rename(source, destination);
    });
    const paths = await writeReports(fullNight(), folder);
    expect(blocked).toBe(true);
    expect(rename).toHaveBeenCalledTimes(3);
    expect(await readFile(paths.markdown, 'utf8')).toContain('# 2 tested rollbacks are waiting, 1 of them beyond what Git can undo');
    expect(await readFile(paths.html, 'utf8')).toContain('<h1>2 tested rollbacks are waiting, 1 of them beyond what Git can undo</h1>');
    expect((await readdir(folder)).sort((a, b) => a.localeCompare(b))).toEqual(['MORNING_REPORT.md', 'morning-report.html']);
  });
  it('removes only matching stale regular temporary files at startup', async () => {
    const folder = await temporary();
    const stale = ['MORNING_REPORT.md.old.tmp', 'morning-report.html.old.tmp'];
    const keep = ['MORNING_REPORT.md.active.tmp', 'morning-report.html.active.tmp', 'MORNING_REPORT.md.tmp', 'morning-report.html.tmp', 'MORNING_REPORT.md.old.tmp.extra', 'other.old.tmp', 'morning-reportXhtml.old.tmp'];
    await Promise.all([...stale, ...keep].map((name) => writeFile(join(folder, name), 'untouched')));
    const old = new Date(Date.now() - 120_000);
    await Promise.all(stale.map((name) => utimes(join(folder, name), old, old)));
    await mkdir(join(folder, 'MORNING_REPORT.md.directory.tmp'));
    await writeReports(fullNight(), folder);
    const names = await readdir(folder);
    for (const name of stale) expect(names).not.toContain(name);
    for (const name of [...keep, 'MORNING_REPORT.md.directory.tmp']) expect(names).toContain(name);
    for (const name of keep) expect(await readFile(join(folder, name), 'utf8')).toBe('untouched');
  });
  it('does not remove a concurrent writer\'s new temporary files', async () => {
    const folder = await temporary();
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let secondWriterRan = false;
    vi.mocked(rename).mockImplementation(async (source, destination) => {
      if (!secondWriterRan) {
        secondWriterRan = true;
        await writeReports(fullNight(), folder);
      }
      return actual.rename(source, destination);
    });
    await writeReports(fullNight(), folder);
    expect(secondWriterRan).toBe(true);
    expect(await readdir(folder)).toHaveLength(2);
  });
  it('ignores a temporary file removed between listing and stat', async () => {
    const folder = await temporary();
    const file = join(folder, 'MORNING_REPORT.md.racing.tmp');
    await writeFile(file, 'gone');
    vi.mocked(stat).mockImplementationOnce(async () => {
      await rm(file);
      throw Object.assign(new Error('Gone'), { code: 'ENOENT' });
    });
    await expect(writeReports(fullNight(), folder)).resolves.toHaveProperty('markdown');
  });
  it('propagates non-ENOENT cleanup failures', async () => {
    const folder = await temporary();
    await writeFile(join(folder, 'MORNING_REPORT.md.denied.tmp'), 'held');
    const error = Object.assign(new Error('Denied'), { code: 'EACCES' });
    vi.mocked(stat).mockRejectedValueOnce(error);
    await expect(writeReports(fullNight(), folder)).rejects.toBe(error);
  });
  it.each(['EBUSY', 'EPERM', 'EACCES'])('stops retrying %s at the requested five-second deadline', async (code) => {
    const error = Object.assign(new Error('Still held open'), { code });
    const operation = vi.fn<() => Promise<void>>().mockRejectedValue(error);
    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValueOnce(4_999).mockReturnValue(5_000);
    await expect(retryBusy(operation, 5_000)).rejects.toBe(error);
    expect(operation).toHaveBeenCalledTimes(2);
  });
});
