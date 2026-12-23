import assert from 'node:assert/strict';
import { renderHtml, renderMarkdown } from '../../src/report/render.js';
import { confessions } from '../../src/report/confessions.js';
import { summarize } from '../../src/report/summarize.js';
import { outageFacts } from '../../src/report/collect-history.js';
import type { DurableEvent } from '../../src/durable/ledger.js';
import { fullNight, makeCard } from './report-night.js';

const at = (minute: number): string => new Date(Date.UTC(2026, 11, 22, 4, minute)).toISOString();
function event(minute: number, kind: string, step: string, reason = '', item = 'n/a'): DurableEvent {
  return { sequence: minute, time: at(minute), shift: 'n', item, level: 'INFO', kind, message: reason, data: { epoch: 'write-1', step, reason } };
}
assert.deepEqual(outageFacts([event(19, 'unavailable', 'plan', 'HTTP 503'),
  event(20, 'unavailable', 'rewrite', 'Money reserved by other work'), event(21, 'unavailable', 'inspect', 'folder is busy'),
  event(25, 'finished', 'inspect', '', 'n/b'), event(26, 'unavailable', 'rewrite', 'model overloaded', 'n/c'),
  event(28, 'finished', 'rewrite', '', 'n/c')]), [{ service: 'Models', minutes: 9, from: at(19), to: at(28) }]);
const facts = { ...fullNight(), cards: [makeCard(1, 'ready', { git: { state: 'conflict' as const, conflicts: [] } })] };
assert.ok(renderMarkdown(facts).includes('1 tested rollback is waiting, and Git could not do it alone'));
assert.ok(renderMarkdown(facts).includes('**1** changes looked at'));
const cards = Array.from({ length: 118 }, (_, i) => makeCard(i + 1, 'not_checked', { sentence: 'The night ended.' }));
assert.ok(renderMarkdown({ ...facts, cards }).includes('and 113 more, listed under'));
assert.equal(confessions(fullNight(), summarize(fullNight())).groups.reduce((n, group) => n + group.lines.length, 0), 12);
for (const render of [renderHtml, renderMarkdown]) {
  const interrupted = { ...facts, spend: { ...facts.spend, unknownCalls: 2 } };
  assert.ok(render(interrupted).includes('2 runs reported no cost and count with an upper estimate each.'));
  const duplicate = makeCard(1, 'gave_up', { attempts: [{ number: 2, result: 'failed', step: 'tests', minutes: 1,
    why: 'attempt 2 failed. Test edits are not allowed.' }] });
  const paragraphs = render({ ...facts, cards: [duplicate] }).split(/<\/(?:p|li)>|\n/u);
  for (const paragraph of paragraphs) assert.doesNotMatch(paragraph, /failed[^\n]*attempt 2 failed/iu);
  const detail = render({ ...facts, cards }).split('<summary>Technical details</summary>')[1] ?? '';
  for (const card of cards) assert.ok(detail.includes(card.title));
}
const timeline = renderHtml({ ...facts, started: at(0), ended: at(31), restarts: [],
  spans: [{ name: facts.cards[0]?.name ?? '', from: at(1), to: at(30) }],
  outages: Array.from({ length: 5 }, (_, i) => ({ service: 'Models', minutes: 6, from: at(19 + i), to: at(25 + i) })) });
assert.ok(timeline.includes('The model server was not reachable for 6 min, 04:19 to 04:25.'));
assert.ok(timeline.includes('and 2 more, listed in the technical details'));
console.log('Focused report checks passed.');
