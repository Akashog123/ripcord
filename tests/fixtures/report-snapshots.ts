import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderHtml, renderMarkdown } from '../../src/report/index.js';
import type { ReportFacts } from '../../src/report/index.js';
import { fullNight } from './report-night.js';

const real = JSON.parse(await readFile(join(import.meta.dirname, 'report-real.json'), 'utf8')) as ReportFacts;
for (const [name, facts] of [['report-night', fullNight()], ['report-real', real]] as const) {
  await writeFile(join(import.meta.dirname, name + '.md'), renderMarkdown(facts), 'utf8');
  await writeFile(join(import.meta.dirname, name + '.html'), renderHtml(facts), 'utf8');
}
