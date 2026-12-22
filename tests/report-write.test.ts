import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRedactor } from '../src/redact.js';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { renderHtml, renderMarkdown, writeReports } from '../src/report/index.js';
import { emptyNight, fullNight } from './fixtures/report-night.js';

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});
async function temporary(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'ripcord-report-'));
  folders.push(folder);
  return folder;
}

describe('report files', () => {
  it('records local time and its offset in an Asia/Kolkata child process', async () => {
    const folder = await temporary();
    const env: NodeJS.ProcessEnv = { TZ: 'Asia/Kolkata', TEMP: tmpdir(), TMP: tmpdir() };
    if (process.env.SystemRoot !== undefined) env.SystemRoot = process.env.SystemRoot;
    const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./fixtures/report-timezone-child.ts', import.meta.url)), folder], {
      cwd: fileURLToPath(new URL('..', import.meta.url)), env, shell: false, encoding: 'utf8', timeout: 30_000,
    });
    const redact = createRedactor([]);
    expect(redact(child.stderr)).toBe('');
    expect(child.error).toBeUndefined();
    expect(child.status).toBe(0);
    const output = redact(child.stdout);
    expect(output).toContain('Report written at: 2026-12-22T03:12:00+05:30');
    expect(output).toContain('This night had not ended when this report was written, at 03:12.');
  });
  it('writes both filenames, replaces older reports and leaves no temporary files', async () => {
    const folder = join(await temporary(), 'night');
    const first = fullNight();
    const paths = await writeReports(first, folder);
    expect(paths).toEqual({ markdown: join(folder, 'MORNING_REPORT.md'), html: join(folder, 'morning-report.html') });
    expect(await readFile(paths.markdown, 'utf8')).toBe(renderMarkdown(first));
    expect(await readFile(paths.html, 'utf8')).toBe(renderHtml(first));
    const second = emptyNight();
    await writeReports(second, folder);
    expect(await readFile(paths.markdown, 'utf8')).toBe(renderMarkdown(second));
    expect(await readFile(paths.html, 'utf8')).toBe(renderHtml(second));
    expect((await readdir(folder)).sort((a, b) => a.localeCompare(b))).toEqual(['MORNING_REPORT.md', 'morning-report.html']);
  });

  it('propagates rename failures and removes its temporary files', async () => {
    const folder = await temporary();
    await mkdir(join(folder, 'morning-report.html'));
    await expect(writeReports(fullNight(), folder)).rejects.toThrow();
    expect((await readdir(folder)).filter((file) => file.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses drill output beneath runs before creating it', async () => {
    const root = await temporary();
    const facts = { ...fullNight(), mode: 'drill' as const };
    await expect(writeReports(facts, join(root, 'runs', 'night'))).rejects.toThrow('DRILL');
    expect(await readdir(root)).toEqual([]);
    await expect(writeReports(facts, join(root, 'Runs'))).rejects.toThrow('DRILL');
  });
});
