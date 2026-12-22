import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderHtml, renderMarkdown } from '../../src/report/index.js';
import { fullNight } from './report-night.js';

const facts = fullNight();
await writeFile(join(import.meta.dirname, 'report-night.md'), renderMarkdown(facts), 'utf8');
await writeFile(join(import.meta.dirname, 'report-night.html'), renderHtml(facts), 'utf8');
