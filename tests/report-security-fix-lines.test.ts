import { expect, it } from 'vitest';
import { cardSections, renderCard } from '../src/report/card.js';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { plainText } from '../src/report/presentation.js';
import type { Card } from '../src/report/types.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

const id = 'GHSA-5jx6-q7gq-p2vm';
const commit = '6866f50c18' + 'a'.repeat(30);
const caution = 'Look at this first: it changes 19 lines of the security fix 6866f50c18 (' + id + '). Its tests still pass, but check that the protection is still there.';
const note = ' (changes a security fix, read its card)';
function setup(overrides: Partial<Card> = {}, flaw: string | null = id) {
  const fix = makeCard(2, 'brings_back', { commit, title: 'Merge commit from fork', pr: null, flaw });
  const card = makeCard(1, 'ready', {
    sentence: 'A tested rollback.', suite: { passed: 10, failed: 0, knownRed: 0, skipped: 0 },
    final: 'f'.repeat(40), pull: { number: 99, url: 'https://github.com/harbor/web/pull/99', draft: false },
    trace: { left: 0, added: [], sameAsGit: false, dropped: [{ commit, title: fix.title, pr: null, lines: 19 }] },
    ...overrides,
  });
  return { card, fix, facts: { ...fullNight(), cards: [card, fix] } };
}

it.each(['ready', 'unwitnessed'] as const)('puts the security-fix caution directly after the %s answer', outcome => {
  const { card, facts } = setup({ outcome });
  expect(cardSections(card, facts).answer.map(value => plainText(value))).toEqual(['A tested rollback.', caution]);
  expect(renderCard(card, facts)).toContain('A tested rollback.\n' + caution);
  expect(renderCard(card, facts)).toContain('Also lost: 19 lines from 6866f50c18 Merge commit from fork.');
  expect(renderMarkdown(facts)).toContain('A tested rollback.\n\nLook at this first: it changes 19 lines of the security fix [6866f50c18](<https://github.com/harbor/web/commit/' + commit + '>) (' + id + ').');
  expect(renderHtml(facts)).toContain('<p>A tested rollback.</p><p>Look at this first: it changes 19 lines of the security fix <a href="https://github.com/harbor/web/commit/' + commit + '">6866f50c18</a> (' + id + ').');
});

it.each([false, true])('finds an unfinished security fix and qualifies date-only evidence, dated=%s', dated => {
  const { card, fix, facts } = setup();
  fix.flawFrom = dated ? 'date' : 'crew';
  const interrupted = { ...facts, ended: null, cards: [card], pendingCards: [fix] };
  const expected = dated ? caution.replace('of the security fix', 'of a change that looks like a security fix') : caution;
  expect(renderCard(card, interrupted)).toContain(expected);
  for (const render of [renderMarkdown, renderHtml]) {
    expect(render(interrupted)).toContain(dated ? 'of a change that looks like a security fix' : 'of the security fix');
  }
});

it('qualifies a finished fix supported only by its date', () => {
  const { card, fix, facts } = setup();
  fix.flawFrom = 'date';
  expect(renderCard(card, facts)).toContain(caution.replace('of the security fix', 'of a change that looks like a security fix'));
});

it('explains a private advisory fork without treating its placeholder as an advisory id', () => {
  const { card, facts } = setup({}, 'Merge commit from fork');
  const expected = caution.replace(id, 'merged from a private advisory fork');
  expect(renderCard(card, facts)).toContain(expected);
  for (const render of [renderMarkdown, renderHtml]) {
    const text = render(facts);
    expect(text).toContain('(merged from a private advisory fork). Its tests still pass, but check that the protection is still there.');
    expect(text).not.toContain('(Merge commit from fork)');
  }
});

