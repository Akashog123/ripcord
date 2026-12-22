import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { ReportFacts } from './types.js';
import { renderHtml, renderMarkdown } from './render.js';
import { retryBusy } from '../git/hub-files.js';
import { reportTimestamp } from './time.js';

export type { Outcome, CommitRef, Card, ReportFacts } from './types.js';
export { summarize, type Summary } from './summarize.js';
export { renderCard } from './card.js';
export { renderHtml, renderMarkdown } from './render.js';

async function removeOldTemporary(file: string, cutoff: number): Promise<void> {
  try {
    if ((await stat(file)).mtimeMs < cutoff) await rm(file, { force: true });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
}
async function removeStale(directory: string): Promise<void> {
  const cutoff = Date.now() - 60_000;
  const files = await readdir(directory, { withFileTypes: true });
  await Promise.all(files.filter((file) => file.isFile() && /^(?:MORNING_REPORT\.md|morning-report\.html)\.[^/\\]*\.tmp$/u.test(file.name))
    .map((file) => removeOldTemporary(join(directory, file.name), cutoff)));
}
export async function writeReports(facts: ReportFacts, folder: string): Promise<{ markdown: string; html: string }> {
  const directory = resolve(folder);
  if (facts.mode === 'drill' && directory.split(sep).some((part) => part.toLowerCase() === 'runs')) {
    throw new Error('DRILL reports cannot be written to runs. Choose a drill folder.');
  }
  const markdown = join(directory, 'MORNING_REPORT.md');
  const html = join(directory, 'morning-report.html');
  const suffix = `.${randomUUID()}.tmp`;
  const markdownTemp = markdown + suffix;
  const htmlTemp = html + suffix;
  const recorded = { ...facts, writtenAt: facts.writtenAt ?? reportTimestamp(new Date().toISOString(), facts.utcOffsetMinutes) ?? new Date().toISOString() };
  const markdownText = renderMarkdown(recorded);
  const htmlText = renderHtml(recorded);
  await mkdir(directory, { recursive: true });
  await removeStale(directory);
  try {
    await writeFile(markdownTemp, markdownText, { encoding: 'utf8', flag: 'wx' });
    await writeFile(htmlTemp, htmlText, { encoding: 'utf8', flag: 'wx' });
    await retryBusy(() => rename(markdownTemp, markdown), 5_000);
    await retryBusy(() => rename(htmlTemp, html), 5_000);
  } finally {
    await Promise.all([rm(markdownTemp, { force: true }), rm(htmlTemp, { force: true })]);
  }
  return { markdown, html };
}
