import { describe, expect, it } from 'vitest';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { timelineBars, timelineHours } from '../src/report/timeline.js';
import { emptyNight, fullNight, makeCard } from './fixtures/report-night.js';

const instant = (minutes: number): string => new Date(Date.UTC(2026, 11, 22, 0, minutes)).toISOString();
function busyNight() {
  let seed = 20261222;
  const random = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  const ends = [0, 0];
  const cards = Array.from({ length: 125 }, (_, index) => makeCard(index + 1, index % 3 === 0 ? 'gave_up' : 'ready'));
  const spans = cards.map((card, index) => {
    const worker = index % 2;
    const from = (ends[worker] ?? 0) + random() * 2;
    const to = from + 1 + random() * 5;
    ends[worker] = to;
    return { name: card.name, from: instant(from), to: instant(to) };
  });
  return { ...fullNight(), started: instant(0), ended: instant(Math.max(...ends)), cards, spans, restarts: [], outages: [] };
}

describe('the recorded night timeline', () => {
  it('packs 125 seeded random spans from two workers into two non-overlapping rows', () => {
    const facts = busyNight();
    const bars = timelineBars(facts);
    expect(bars).toHaveLength(125);
    expect(new Set(bars.map((bar) => bar.row)).size).toBe(2);
    for (const row of [0, 1]) {
      const entries = bars.filter((bar) => bar.row === row);
      entries.slice(1).forEach((bar, index) => { expect(bar.from).toBeGreaterThanOrEqual(entries[index]?.to ?? Infinity); });
    }
    const document = renderHtml(facts);
    const widths = Array.from(document.matchAll(/class="bar [^"]+"[^>]* width="([^"]+)"/gu), (match) => Number.parseFloat(match[1] ?? ''));
    expect(widths).toHaveLength(125);
    const minimum = Number(/<svg[^>]*style="min-width:(\d+)px"/u.exec(document)?.[1]);
    for (const width of widths) expect(width / 100 * minimum).toBeGreaterThanOrEqual(3 - 1e-9);
    expect(document).toContain('.timeline{overflow-x:auto;max-width:100%');
    expect(document).toContain('.timeline svg{display:block;min-width:100%}');
  });

  it('puts a span crossing local midnight in the finishing hour and keeps touching bars on one row', () => {
    const first = makeCard(1, 'ready'), second = makeCard(2, 'gave_up');
    const facts = { ...emptyNight(), canary: fullNight().canary, utcOffsetMinutes: 330,
      started: '2026-12-21T18:20:00Z', ended: '2026-12-21T18:45:00Z', cards: [first, second], spans: [
        { name: first.name, from: '2026-12-21T18:25:00Z', to: '2026-12-21T18:35:00Z' },
        { name: second.name, from: '2026-12-21T18:35:00Z', to: '2026-12-21T18:40:00Z' },
      ] };
    expect(timelineBars(facts).map((bar) => bar.row)).toEqual([0, 0]);
    expect(timelineHours(facts)).toMatchObject([
      { label: '2026-12-21 23:00', finished: 0, ready: 0 },
      { label: '2026-12-22 00:00', finished: 2, ready: 1 },
    ]);
    expect(renderHtml(facts)).toContain('>00:00</text>');
    expect(renderMarkdown(facts)).toContain('| 2026-12-22 00:00 | 2 | 1 |');
  });

  it('shows restart seconds, dated outage bands, outcome titles and links to each card', () => {
    const card = makeCard(1, 'ready');
    const facts = { ...fullNight(), started: instant(0), ended: instant(60), cards: [card],
      spans: [{ name: card.name, from: instant(5), to: instant(20) }],
      restarts: [{ at: instant(15), downMinutes: 9 / 60, interrupted: [{ item: card.name, step: 'suite' }], kept: 157 }],
      outages: [{ service: 'SonarQube', minutes: 12, from: instant(20), to: instant(32) }] };
    const document = renderHtml(facts), md = renderMarkdown(facts);
    expect(document).toContain('role="img" aria-label="1 finished change');
    expect(document).toContain('class="bar ready"');
    expect(document).toContain('href="#' + card.name + '"');
    expect(document).toContain('id="' + card.name + '"');
    expect(document).toContain('<title>#7381 Example change 1: ready, 00:05 to 00:20</title>');
    expect(document).toContain('<g class="restart">');
    expect(document).toContain('last sign of life 00:14, back at 00:15 (9 s later)');
    expect(document).toContain('<rect class="outage"');
    expect(md).toContain('last sign of life 00:14, back at 00:15 (9 s later), 157 finished steps kept, 1 started again; SonarQube was not reachable for 12 min');
    expect(document).toContain('<title>last sign of life 00:14, back at 00:15 (9 s later), 157 finished steps kept, 1 started again</title>');
    expect(document).toContain('>last sign of life 00:14, back at 00:15 (9 s later)</text>');
    expect(md).toContain('| 2026-12-22 00:00 | 1 | 1 |');
    const blocked = renderHtml({ ...facts, canary: { ...facts.canary, result: 'unknown' as const } });
    expect(blocked).toContain('class="bar refused"');
    expect(blocked).not.toContain('class="bar ready"');
  });

  it('keeps unknown durations unknown in both timeline formats', () => {
    const card = makeCard(1, 'ready');
    const facts = { ...fullNight(), started: instant(0), ended: instant(60), cards: [card],
      spans: [{ name: card.name, from: instant(5), to: instant(20) }],
      restarts: [{ at: instant(15), downMinutes: null, interrupted: [], kept: 0 }],
      outages: [{ service: 'Models', minutes: null, from: instant(20) }] };
    for (const output of [renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('back at 00:15 (after an unknown time)');
      expect(output).toContain('The model server was not reachable, length not known');
      expect(output).toContain('end not recorded');
      expect(output).not.toMatch(/unknown min|back after 0|not reachable for 0/u);
    }
    expect(renderHtml(facts)).not.toContain('<rect class="outage"');
  });

  it('labels a short night without extending the axis and renders one uninterrupted Markdown table', () => {
    const card = makeCard(1, 'ready');
    const facts = { ...fullNight(), utcOffsetMinutes: 330, started: instant(36), ended: instant(55), cards: [card],
      spans: [{ name: card.name, from: instant(40), to: instant(50) }], restarts: [], outages: [] };
    const document = renderHtml(facts);
    expect(document).toContain('>06:10</text>');
    expect(document).not.toContain('>06:00</text>');
    expect(document).toContain('2 h 14 min worked, 4 h 29 min idle, no restarts');
    const table = renderMarkdown(facts).split('## The night, hour by hour\n\n')[1]?.split('\n\n')[0] ?? '';
    expect(table.split('\n')).toEqual([
      '| Hour | Changes finished | Of these ready | What else happened |',
      '| --- | --- | --- | --- |',
      '| 2026-12-22 06:00 | 1 | 1 |  |',
    ]);
  });

  it('omits the picture and hour table without usable spans', () => {
    const facts = fullNight();
    for (const spans of [undefined, [], [{ name: 'absent', from: instant(0), to: instant(1) }],
      [{ name: facts.cards[0]?.name ?? '', from: 'bad', to: instant(1) }]]) {
      const input = spans === undefined ? facts : { ...facts, spans };
      expect(renderHtml(input)).not.toContain('<svg');
      expect(renderMarkdown(input)).not.toContain('## The night, hour by hour');
    }
  });

  it('escapes SVG evidence and cannot turn change names into attributes or script links', () => {
    const card = makeCard(1, 'gave_up', { name: 'c-\"><script>bad</script>', title: '<script>bad</script>\n" onload="bad' });
    const facts = { ...fullNight(), started: instant(0), ended: instant(60), cards: [card],
      spans: [{ name: card.name, from: instant(0), to: instant(1) }] };
    const svg = renderHtml(facts).split('<svg')[1]?.split('</svg>')[0] ?? '';
    expect(svg).toContain('class="bar refused"');
    expect(svg).toContain('&lt;script&gt;bad&lt;/script&gt;\\n&quot; onload=&quot;bad');
    expect(svg).toContain('href="#c-%22%3E%3Cscript%3Ebad%3C%2Fscript%3E"');
    expect(svg).not.toMatch(/<script|\sonload="|href="javascript:/u);
  });
});