it('uses the singular and links a pull-request reference when one exists', () => {
  const { card, facts } = setup();
  card.trace = { left: 0, added: [], sameAsGit: false, dropped: [{ commit, title: 'Security fix', pr: 123, lines: 1 }] };
  expect(renderCard(card, facts)).toContain('it changes 1 line of the security fix #123 (' + id + ')');
  expect(renderMarkdown(facts)).toContain('it changes 1 line of the security fix [#123](<https://github.com/harbor/web/pull/123>)');
  expect(renderHtml(facts)).toContain('it changes 1 line of the security fix <a href="https://github.com/harbor/web/pull/123">#123</a>');
});

it.each([null, { passed: 9, failed: 1, knownRed: 0, skipped: 0 }])('does not claim that tests pass with suite %j', suite => {
  const { card, facts } = setup({ suite });
  for (const text of [renderCard(card, facts), renderMarkdown(facts), renderHtml(facts)]) {
    expect(text).toContain('). Check that the protection is still there.');
    expect(text).not.toContain('Its tests still pass, but');
  }
});

it('reports every dropped security fix, ignoring other commits and absent cards', () => {
  const { card, fix, facts } = setup();
  const other = makeCard(3, 'not_checked', { flaw: 'CVE-2026-12345' });
  const ordinary = makeCard(4, 'brings_back');
  card.trace = { left: 0, added: [], sameAsGit: false, dropped: [
    { ...fix, lines: 19 }, { ...ordinary, lines: 2 }, { ...other, lines: 1 }, { ...makeCard(5, 'brings_back', { flaw: id }), lines: 3 },
  ] };
  facts.cards.push(other, ordinary);
  const answer = cardSections(card, facts).answer.map(value => plainText(value));
  expect(answer).toEqual(['A tested rollback.', caution,
    'Look at this first: it changes 1 line of the security fix #7383 (CVE-2026-12345). Its tests still pass, but check that the protection is still there.']);
});

it('leaves a dropped commit without a flaw unchanged', () => {
  const { card, facts } = setup({}, null);
  expect(cardSections(card, facts).answer.map(value => plainText(value))).toEqual(['A tested rollback.']);
  const detail = 'Also lost: 19 lines from 6866f50c18 Merge commit from fork.';
  for (const result of [
    { text: renderCard(card, facts), detail },
    { text: renderMarkdown(facts), detail },
    { text: renderHtml(facts), detail: 'Also lost: 19 lines from <span class="commit" title="' + commit + '">6866f50c18</span> Merge commit from fork.' },
  ]) {
    expect(result.text).not.toContain('Look at this first:');
    expect(result.text).not.toContain(note);
    expect(result.text).toContain(result.detail);
  }
});

it.each(['tangled', 'brings_back', 'gave_up', 'not_checked'] as const)('adds no security-fix caution to %s', outcome => {
  const { card, facts } = setup({ outcome });
  for (const text of [renderCard(card, facts), renderMarkdown(facts), renderHtml(facts)]) {
    expect(text).not.toContain('Look at this first:');
    expect(text).not.toContain(note);
  }
});

it('annotates the title in both ready tables without changing ordinary ready entries', () => {
  const { card, facts } = setup({ git: { state: 'conflict', conflicts: ['lib/body.ts'] } });
  const clean = { ...card, name: 'c-' + 'b'.repeat(10), commit: 'b'.repeat(40), title: 'Clean rollback', pr: 7049, git: { state: 'clean' as const, conflicts: [] } };
  facts.cards.push(clean, ...Array.from({ length: 11 }, (_, index) => makeCard(index + 10, 'ready')));
  for (const render of [renderMarkdown, renderHtml]) {
    const table = render(facts).split('Pull these if you must')[1]?.split('Do not pull these')[0] ?? '';
    const [first = '', more = ''] = table.split('<details class="more-ready">');
    expect(first).toContain(card.title + note);
    expect(more).toContain(clean.title + note);
    expect(table.split(note)).toHaveLength(3);
    expect(table).toContain('Example change 10');
    expect(table).not.toContain('Example change 10' + note);
  }
});
