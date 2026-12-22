import { expect, it } from 'vitest';
import { unfinishedReason, untouchedReason } from '../src/durable/untouched.js';
import { humanReason } from '../src/report/attempt-reason.js';
import { confessionDetails } from '../src/report/confessions.js';
import { controlSentence } from '../src/report/document.js';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { plainText } from '../src/report/presentation.js';
import { summarize } from '../src/report/summarize.js';
import { reportTechnical } from '../src/report/technical.js';
import { emptyNight, makeCard } from './fixtures/report-night.js';

it('groups technical unchecked rows by counted reason and uses the same short groups', () => {
  const cards = Array.from({ length: 114 }, (_, index) => makeCard(index + 1, 'not_checked', {
    sentence: index < 110 ? untouchedReason : unfinishedReason,
  }));
  const facts = { ...emptyNight(), cards, scope: { taken: 114, left: {} } };
  for (const format of ['markdown', 'html'] as const) {
    const text = reportTechnical(facts, format);
    expect(text.match(/The night ended before their turn \(110 changes\)/gu)).toHaveLength(1);
    expect(text.match(/The night ended before all checks finished \(4 changes\)/gu)).toHaveLength(1);
    expect(text).not.toContain('Not checked: the night ended');
    for (const card of cards) expect(text).toContain(card.title);
  }
  const short = confessionDetails(facts, summarize(facts)).find(group => group.title === 'What we did not check');
  expect(short?.lines.map(value => plainText(value))).toEqual([
    expect.stringContaining('The night ended before their turn (110 changes): #7381'),
    expect.stringContaining('The night ended before all checks finished (4 changes):'),
  ]);
  expect(short?.lines.map(value => plainText(value)).join('\n')).toContain('and 105 more, listed under "Not checked" in the technical details.');
});

it('preserves all six scope exclusions beside eight unchecked cards in both reports', () => {
  const cards = Array.from({ length: 8 }, (_, index) => makeCard(index + 1, 'not_checked', { sentence: untouchedReason }));
  const facts = { ...emptyNight(), cards, scope: { taken: 8,
    left: { old: 1, 'branch-merge': 2, 'too-large': 3, 'no-source': 4, 'no-tests': 5, title: 6 } } };
  const reasons = ['is older than the window', 'are merge commits', 'are too large to read',
    'touch no source file', 'change no test', 'are releases, chores or earlier reverts'];
  for (const render of [renderMarkdown, renderHtml]) {
    const text = render(facts);
    for (const reason of reasons) expect(text).toContain(reason);
  }
});

it.each([false, true])('groups every overload of the night, with retry evidence and minute precision: %s', differentMinute => {
  const cards = [makeCard(1, 'not_checked'), makeCard(2, 'not_checked')];
  const confessions = Array.from({ length: 5 }, (_, index) => ({ kind: 'unavailable',
    item: index === 4 ? null : 'night/' + (cards[index % 2]?.name ?? ''),
    at: `2026-12-22T16:${differentMinute && index === 4 ? '59' : '58'}:20Z`, text: 'The model server is overloaded.' }));
  const facts = { ...emptyNight(), cards, confessions, utcOffsetMinutes: 0,
    starts: cards.map(card => ({ item: 'night/' + card.name, at: '2026-12-22T17:00:00Z' })) };
  const expected = 'The model server was overloaded 5 times ' + (differentMinute ? 'between 16:58 and 16:59' : 'at 16:58')
    + '. Those changes waited and were tried again.';
  for (const render of [renderMarkdown, renderHtml]) {
    const text = render(facts);
    expect(text).toContain(expected);
    expect(text.match(/The model server was overloaded/gu)).toHaveLength(1);
    expect(text).not.toContain('The model server is overloaded.');
    expect(text).not.toContain('between 16:58 and 16:58');
    expect(text).not.toMatch(/Example change \d: The model server was overloaded/u);
  }
});

it('explains missing final rollbacks without masking other unknown comparisons', () => {
  const cards = [makeCard(1, 'ready', { control: true, trace: { left: 0, added: [], dropped: [], sameAsGit: true } }),
    ...Array.from({ length: 55 }, (_, index) => makeCard(index + 2, 'not_checked', { control: true }))];
  const facts = { ...emptyNight(), canary: { result: 'rejected' as const, pull: null, conditions: [] }, cards };
  const reason = '55 more had no turn or no finished rollback, so there was nothing to compare.';
  expect(plainText(controlSentence(summarize(facts)))).toContain(reason);
  const unknown = makeCard(100, 'not_checked', { control: true, final: 'f'.repeat(40) });
  const text = plainText(controlSentence(summarize({ ...facts, cards: [...cards, unknown] })));
  expect(text).toContain(reason);
  expect(text).toContain('1 more was not compared.');
});

it('makes legacy cap refusals readable on cards and in confessions, but not lessons', () => {
  const old = 'The crew call exceeded its reservation';
  const readable = 'One question to the crew would have cost more than its cap';
  expect(humanReason(old)).toBe(readable);
  const card = makeCard(1, 'gave_up', { sentence: old, attempts: [
    { number: 1, result: 'failed', step: 'plan', why: old, minutes: 0 },
  ] });
  const facts = { ...emptyNight(), canary: { result: 'rejected' as const, pull: null, conditions: [] }, cards: [card],
    lessons: [{ from: card.name, text: `Refused: ${old}. What worked: Kept the guard.`, usedBy: [] }] };
  for (const render of [renderMarkdown, renderHtml]) {
    const text = render(facts);
    expect(text).toContain(readable);
    expect(text).not.toContain(old);
    expect(text).not.toContain('What the crew learned');
  }
});
