import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRedactor } from '../src/redact.js';
import { renderCard, renderHtml, renderMarkdown, type ReportFacts } from '../src/report/index.js';
import { reportTime, reportTimestamp, timeZone } from '../src/report/time.js';
import { reference } from '../src/report/names.js';
import { plainText } from '../src/report/presentation.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

const fixture = (name: string): URL => new URL('./fixtures/' + name, import.meta.url);
function inZone(zone: string): string {
  const env: NodeJS.ProcessEnv = { TZ: zone, TEMP: tmpdir(), TMP: tmpdir() };
  if (process.env.SystemRoot !== undefined) env.SystemRoot = process.env.SystemRoot;
  const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(fixture('report-zone-child.ts'))], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), env, shell: false, encoding: 'utf8', timeout: 30_000,
  });
  const redact = createRedactor([]);
  expect(child.error).toBeUndefined();
  expect(redact(child.stderr)).toBe('');
  expect(child.status).toBe(0);
  return redact(child.stdout);
}

describe('two-minute report design', () => {
  it('stores both real-night formats without changing the facts', async () => {
    const facts = JSON.parse(await readFile(fixture('report-real.json'), 'utf8')) as ReportFacts;
    const before = structuredClone(facts);
    expect(renderMarkdown(facts)).toBe(await readFile(fixture('report-real.md'), 'utf8'));
    expect(renderHtml(facts)).toBe(await readFile(fixture('report-real.html'), 'utf8'));
    expect(facts).toEqual(before);
  });

  it('orders the first screen, night, useful tables and folded evidence', () => {
    const card = makeCard(1, 'ready');
    const facts = { ...fullNight(), cards: [card], spans: [{ name: card.name, from: fullNight().started, to: fullNight().ended ?? '' }] };
    const document = renderHtml(facts);
    const order = ['class="brand"', '<h1>', 'Nothing was merged.', 'class="numbers"', '<h2>The night</h2>',
      '<h2>Pull these if you must</h2>', '<h2>3:40 AM confessions</h2>', '<h2>The numbers</h2>', 'class="vitals"', '<h2>The cards</h2>', '<h2>How to check this report</h2>'];
    order.slice(1).forEach((text, index) => { expect(document.indexOf(text)).toBeGreaterThan(document.indexOf(order[index] ?? '')); });
    const md = renderMarkdown(facts);
    expect(md).toContain("**1** ready · **0** Git could not do · **1** changes looked at · spent (estimated) **$1.14**");
    expect(md.indexOf('## The night, hour by hour')).toBeLessThan(md.indexOf('## Pull these if you must'));
    expect(document).not.toContain('<h2>Do not pull these</h2>');
    expect(document).not.toContain('<h2>No test would notice</h2>');
    expect(document).toContain(':focus-visible{outline:3px solid');
    expect(document).toContain('font-variant-numeric:tabular-nums');
    expect(renderHtml({ ...facts, mode: 'drill' })).toContain('<p class="brand">DRILL RIPCORD');
  });

  it('says the outcome once, removes only its own trailing number and limits noticed tests', () => {
    const card = makeCard(1, 'ready', { title: 'Fix trailers (#7381)', sentence: 'Tested rollback. Tested rollback. 2 tests notice it.',
      noticed: Array.from({ length: 17 }, (_, index) => ({ file: 'test.ts', name: 'witness-' + String(index) })) });
    const facts = { ...fullNight(), cards: [card] };
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).not.toContain('Tested rollback.');
      expect(output).toContain('2 tests notice it.');
      expect(output).not.toContain('Fix trailers (#7381)');
      expect(output).toContain('witness-4');
      expect(output).not.toContain('witness-5');
      expect(output).toContain('and 12 more');
    }
    expect(plainText(reference({ ...card, title: 'Fix trailers (#9999)' }))).toBe('#7381 Fix trailers (#9999)');
    expect(plainText(reference({ ...card, pr: null }))).toBe(card.commit.slice(0, 10) + ' Fix trailers (#7381)');
    const document = renderHtml(facts);
    expect(document).toContain('<p>Tests that notice this undo:</p><ul><li>test.ts: witness-0</li>');
    for (const title of ['How it was made', 'What was checked', 'Where it is', 'The change']) {
      expect(renderHtml(fullNight())).toContain('<dt>' + title + '</dt><dd>');
      expect(renderMarkdown(fullNight())).toContain('**' + title + '**');
    }
    expect(renderHtml(fullNight())).toContain('<blockquote>Tirion&#39;s words, not checked by us:');
  });

  it('explains every scope code and prints an unknown code as escaped code', () => {
    const facts = { ...fullNight(), cards: [], confessions: [], lessons: [], scope: { taken: 0, left: { 'no-source': 98, title: 32, 'no-tests': 12, old: 52, 'branch-merge': 7, limit: 8, 'too-large': 9, '<odd>': 6 } } };
    const md = renderMarkdown(facts), document = renderHtml(facts);
    for (const text of ['98 changes touch no source file and were left out.', '32 changes are releases, chores or earlier reverts and were left out.', '12 changes change no test and were left out.', '52 changes are older than the window and were left out.',
      '7 changes are merge commits and were left out. Their parts were looked at one by one.', '8 changes are above the limit for one night and were left out.', '9 changes are too large to read and were left out.']) {
      expect(md).toContain(text);
      expect(document).toContain(text);
    }
    expect(md).toContain('6 changes were left out: <code>&lt;odd&gt;</code>.');
    expect(document).toContain('6 changes were left out: <code>&lt;odd&gt;</code>.');
  });

  it('explains removed older lines without inventing inspector coverage', () => {
    const card = makeCard(1, 'ready', { olderLost: [{ file: 'old.ts', line: 1, text: 'old();' }], inspector: {
      verdict: 'no_objection', text: null, withdrawn: null, sawWholeDiff: true,
    } });
    expect(renderCard(card, fullNight())).toContain('This undo also takes out 1 line that is older than the change.\nThe inspector saw it and had no objection.');
    for (const inspector of [null, { ...card.inspector, verdict: 'objection' as const, text: null, withdrawn: null, sawWholeDiff: true },
      { verdict: 'no_objection' as const, text: null, withdrawn: null, sawWholeDiff: false }]) {
      expect(renderCard({ ...card, inspector }, fullNight())).not.toContain('The inspector saw it and had no objection.');
    }
  });

  it('keeps punctuation outside the copyable undo command in the checking steps', () => {
    const card = makeCard(1, 'ready', { final: 'a'.repeat(40),
      pull: { number: 42, url: 'https://github.com/test/repo/pull/42', draft: false } });
    const facts = { ...fullNight(), cards: [card] };
    for (const output of [renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('<code>npx ripcord undo ' + String(card.pr) + '</code> This checks everything again and asks before it merges.');
      expect(output).not.toContain('npx ripcord undo ' + String(card.pr) + '.');
    }
  });

  it('groups repeated events and caps confessions at twelve entries with a log count', () => {
    const facts = { ...fullNight(), cards: [], lessons: [], baseline: null, scope: { taken: 0, left: {} }, outages: [], idleMinutes: 0,
      confessions: Array.from({ length: 14 }, (_, index) => ({ kind: 'unavailable', item: null, at: new Date(Date.UTC(2026, 11, 22, 15, index)).toISOString(), text: 'The model server was overloaded.' })) };
    const grouped = renderMarkdown(facts).split('## 3:40 AM confessions')[1]?.split('## The numbers')[0] ?? '';
    expect(grouped).toContain('The model server was overloaded 14 times between 15:00 and 15:13. Those changes waited and were not tried again before the end.');
    const distinct = { ...facts, confessions: facts.confessions.map((entry, index) => ({ ...entry, text: 'Distinct warning ' + String(index) + '.' })) };
    const text = renderMarkdown(distinct).split('## 3:40 AM confessions')[1]?.split('## The numbers')[0] ?? '';
    expect(text.match(/^- /gmu)).toHaveLength(6);
    expect(text).toContain('and 10 more, listed in the technical details');
  });

  it('uses only the recorded offset, with an explicit UTC fallback, in every format and process', () => {
    expect(reportTime('2026-12-21T21:42:00Z', 330)).toBe('2026-12-22 03:12');
    expect(reportTimestamp('2026-12-21T21:42:00Z', 330)).toBe('2026-12-22T03:12:00+05:30');
    expect(reportTime('2026-12-22T00:15:00Z', -210)).toBe('2026-12-21 20:45');
    expect(timeZone(-210)).toBe('Times are UTC-03:30');
    expect(renderMarkdown(fullNight())).toContain('Times are UTC (recorded offset missing).');
    expect(inZone('Asia/Kolkata')).toBe(inZone('America/New_York'));
  });
});
