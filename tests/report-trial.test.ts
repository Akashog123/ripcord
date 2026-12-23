import { expect, it } from 'vitest';
import { serviceOf } from '../src/durable/service.js';
import { outageFacts } from '../src/report/collect-history.js';
import { renderHtml, renderMarkdown } from '../src/report/render.js';
import type { DurableEvent } from '../src/durable/ledger.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

const at = (minute: number): string => new Date(Date.UTC(2026, 11, 22, 4, minute)).toISOString();
function event(minute: number, kind: string, step: string, reason = '', item = 'night/a'): DurableEvent {
  return { sequence: minute, time: at(minute), shift: 'night', item, level: 'INFO', kind,
    message: `${step}: ${kind}: ${reason}`, data: { epoch: 'write-1', step, reason } };
}
it('classifies real pipeline steps and lets explicit services override them', () => {
  for (const step of ['plan', 'rewrite', 'tests', 'inspect', 'rank']) expect(serviceOf(step, '')).toBe('Models');
  for (const step of ['publish', 'pull', 'poll', 'fetch', 'list', 'close']) expect(serviceOf(step, '')).toBe('GitHub');
  for (const step of ['sonar', 'gate']) expect(serviceOf(step, '')).toBe('SonarQube');
  expect(serviceOf('publish', 'The model server is overloaded')).toBe('Models');
  expect(serviceOf('inspect', 'SonarQube is unavailable')).toBe('SonarQube');
  expect(serviceOf('sonar', 'HTTP 503')).toBe('SonarQube');
  expect(serviceOf('publish', 'HTTP 503')).toBe('GitHub');
  expect(serviceOf('rewrite', 'Other work has reserved the rest of the budget')).toBeNull();
  expect(serviceOf('publish', 'The worktree folder is busy')).toBeNull();
});
it('names legacy outages, ignores local contention and recovers across changes and steps', () => {
  expect(outageFacts([event(19, 'unavailable', 'plan', 'HTTP 503'),
    event(20, 'unavailable', 'rewrite', 'Money reserved by other work'),
    event(21, 'unavailable', 'inspect', 'folder is busy'), event(25, 'finished', 'inspect', '', 'night/b'),
    event(26, 'unavailable', 'rewrite', 'model overloaded', 'night/c'), event(28, 'finished', 'rewrite', '', 'night/c')]))
    .toEqual([{ service: 'Models', minutes: 9, from: at(19), to: at(28) }]);
  expect(outageFacts([event(20, 'unavailable', 'rewrite', 'GitHub is unreachable')]))
    .toEqual([{ service: 'GitHub', minutes: null, from: at(20) }]);
});
it('says a stored attempt prefix once in confessions and card evidence', () => {
  const card = makeCard(1, 'gave_up', { attempts: [{ number: 2, result: 'failed', step: 'tests', minutes: 1,
    why: 'attempt 2 failed. Test edits are not allowed.' }] });
  const output = renderMarkdown({ ...fullNight(), cards: [card] });
  expect(output).not.toMatch(/failed[^\n]*attempt 2 failed/iu);
  expect(output).toContain('Test edits are not allowed.');
});
it('uses singular and plural waiting headlines without repeating their numbers below', () => {
  for (const render of [renderHtml, renderMarkdown]) {
    const facts = { ...fullNight(), cards: [makeCard(1, 'ready', { git: { state: 'conflict', conflicts: [] } })] };
    const output = render(facts);
    expect(output).toContain('1 tested rollback is waiting, and Git could not do it alone');
    expect(output).not.toContain('Git alone could not do 1 of them.');
    expect(output).toContain('Nothing was merged.');
    const cards = Array.from({ length: 41 }, (_, i) => makeCard(i + 1, 'ready', {
      git: { state: i < 17 ? 'conflict' : 'clean', conflicts: [] },
    }));
    expect(render({ ...facts, cards })).toContain('41 tested rollbacks are waiting, 17 of them beyond what Git can undo');
    const scribe = render({ ...facts, collectedHeadline: true, headline: 'A headline from the crew', sentence: '1 tested rollback.' });
    expect(scribe).toContain('A headline from the crew');
    expect(scribe).not.toContain('1 tested rollback.');
    expect(render({ ...facts, cards: [] })).toContain('No rollback was ready this night');
  }
});
it('replaces an empty Git comparison with changes looked at and explains the absence', () => {
  const facts = { ...fullNight(), cards: [makeCard(1, 'not_checked', { control: false, trace: null })] };
  expect(renderMarkdown(facts)).toContain('**1** changes looked at');
  expect(renderMarkdown(facts)).toContain("No rollback could be compared with Git's own undo this night.");
  expect(renderMarkdown(facts)).not.toContain("0 of 0");
});
it('caps names per unchecked reason and preserves every change in technical details', () => {
  const cards = Array.from({ length: 118 }, (_, i) => makeCard(i + 1, 'not_checked', { sentence: 'The night ended.' }));
  for (const render of [renderHtml, renderMarkdown]) {
    const output = render({ ...fullNight(), cards });
    const confession = output.split('What we did not check')[1]?.split('What was already broken')[0] ?? '';
    expect(confession).toContain('and 113 more, listed under');
    expect(confession).not.toContain('Example change 6');
    const details = output.split('<summary>Technical details</summary>')[1] ?? '';
    expect(details).toContain('Not checked');
    for (const card of cards) expect(details).toContain(card.title);
  }
});
it.each([0, 1, 2])('counts the same %s unknown-price calls beside the money and in Spend', count => {
  const facts = fullNight();
  facts.spend.unknownCalls = count;
  const sentence = count === 1 ? '1 run reported no cost and counts with an upper estimate.'
    : `${String(count)} runs reported no cost and count with an upper estimate each.`;
  for (const render of [renderHtml, renderMarkdown]) {
    const output = render(facts);
    if (count === 0) expect(output).not.toContain('reported no cost');
    else {
      expect(output).toContain(sentence);
      expect(output).toContain(`${String(count)} ${count === 1 ? 'call had' : 'calls had'} no known price`);
    }
    expect(output).not.toContain('runs that were cut off');
  }
});
it.each(['unknown', 'not_rejected'] as const)('keeps unknown-cost warnings when the canary is %s', result => {
  for (const count of [0, 1, 2]) {
    const facts = fullNight();
    facts.canary.result = result;
    facts.spend.unknownCalls = count;
    const sentence = count === 1 ? '1 run reported no cost and counts with an upper estimate.'
      : `${String(count)} runs reported no cost and count with an upper estimate each.`;
    for (const render of [renderHtml, renderMarkdown]) {
      const output = render(facts);
      expect(output).not.toContain('<div class="numbers">');
      if (count === 0) expect(output).not.toContain('reported no cost');
      else expect(output).toContain(sentence);
    }
  }
});

