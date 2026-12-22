import { readFile } from 'node:fs/promises';
import { writeReports } from '../../src/report/index.js';
import { emptyNight } from './report-night.js';

const NativeDate = Date;
Object.defineProperty(globalThis, 'Date', { value: class extends NativeDate {
  constructor(value?: string | number) { super(value ?? '2026-12-21T21:42:00Z'); }
  static override now(): number { return NativeDate.parse('2026-12-21T21:42:00Z'); }
} });
const folder = process.argv[2];
if (folder === undefined) throw new Error('Missing output directory');
const facts = emptyNight();
delete facts.writtenAt;
facts.ended = null;
const paths = await writeReports(facts, folder);
const text = await readFile(paths.markdown, 'utf8');
process.stdout.write(text);
