import { readFile } from 'node:fs/promises';
import { renderCard, renderHtml, renderMarkdown, writeReports, type ReportFacts } from '../../src/report/index.js';
import { emptyNight } from './report-night.js';

async function writtenReport(folder: string): Promise<string> {
  const NativeDate = Date;
  Object.defineProperty(globalThis, 'Date', { value: class extends NativeDate {
    constructor(value?: string | number) { super(value ?? '2026-12-21T21:42:00Z'); }
    static override now(): number { return NativeDate.parse('2026-12-21T21:42:00Z'); }
  } });
  const facts = emptyNight();
  delete facts.writtenAt;
  facts.ended = null;
  facts.utcOffsetMinutes = 330;
  const paths = await writeReports(facts, folder);
  return readFile(paths.markdown, 'utf8');
}
const folder = process.argv[2];
if (folder === undefined) {
  const facts = JSON.parse(await readFile(new URL('./report-real.json', import.meta.url), 'utf8')) as ReportFacts;
  process.stdout.write(JSON.stringify([renderMarkdown(facts), renderHtml(facts), ...facts.cards.map((card) => renderCard(card, facts))]));
} else {
  process.stdout.write(await writtenReport(folder));
}