it.each([true, false])('qualifies ready-table warnings only when all named fixes rely on dates: %s', datesOnly => {
  const first = makeCard(2, 'brings_back', { flaw: 'GHSA-aaaa-bbbb-0001', flawFrom: 'date' });
  const second = makeCard(3, 'brings_back', { flaw: 'GHSA-aaaa-bbbb-0002', flawFrom: datesOnly ? 'date' : 'crew' });
  const card = makeCard(1, 'ready', { trace: { left: 0, added: [], sameAsGit: false,
    dropped: [{ ...first, lines: 1 }, { ...second, lines: 2 }] } });
  const facts = { ...fullNight(), cards: [card], pendingCards: [first, second] };
  for (const render of [renderHtml, renderMarkdown]) {
    expect(render(facts)).toContain(`(changes ${datesOnly ? 'what looks like a security fix' : 'a security fix'}, read its card)`);
  }
});

it('archives overflow without repeating visible withdrawals or adding a card technical block', () => {
  const card = makeCard(1, 'ready', { inspector: { verdict: 'no_objection', withdrawn: 'The newer guard is still present.',
    text: 'Reviewed again.', sawWholeDiff: true } });
  const facts = { ...fullNight(), mode: 'drill' as const, cards: [card],
    outages: Array.from({ length: 5 }, () => ({ service: 'Models', minutes: 6 })) };
  for (const render of [renderHtml, renderMarkdown]) {
    const output = render(facts);
    expect(output).toContain('<details class="report-technical technical">');
    expect(output.split('The inspector first objected, then took it back: The newer guard is still present.')).toHaveLength(3);
    expect(output.match(/<details class="technical"><summary>Technical details<\/summary>/gu)).toHaveLength(1);
  }
});
it('limits outage captions to three and preserves full technical details', () => {
  const facts = { ...fullNight(), started: at(0), ended: at(31), outages: Array.from({ length: 5 }, (_, i) => ({
    service: 'Models', minutes: 6, from: at(19 + i), to: at(25 + i),
  })), spans: [{ name: fullNight().cards[0]?.name ?? '', from: at(1), to: at(30) }] };
  const output = renderHtml(facts);
  expect(output).toContain('The model server was not reachable for 6 min, 04:19 to 04:25.');
  expect(output).toContain('and 2 more, listed in the technical details');
});
