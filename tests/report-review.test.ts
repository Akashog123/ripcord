import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../src/report/index.js';
import { money } from '../src/report/text.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

describe('independent review regressions', () => {
  it.each(['not_rejected', 'unknown'] as const)('withholds every ready announcement when the canary is %s', (result) => {
    const card = makeCard(1, 'ready', {
      sentence: 'This tested rollback is ready.', final: 'e'.repeat(40),
      pull: { number: 9999, url: '', draft: false },
      attempts: [{ number: 1, result: 'passed', step: 'sonar', why: null, minutes: 1 }],
    });
    const facts = { ...fullNight(), cards: [card], canary: { result, pull: null, conditions: [] } };
    const before = structuredClone(facts);
    for (const output of [renderMarkdown(facts), renderHtml(facts), renderCard(card, facts)]) {
      expect(output).toContain('Not checked');
      expect(output).toContain('Do not pull any rollback');
      expect(output).not.toMatch(/ripcord undo|Tested rollback|tested rollback|\d ready|\d tested/gu);
      expect(output).not.toContain('Pull these if you must');
    }
    expect(summarize(facts).outcomes).toMatchObject({ ready: 0, not_checked: 1 });
    expect(facts).toEqual(before);
  });

  it('treats a missing single-card canary as unknown, not permission', () => {
    const facts = fullNight();
    const output = renderCard(makeCard(1, 'ready'), { repo: facts.repo, base: facts.base, mode: facts.mode });
    expect(output).toContain('Not checked');
    expect(output).not.toContain('ripcord undo');
    expect(output).not.toContain('Tested rollback');
  });

  it('attributes authorship and the on-main date without inventing a merger', () => {
    const card = makeCard(1, 'ready', { author: 'Mina Chen', merged: '2026-05-01T19:01:59Z' });
    const facts = { ...fullNight(), cards: [card] };
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('Written by Mina Chen, on main since 2026-05-01 19:01');
      expect(output).not.toContain('Merged by');
      expect(output).not.toContain('Merged at');
    }
  });

  it('shows the actual Git-versus-rollback difference even with empty trace lists, capped at 20 lines', () => {
    const card = makeCard(1, 'ready', {
      control: true, trace: { left: 0, added: [], dropped: [], sameAsGit: false },
      gitDiff: Array.from({ length: 22 }, (_, index) => ({
        file: 'lib/difference.ts', line: index + 1, text: 'if (!a) b(); // row-' + String(index).padStart(2, '0'), side: index % 2 === 0 ? 'git' as const : 'ours' as const,
      })),
    });
    const facts = { ...fullNight(), cards: [card] };
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('Git would write:');
      expect(output).toContain('This rollback has:');
      expect(output.match(/lib\/difference\.ts:/gu)).toHaveLength(20);
      expect(output).toContain('row-19');
      expect(output).not.toContain('row-20');
      expect(output).not.toContain('row-21');
      expect(output).not.toContain('Read the remaining, added and lost lines');
    }
    const empty = { ...card, gitDiff: [] };
    expect(renderCard(empty, facts)).toContain('Git would write: nothing.');
    expect(renderCard(empty, facts)).toContain('This rollback has: nothing.');
  });

  it('marks lower bounds and estimates on both total spend and card spend', () => {
    expect(money(1_420_000, { unknownCalls: 3, estimated: false })).toBe('at least $1.42 (3 calls without a price)');
    expect(money(0, { unknownCalls: 1, estimated: false })).toBe('at least $0.00 (1 call without a price)');
    expect(money(1_420_000, { unknownCalls: 0, estimated: true })).toBe('estimated $1.42');
    const facts = fullNight();
    const source = facts.cards.find((card) => card.tirion !== null);
    if (source?.tirion == null) throw new Error('A priced session is required.');
    const card = { ...source, tirion: { ...source.tirion, micros: 1_420_000, unknownCalls: 3, estimated: true } };
    facts.cards = [card];
    facts.spend = { ...facts.spend, tirionMicros: 1_000_000, omegaMicros: 420_000, unknownCalls: 3, estimated: true };
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(output).toContain('at least estimated $1.42');
      expect(output).toContain('3 calls without a price');
    }
    facts.spend.unknownCalls = 0;
    expect(renderHtml(facts)).toContain('<dd>$1.42 estimated</dd>');
  });

  it('labels every drill card, as well as the first visible line and document title', () => {
    const facts = { ...fullNight(), mode: 'drill' as const };
    const document = renderHtml(facts);
    expect(document).toContain('<title>DRILL:');
    expect(document).toContain('<h1>DRILL:');
    expect(renderMarkdown(facts)).toMatch(/^# DRILL:/u);
    for (const report of [document, renderMarkdown(facts)]) {
      const summaries = Array.from(report.matchAll(/<details class="card(?: danger)?">\s*<summary>([\s\S]*?)<\/summary>/gu), (match) => match[1]);
      const detailedCount = facts.cards.filter(card => card.outcome !== 'not_checked' || card.attempts.length > 0).length;
      expect(summaries).toHaveLength(detailedCount);
      expect(report).toContain('<details class="waiting-cards"><summary>1 change without a result</summary>');
      for (const summary of summaries) expect(summary).toMatch(/^DRILL:/u);
      expect(report.match(/<details class="technical"><summary>Technical details<\/summary>/gu)).toHaveLength(detailedCount);
      expect(report).not.toMatch(/<details[^>]*\bopen\b/gu);
    }
  });

  it('retains spaces on both sides of commit spans and uses the witness label accurately', () => {
    const facts = fullNight();
    const document = renderHtml(facts);
    const base = '<span class="commit" title="' + facts.base + '">dddddddddd</span>';
    expect(document).toContain(base + ' Keep abort');
    expect(document).toContain('Checks use base: ' + base + '.');
    const visible = document.replace(/<[^<>]*>/gu, '');
    expect(visible).toContain('dddddddddd Keep abort');
    expect(visible).toContain('Checks use base: dddddddddd.');
    for (const output of [document, renderMarkdown(facts)]) {
      expect(output).toContain('Tests that notice this undo:');
      expect(output).not.toContain('Tests that come back:');
    }
  });
});
