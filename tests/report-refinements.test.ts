import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../src/report/index.js';
import { confessions, uncheckedGroups } from '../src/report/confessions.js';
import { commandTarget } from '../src/report/names.js';
import { timelineTicks } from '../src/report/timeline-axis.js';
import { plainText } from '../src/report/presentation.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

const instant = (minutes: number): string => new Date(Date.UTC(2026, 11, 22, 0, minutes)).toISOString();
function longNight() {
  const cards = Array.from({ length: 118 }, (_, index) => {
    const other = index < 23 ? 'tangled' : 'ready';
    return makeCard(index + 1, index < 11 ? 'brings_back' : other, {
      git: { state: index % 2 === 0 ? 'clean' : 'conflict', conflicts: [] },
    });
  });
  return { ...fullNight(), cards };
}

describe('report refinements for short and long nights', () => {
  it.each(['test/b.mjs', 'b.mjs', 'test/b', 'checks'])('preserves a path at the start of an unchecked heading: %s', first => {
    const card = makeCard(1, 'not_checked', { sentence: `Not checked: ${first}: an older test is missing.` });
    const facts = { ...fullNight(), cards: [card] };
    const expected = first === 'checks' ? 'Checks' : first;
    expect(uncheckedGroups(facts).map(group => plainText(group.heading))).toEqual([`${expected}: an older test is missing (1 change)`]);
  });

  it.each([
    ['terminated. Its evidence could not be read', 'Terminated. Its evidence could not be read'],
    ['test/b.mjs is missing', 'test/b.mjs is missing'],
    ['test\\b.mjs is missing', 'test\\b.mjs is missing'],
    ['test\\folder is missing', 'test\\folder is missing'],
    ['defaced by later work', 'Defaced by later work'],
    ['fastify.js is missing', 'fastify.js is missing'],
    ['abcdef1234 could not be checked', 'abcdef1234 could not be checked'],
    ['c-abcdef1234 could not be checked', 'c-abcdef1234 could not be checked'],
  ])('capitalizes only prose headings: %s', (reason, heading) => {
    const card = makeCard(1, 'not_checked', { sentence: `Not checked: ${reason}.` });
    const facts = { ...fullNight(), cards: [card] };
    expect(uncheckedGroups(facts).map(group => plainText(group.heading))).toEqual([`${heading} (1 change)`]);
  });

  it('reserves a line for every confession group even when mistakes fill the budget', () => {
    const facts = fullNight();
    facts.confessions.push(...Array.from({ length: 20 }, (_, index) => ({ kind: 'step-result', item: null, at: facts.started, text: 'Additional mistake ' + String(index) + '.' })));
    const result = confessions(facts, summarize(facts));
    expect(result.groups.map((group) => group.title)).toEqual([
      'What we got wrong', 'What we could not do', 'What we did not check', 'What was already broken', 'Where the time went',
    ]);
    expect(result.groups.reduce((count, group) => count + group.lines.length, 0)).toBe(12);
    expect(result.empty).toHaveLength(1);
    expect(result.empty.map(value => plainText(value)).join('\n')).not.toContain('more, listed');
    for (const render of [renderHtml, renderMarkdown]) {
      const report = render(facts);
      expect(report).toContain('17 min waiting for the model server');
      expect(report).toContain('more, listed in the technical details');
    }
  });

  it('summarizes danger in one linked line and keeps names in the detailed section', () => {
    const facts = longNight();
    const warning = 'Do not undo 11 of these changes: a known flaw would come back. 12 need another undo first.';
    const md = renderMarkdown(facts), document = renderHtml(facts);
    expect(md).toContain('[**' + warning + '**](#do-not-pull-these)');
    expect(document).toContain('<a href="#do-not-pull-these">' + warning + '</a>');
    expect(document).toContain('<section class="danger" id="do-not-pull-these">');
    const top = md.split('## Pull these if you must')[0] ?? '';
    for (const card of facts.cards.slice(0, 23)) expect(top).not.toContain(card.title);
    const section = md.split('## Do not pull these')[1]?.split('## 3:40 AM confessions')[0] ?? '';
    for (const card of facts.cards.slice(0, 23)) expect(section).toContain(card.title);
  });

  it('puts rollbacks Git could not undo first and folds only the clean group above twelve rows', () => {
    const facts = longNight();
    const count = facts.cards.filter((card) => card.outcome === 'ready' && card.git.state === 'clean').length;
    for (const output of [renderHtml(facts), renderMarkdown(facts)]) {
      const ready = output.split('Pull these if you must')[1]?.split('Do not pull these')[0] ?? '';
      const [first = '', more = ''] = ready.split('<details class="more-ready">');
      expect(more).toContain('<summary>' + String(count) + ' more that Git can undo by itself too</summary>');
      for (const card of facts.cards.filter((card) => card.outcome === 'ready')) {
        const group = card.git.state === 'clean' ? more : first;
        const other = card.git.state === 'clean' ? first : more;
        expect(group).toContain(card.title);
        expect(other).not.toContain(card.title);
      }
    }
    const cards = Array.from({ length: 12 }, (_, index) => makeCard(index + 1, 'ready', {
      git: { state: index === 11 ? 'conflict' : 'clean', conflicts: [] },
    }));
    for (const output of [renderHtml({ ...facts, cards }), renderMarkdown({ ...facts, cards })]) {
      expect(output).not.toContain('class="more-ready"');
      const ready = output.split('Pull these if you must')[1] ?? '';
      expect(ready.indexOf('#7392 Example change 12')).toBeLessThan(ready.indexOf('#7381 Example change 1'));
    }
  });

  it('uses unambiguous original PR numbers, not rollback PR numbers, in all commands', () => {
    const card = makeCard(1, 'ready', { final: 'e'.repeat(40), pull: { number: 9999, url: '', draft: false } });
    const facts = { ...fullNight(), cards: [card] };
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('npx ripcord undo 7381');
      expect(output).not.toContain('npx ripcord undo ' + card.name);
      expect(output).not.toContain('npx ripcord undo 9999');
    }
    expect(commandTarget({ ...card, pr: null }, facts)).toBe(card.name);
    expect(commandTarget(card, { ...facts, changes: [{ ...card }] })).toBe('7381');
    const other = makeCard(2, 'not_checked', { pr: card.pr });
    for (const extra of [{ cards: [card, other] }, { cards: [card], pendingCards: [other] }, { cards: [card], changes: [other] }]) {
      expect(commandTarget(card, extra)).toBe(card.name);
      const ambiguous = { ...facts, ...extra };
      for (const output of [renderCard(card, ambiguous), renderHtml(ambiguous), renderMarkdown(ambiguous)]) {
        expect(output).toContain('npx ripcord undo ' + card.name);
        expect(output).not.toContain('npx ripcord undo 7381');
      }
    }
    expect(renderHtml(facts)).toContain('.undo{display:block;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}');
  });

  it.each([8, 25, 120, 420])('keeps four to nine local labels inside a %s-minute night', (minutes) => {
    const from = Date.parse(instant(6));
    const to = from + minutes * 60_000;
    const ticks = timelineTicks({ from, to }, 330);
    expect(ticks.length).toBeGreaterThanOrEqual(4);
    expect(ticks.length).toBeLessThanOrEqual(9);
    expect(ticks[0]).toBe(from);
    expect(ticks.at(-1)).toBe(to);
    ticks.slice(1).forEach((tick, index) => { expect(tick).toBeGreaterThan(ticks[index] ?? Infinity); });
    for (const tick of ticks) {
      expect(tick).toBeGreaterThanOrEqual(from);
      expect(tick).toBeLessThanOrEqual(to);
    }
  });

  it('fits a short strip to the page and reserves restart space and legend only when needed', () => {
    const card = makeCard(1, 'ready');
    const facts = { ...fullNight(), started: instant(6), ended: null, writtenAt: instant(55), cards: [card],
      spans: [{ name: card.name, from: instant(7), to: instant(14) }], restarts: [], outages: [] };
    const document = renderHtml(facts);
    const svg = document.split('<svg')[1]?.split('</svg>')[0] ?? '';
    expect(svg).toContain('width="100%" style="min-width:300px" height="72"');
    expect(svg).toContain('>00:06</text>');
    expect(svg).toContain('>00:14</text>');
    expect(svg).not.toContain('>00:55</text>');
    expect(document).toContain('<p class="legend">Blue: ready.</p>');
    expect(document).not.toContain('Vertical line: restart.');
    expect(document).not.toContain('Grey outline:');
    expect(document).not.toContain('Light band: outage.');
    expect(document).toContain('no restarts');
    expect(document).not.toContain('0 restarts');
    const restarted = renderHtml({ ...facts, restarts: [{ at: instant(10), downMinutes: 1, interrupted: [], kept: 0 }] });
    expect(restarted).toContain('height="112"');
    expect(restarted).toContain('Vertical line: restart.');
  });

  it('writes attempt results as sentences while preserving failure evidence', () => {
    const card = makeCard(1, 'ready', { attempts: [
      { number: 1, result: 'failed', step: 'suite', minutes: 3, why: 'if (!a) b() <file>' },
      { number: 2, result: 'stopped', step: null, minutes: 1, why: null },
      { number: 3, result: 'passed', step: 'sonar', minutes: 4, why: null },
    ] });
    const facts = { ...fullNight(), cards: [card] };
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('Attempt 1 failed at the full suite after 3 min: if (!a) b()');
      expect(output).toContain('Attempt 2 stopped at an unrecorded step after 1 min.');
      expect(output).toContain('Attempt 3 passed all checks in 4 min.');
      expect(output).not.toContain('passed; sonar;');
    }
  });

  it('cuts long Tirion quotes only at a word boundary and keeps short quotes intact', () => {
    const original = fullNight().cards[0];
    if (original?.tirion == null) throw new Error('Tirion fixture missing.');
    const prefix = 'A sentence about routers. '.repeat(21);
    const words = prefix + 'supercalifragilisticexpialidocious '.repeat(10);
    const card = { ...original, tirion: { ...original.tirion, words } };
    const facts = { ...fullNight(), cards: [card] };
    const expected = prefix + 'supercalifragilisticexpialidocious...';
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain(expected);
      expect(output).not.toContain('supercalifragilisticexpialidocious supercalifragilisticexpialidocious');
    }
    const short = { ...card, tirion: { ...card.tirion, words: 'One short quote.' } };
    expect(renderCard(short, facts)).toContain('"One short quote."');
    expect(renderCard(short, facts)).not.toContain('quote....');
  });

  it('uses accurate headlines for no ready changes, open nights and an unjudged canary', () => {
    const facts = { ...fullNight(), cards: [] };
    for (const output of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(output).toContain('No tested rollbacks are ready');
      expect(output).not.toContain('0 tested rollbacks waiting');
    }
    const open = { ...fullNight(), ended: null };
    expect(renderHtml(open)).toContain('; this night is still open</h1>');
    const unknown = { ...fullNight(), canary: { ...fullNight().canary, result: 'unknown' as const } };
    for (const output of [renderMarkdown(unknown), renderHtml(unknown)]) {
      expect(output).toContain('SonarQube never judged our planted bug this night, so nothing is called ready.');
      expect(output).not.toContain('npx ripcord undo');
      expect(output).not.toContain('tested rollbacks waiting');
    }
    expect(renderHtml({ ...unknown, ended: null })).toContain('<h1>SonarQube has not judged our planted bug yet, so nothing is called ready.</h1>');
  });

  it('names a different per-card base and uses it in the copyable diff and full evidence', () => {
    const base = 'b'.repeat(40), final = 'e'.repeat(40);
    const card = makeCard(1, 'ready', { base, final, pull: { number: 9999, url: '', draft: false } });
    const facts = { ...fullNight(), cards: [card] };
    expect(renderCard(card, facts)).toContain('Checks use base: bbbbbbbbbb.');
    expect(renderCard(card, facts)).toContain("This differs from the night's base: dddddddddd.");
    for (const output of [renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('git diff ');
      expect(output).toContain(base);
      expect(output).toContain(final);
      expect(output).toContain('checked base');
    }
    for (const same of [makeCard(1, 'ready'), { ...card, base: facts.base }]) {
      expect(renderCard(same, facts)).not.toContain('This differs from');
    }
  });
});
