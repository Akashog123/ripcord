import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown } from '../src/report/index.js';
import { markdown } from '../src/report/text.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

function visible(value: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' };
  return value.replace(/(?<!\\)<[^<>]*>/gu, '')
    .replace(/&#(\d+);/gu, (_, number: string) => String.fromCodePoint(Number(number)))
    .replace(/&(amp|lt|gt|quot);/gu, (_, name: string) => entities[name] ?? '')
    .replace(/`((?:https?:\/\/|ftp:\/\/|www\.)[^`]+|[\w.+-]+@[^`]+)`/gu, '$1')
    .replace(/\\([\\`*_[\]<>|#.+!~{}&()-])/gu, '$1');
}

describe('report evidence details', () => {
  it.each([
    { state: 'clean' as const, control: false, expected: 'could; comparison unknown' },
    { state: 'conflict' as const, control: false, expected: 'could not' },
    { state: 'gone' as const, control: false, expected: 'unknown' },
    { state: 'clean' as const, control: true, expected: 'could; comparison unknown' },
  ])('reports the recorded Git state for $state, control=$control', ({ state, control, expected }) => {
    const card = makeCard(1, 'ready', { control, git: { state, conflicts: [] } });
    const facts = { ...fullNight(), cards: [card] };
    expect(renderMarkdown(facts)).toContain('| ' + expected + ' |');
    expect(renderHtml(facts)).toContain('<td data-label="Git alone">' + expected + '</td>');
    expect(renderMarkdown(facts)).not.toContain('Git could not undo it cleanly');
  });

  it.each([1, 2])('distinguishes kept files and source lines, and reports %i unstable tests', (unstable) => {
    const card = makeCard(1, 'ready', {
      kept: ['docs/Reference/Reply.md'], unstable,
      trace: { left: 0, added: [], dropped: [], sameAsGit: null },
    });
    const facts = { ...fullNight(), cards: [card] };
    for (const report of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      const text = visible(report);
      expect(text).toContain('Not undone on purpose: docs/Reference/Reply.md');
      expect(text).toContain('0 lines of the original source change left.');
      expect(text).not.toContain('0 lines of the original change left.');
      expect(text).toContain(unstable === 1
        ? '1 unstable test gave different results tonight and was not used.'
        : '2 unstable tests gave different results tonight and were not used.');
    }
  });

  it('gives each nonempty difference list its own heading and escapes its evidence', () => {
    const card = makeCard(1, 'gave_up', {
      notRestored: [{ file: 'lib/<restore>.ts', line: 12, text: 'if (!a) b(); // two  spaces' }],
      olderLost: [{ file: 'lib/<older>.ts', line: 31, text: 'return `old`;' }],
      outside: ['docs/<outside>|.md'],
    });
    const facts = { ...fullNight(), cards: [card] };
    const before = structuredClone(facts);
    const document = renderHtml(facts);
    const md = renderMarkdown(facts);
    for (const text of [renderCard(card, facts), visible(document), visible(md)]) {
      expect(text).toContain('Not restored');
      expect(text).toContain('lib/<restore>.ts:12: if (!a) b(); // two  spaces');
      expect(text).toContain('Older lines lost');
      expect(text).toContain('lib/<older>.ts:31: return `old`;');
      expect(text).toContain('Outside the change');
      expect(text).toContain('docs/<outside>|.md');
    }
    for (const title of ['Not restored', 'Older lines lost', 'Outside the change']) {
      expect(document).toContain('<h3>' + title + '</h3>');
      expect(md).toContain('#### ' + title + '\n\n');
    }
    const restored = document.split('<h3>Not restored</h3>')[1]?.split('<h3>Older lines lost</h3>')[0] ?? '';
    expect(restored).toContain('lib/&lt;restore&gt;.ts');
    expect(restored).not.toContain('lib/&lt;older&gt;.ts');
    expect(document).not.toContain('<outside>');
    expect(md).toContain('docs/\\<outside>|.md');
    expect(facts).toEqual(before);
  });

  it('omits empty observations and difference headings', () => {
    const card = makeCard(1, 'ready');
    const facts = { ...fullNight(), cards: [card] };
    for (const report of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      for (const label of ['Not undone on purpose:', 'unstable test gave', 'unstable tests gave', 'Not restored', 'Older lines lost', 'Outside the change']) {
        expect(report).not.toContain(label);
      }
    }
  });

  it('names baseline checks with their individual results, including red checks', () => {
    const facts = fullNight();
    if (facts.baseline === null) throw new Error('Baseline fixture missing.');
    facts.baseline.checks = [{ name: 'lint', state: 'green' }, { name: 'typecheck', state: 'red' }];
    for (const report of [renderHtml(facts), renderMarkdown(facts)]) {
      expect(report).toContain('lint was green.');
      expect(report).toContain('type check was already red.');
      expect(report).not.toContain('Baseline check:');
    }
    facts.baseline.checks = [];
    for (const report of [renderHtml(facts), renderMarkdown(facts)]) {
      expect(report).toContain('We do not know which base checks ran.');
      expect(report).toContain('Before we started: 415 tests in 28 files.');
    }
    facts.baseline = null;
    for (const report of [renderHtml(facts), renderMarkdown(facts)]) {
      expect(report).toContain('We do not know the state of the base tests or checks.');
      expect(report).not.toContain('Before we started: 0 tests');
    }
  });

  it.each(['no_objection', 'unproven_objection'] as const)('discloses incomplete inspector coverage with %s', (verdict) => {
    const text = 'lib/missing.ts:17: if (!a) b()';
    const card = makeCard(1, 'gave_up', { inspector: { withdrawn: null, verdict, sawWholeDiff: false, text } });
    const facts = { ...fullNight(), cards: [card] };
    for (const report of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      const output = visible(report);
      expect(output).toContain('Inspector did not see the whole diff.');
      expect(output).toContain(text);
      if (verdict === 'unproven_objection') {
        expect(output).toContain('Inspector: unproven objection.');
        expect(output).toContain("The objection's location was not found in the diff.");
      } else expect(output).not.toContain('location was not found');
    }
    card.inspector = { withdrawn: null, verdict: 'no_objection', sawWholeDiff: true, text: 'Entire diff reviewed.' };
    for (const report of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      expect(report).not.toContain('Inspector did not see the whole diff.');
    }
  });

  it.each(['https://github.com/other/project/issues/123', 'http://example.com/result', 'www.example.com/result', 'ftp://example.com/file', 'person@example.com'])(
    'prevents automatic Markdown links and cross-references without changing visible evidence: %s', (address) => {
      const raw = 'See ' + address + ' now';
      const escaped = markdown(raw);
      expect(visible(escaped)).toBe(raw);
      expect(escaped).toContain('`' + address + '`');
      expect(escaped).not.toMatch(/\p{Cf}/gu);
      const card = makeCard(1, 'ready', {
        title: raw, noticed: [{ file: 'test/router.test.ts', name: raw }],
        pull: { number: 8101, url: 'https://github.com/harbor/web/pull/8101', draft: false },
        attempts: [{ number: 1, result: 'failed', step: 'suite', why: raw, minutes: 1 }],
      });
      const facts = { ...fullNight(), cards: [card] };
      const md = renderMarkdown(facts);
      expect(md).toContain(escaped);
      expect(md).not.toContain('href="' + address + '"');
      expect(md).not.toContain('](<' + address + '>)');
      expect(visible(md)).toContain(raw);
      expect(renderCard(card, facts)).toContain(raw);
      expect(visible(renderHtml(facts))).toContain(raw);
      expect(md).toContain('](<https://github.com/harbor/web/pull/8101>)');
    },
  );
});
