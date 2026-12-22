import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown } from '../src/report/index.js';
import type { Card } from '../src/report/index.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

function details(document: string): string[] {
  return Array.from(document.matchAll(/<details class="card(?: danger)?">[\s\S]*?<\/details>/gu), (match) => match[0]);
}
function markers(card: Card): string[] {
  return [card.title, card.sentence, card.author, card.tirion?.words, card.inspector?.text, ...card.noticed.map((test) => test.name)]
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
}
function assertIsolated(snippets: string[], others: Card[]): void {
  for (const other of others) {
    for (const marker of markers(other)) {
      for (const snippet of snippets) expect(snippet).not.toContain(marker);
    }
  }
}

describe('answer-first cards', () => {
  it.each([[null, 'not released yet'], ['unknown', 'release not known'], ['v1.2.3', 'first released in v1.2.3']] as const)(
    'describes release %s consistently in the card and page', (releasedIn, expected) => {
      const facts = fullNight(), card = makeCard(9, 'ready', { releasedIn });
      for (const report of [renderCard(card, facts), renderHtml({ ...facts, cards: [card] }), renderMarkdown({ ...facts, cards: [card] })]) {
        expect(report).toContain(expected);
        expect(report).not.toContain('first released in unknown');
      }
    });
  it('orders the answer, returning tests, reading, attempts and a smaller technical block', () => {
    const facts = fullNight();
    const card = facts.cards[0];
    if (card === undefined) throw new Error('Router fixture missing.');
    const text = renderCard(card, facts);
    expect(text.split('\n')[1]).toBe(card.sentence);
    expect(text.indexOf(card.sentence)).toBeLessThan(text.indexOf('Tests that notice this undo:'));
    expect(text.indexOf('Tests that notice this undo:')).toBeLessThan(text.indexOf('Read these lines in lib/router.ts, new in this rollback:'));
    expect(text.indexOf('Read these lines in lib/router.ts, new in this rollback:')).toBeLessThan(text.indexOf('Attempt 1 failed'));
    expect(text.indexOf('Attempt 2 passed')).toBeLessThan(text.indexOf('Suite:'));
    expect(text).toContain('npx ripcord undo 7381');
    for (const report of [renderHtml(facts), renderMarkdown(facts)]) {
      const [first = ''] = details(report);
      const technical = first.indexOf('<details class="technical">');
      expect(technical).toBeGreaterThan(first.indexOf('Left as it is on purpose:'));
      expect(technical).toBeLessThan(first.indexOf('Attempt 1 failed'));
      expect(first.indexOf('Attempt 2 passed')).toBeLessThan(first.indexOf('Suite:'));
      expect(first).toContain('<details class="technical"><summary>Technical details</summary>');
      expect(first).not.toMatch(/<details[^>]*\bopen\b/gu);
    }
    expect(renderHtml(facts)).toContain('.technical{font-size:.85rem;');
  });

  it.each([35, undefined])('counts new rows beyond the preview, including legacy count %s', addedCount => {
    const facts = fullNight();
    const added = Array.from({ length: 20 }, (_, index) => ({ file: 'src/a.mjs', line: index + 1, text: `extra${String(index)}();` }));
    const card = makeCard(9, 'ready', { trace: { left: 0, added, dropped: [], sameAsGit: false,
      ...(addedCount === undefined ? {} : { addedCount }) } });
    for (const report of [renderCard(card, facts), renderHtml({ ...facts, cards: [card] }), renderMarkdown({ ...facts, cards: [card] })]) {
      expect(report).toContain(`and ${String((addedCount ?? 20) - 12)} more`);
      expect(report).not.toContain('extra12();');
    }
  });

  it('does not offer an undo command for an outcome that is not ready', () => {
    const facts = fullNight();
    for (const card of facts.cards.filter((item) => item.outcome !== 'ready')) {
      const body = renderCard(card, facts).split('How to check this report')[0] ?? '';
      expect(body).not.toContain('ripcord undo ');
    }
  });

  it('omits empty observations, empty links and missing success reasons', () => {
    const facts = fullNight();
    const card = makeCard(9, 'ready', {
      trace: { left: 0, added: [], dropped: [], sameAsGit: null },
      attempts: [{ number: 1, result: 'passed', step: 'suite', why: null, minutes: 38 / 60 }],
      pull: { number: 19, url: '', draft: false },
    });
    for (const report of [renderCard(card, facts), renderHtml({ ...facts, cards: [card] }), renderMarkdown({ ...facts, cards: [card] })]) {
      for (const redundant of ['Blocked by: none.', 'Also lost: none.', 'Read these lines: none.', 'no reason recorded', 'Pull request link:', 'SonarQube link:', 'micros', '0 h ']) expect(report).not.toContain(redundant);
      expect(report).toContain('Attempt 1 passed all checks in 38 s.');
    }
    expect(renderCard(card, facts)).toContain('Not recorded: SonarQube, suite, inspector, Tirion, branch, final commit, trace id, test time, recheck duration.');
    expect(renderHtml(facts)).toContain('7 min; estimated $0.15.');
  });

  it('gives every example card its own facts without leaking another card into it', () => {
    const facts = fullNight();
    const htmlCards = details(renderHtml(facts));
    const mdCards = details(renderMarkdown(facts));
    const detailed = facts.cards.filter(card => card.outcome !== 'not_checked' || card.attempts.length > 0);
    expect(htmlCards).toHaveLength(detailed.length);
    expect(mdCards).toHaveLength(detailed.length);
    for (const render of [renderHtml, renderMarkdown]) {
      const waiting = render(facts).split('<details class="waiting-cards">')[1]?.split('</details>')[0] ?? '';
      expect(waiting).toContain('1 change without a result');
      for (const card of facts.cards.filter(card => !detailed.includes(card))) {
        expect(waiting).toContain(card.title);
        expect(waiting).toContain(card.sentence);
        expect(renderCard(card, facts)).toContain('Technical details');
      }
    }
    detailed.forEach((card, index) => {
      const snippets = [renderCard(card, facts), htmlCards[index] ?? '', mdCards[index] ?? ''];
      for (const snippet of snippets) expect(snippet).toContain(card.sentence);
      assertIsolated(snippets, facts.cards.filter((other) => other !== card));
    });
  });

  it('attributes night notes and lessons to a change', () => {
    const facts = fullNight();
    expect(facts.confessions).not.toHaveLength(0);
    for (const note of facts.confessions) expect(facts.cards.some((card) => note.text.includes(card.name))).toBe(true);
    for (const lesson of facts.lessons) expect(facts.cards.some((card) => lesson.from.includes(card.name))).toBe(true);
    const report = renderMarkdown(facts);
    const notes = report.split('## 3:40 AM confessions')[1]?.split('## The cards')[0] ?? '';
    expect(notes).toContain('The first router attempt forgot that later code still has a job.');
    const mistake = notes.split('\n').find((line) => line.includes('The first router attempt')) ?? '';
    expect(mistake.match(/#7381 Keep named params on nested routers/gu)).toHaveLength(1);
    expect(notes).toContain('#7381 Keep named params on nested routers. Keep the newer prefix. The planner read it before #7382.');
    expect(notes).not.toContain('c-aaaaaaaaa1');
  });
});
