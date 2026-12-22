import { expect, it } from 'vitest';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { confessionDetails } from '../src/report/confessions.js';
import { plainText } from '../src/report/presentation.js';
import { restartContext } from '../src/report/restarts.js';
import { summarize } from '../src/report/summarize.js';
import type { ReportFacts } from '../src/report/types.js';
import { emptyNight, makeCard } from './fixtures/report-night.js';

function restartedNight(): ReportFacts {
  const first = makeCard(8, 'not_checked', { pr: 7388 });
  const second = makeCard(9, 'not_checked', { pr: 7367 });
  return { ...emptyNight(), utcOffsetMinutes: 0, idleMinutes: 0, outages: [], cards: [first, second],
    started: '2026-12-22T16:00:00Z', ended: '2026-12-22T17:00:00Z',
    spans: [{ name: first.name, from: '2026-12-22T16:00:00Z', to: '2026-12-22T17:00:00Z' }],
    restarts: [{ at: '2026-12-22T16:45:00Z', downMinutes: 2, kept: 157, interrupted: [
      { item: 'night/' + first.name, step: 'rewrite' }, { item: 'night/' + second.name, step: 'tests' },
    ] }] };
}
function timeSpent(facts: ReportFacts): string {
  return confessionDetails(facts, summarize(facts)).find(group => group.title === 'Where the time went')?.lines.map(value => plainText(value)).join('') ?? '';
}
it('names both interrupted workers in confessions and counts kept and restarted steps in the timelines', () => {
  const facts = restartedNight();
  const sentence = '2 min down across 1 restart at 2026-12-22 16:45, in the middle of #7367 (taking back the test edits) and #7388 (writing the rollback) (times may overlap).';
  expect(timeSpent(facts)).toBe(sentence);
  for (const output of [renderHtml(facts), renderMarkdown(facts)]) {
    expect(output).toContain(sentence);
    expect(output).toContain('last sign of life 16:43, back at 16:45 (2 min later), 157 finished steps kept, 2 interrupted');
    expect(output).not.toContain('change not known');
  }
});
it.each([0, 1, 2])('counts only matching later step starts as started again: %s', count => {
  const facts = restartedNight();
  facts.starts = [
    { item: 'night/' + (facts.cards[0]?.name ?? ''), step: 'suite', at: '2026-12-22T16:46:00Z' },
    ...(facts.restarts[0]?.interrupted.slice(0, count).map(entry => ({ item: entry.item ?? '', step: entry.step ?? '', at: '2026-12-22T16:46:00Z' })) ?? []),
  ];
  for (const output of [renderMarkdown(facts), renderHtml(facts)]) {
    expect(output).toContain(['2 interrupted', '1 started again, 1 interrupted', '2 started again'][count]);
    if (count === 0) expect(output).not.toContain('started again');
  }
});
it('names one interrupted worker or says between two steps', () => {
  const facts = restartedNight();
  facts.restarts = facts.restarts.map(event => ({ ...event, interrupted: event.interrupted.slice(0, 1) }));
  expect(timeSpent(facts)).toContain('in the middle of #7388 (writing the rollback) (times may overlap).');
  facts.restarts = facts.restarts.map(event => ({ ...event, interrupted: [] }));
  expect(timeSpent(facts)).toContain('2026-12-22 16:45, between two steps (times may overlap).');
});
it.each([
  ['night/survey', 'baseline', 'checking the original suite'],
  ['night/canary', 'gate', 'checking the SonarQube gate'],
  ['night/headline', 'headline', 'writing the final report'],
  [null, 'baseline', 'checking the original suite'],
])('names only the step for interrupted %s work', (item, step, words) => {
  const facts = restartedNight();
  facts.restarts = facts.restarts.map(event => ({ ...event, interrupted: [{ item, step }] }));
  expect(timeSpent(facts)).toBe(`2 min down across 1 restart at 2026-12-22 16:45, in the middle of ${words} (times may overlap).`);
});
it('limits each phrase to three steps and separates restart phrases', () => {
  const facts = restartedNight();
  facts.restarts = facts.restarts.map(event => ({ ...event, interrupted: [
    ...event.interrupted, { item: null, step: 'baseline' }, { item: null, step: 'publish' }, { item: null, step: 'gate' },
  ] }));
  const first = facts.restarts[0];
  if (!first) throw new Error('Missing restart fixture');
  facts.restarts.push({ ...first, at: '2026-12-22T16:55:00Z', interrupted: [] });
  const text = timeSpent(facts);
  expect(text).toContain('checking the SonarQube gate, publishing the pull request, checking the original suite and 2 more; 2026-12-22 16:55, between two steps');
  expect(text).not.toContain('#7367 (taking back the test edits)');
});
it('uses the same descriptions and kept counts in technical details beyond five restarts, including a stop by hand', () => {
  const facts = restartedNight();
  const first = facts.restarts[0];
  if (!first) throw new Error('Missing restart fixture');
  facts.restarts = Array.from({ length: 6 }, (_, index) => ({ ...first,
    at: `2026-12-22T16:${String(45 + index)}:00Z`, kept: 157 + index, stoppedByHand: index === 5 }));
  expect(timeSpent(facts)).toContain('; and 1 more, listed in the technical details');
  expect(timeSpent(facts)).not.toContain('16:50');
  for (const output of [renderHtml(facts), renderMarkdown(facts)]) {
    const details = output.split('<summary>Technical details</summary>')[1] ?? '';
    expect(details).toContain('2026-12-22 16:50, stopped by hand, in the middle of #7367 (taking back the test edits) and #7388 (writing the rollback)');
    expect(details).toContain('stopped by hand, last sign of life 16:48, back at 16:50 (2 min later), 162 finished steps kept, 2 interrupted');
    expect(details).not.toContain('step not recorded');
  }
  expect(plainText(restartContext(facts, { ...first, stoppedByHand: true }))).toContain('stopped by hand, in the middle of');
});
