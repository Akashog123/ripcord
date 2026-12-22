import assert from 'node:assert/strict';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../../src/report/index.js';
import { confessionDetails, confessions } from '../../src/report/confessions.js';
import { plainText } from '../../src/report/presentation.js';
import { axis } from '../../src/report/timeline-axis.js';
import { fullNight, makeCard } from './report-night.js';

export const morningChecks = {
  spending(): void {
    const facts = { ...fullNight(), ended: null, spend: { ...fullNight().spend,
      tirionMicros: 1_000_000, omegaMicros: 520_000, reservedMicros: 10_200_000, unknownCalls: 2 } };
    for (const render of [renderHtml, renderMarkdown]) {
      const output = render(facts);
      assert.ok(output.includes('spent so far (estimated)'));
      assert.ok(output.includes('$1.52 estimated; up to $10.20 more is set aside for work that is running'));
      assert.ok(output.includes('2 calls had no known price and count with the full amount set aside for them'));
      const ended = render({ ...facts, ended: facts.plannedEnd, spend: { ...facts.spend, reservedMicros: 0 } });
      assert.ok(ended.includes('spent (estimated)'));
      assert.ok(!ended.includes('more is set aside'));
      assert.ok(!ended.includes('$11.72'));
    }
  },
  waitingCards(): void {
    const ready = makeCard(1, 'ready');
    const untouched = makeCard(2, 'not_checked', { sentence: 'The night ended.' });
    const pending = makeCard(3, 'not_checked', { sentence: 'Waiting for the model.' });
    const attempted = makeCard(4, 'not_checked', { attempts: [{ number: 1, result: 'stopped', minutes: 1, step: 'rewrite', why: null }] });
    const facts = { ...fullNight(), ended: null, cards: [ready, untouched, attempted], pendingCards: [pending] };
    assert.ok(renderCard(pending, facts).startsWith('No result yet:'));
    assert.ok(renderCard(untouched, facts).includes('Technical details'));
    assert.ok(renderCard(pending, { ...facts, ended: facts.plannedEnd }).startsWith('Not checked:'));
    for (const render of [renderHtml, renderMarkdown]) {
      const output = render(facts).split('The cards')[1]?.split('How to check this report')[0] ?? '';
      assert.equal(output.match(/class="card"/gu)?.length, 2);
      assert.ok(output.includes('<details class="waiting-cards"><summary>2 changes without a result</summary>'));
      assert.ok(output.includes('#7383 Example change 3: Waiting for the model.'));
      assert.ok(output.indexOf('waiting-cards') > output.indexOf('id="' + attempted.name + '"'));
      assert.ok(output.includes('id="' + ready.name + '"'));
      assert.ok(!output.includes('<summary>Not checked: #7382'));
    }
  },
  omitted(): void {
    const phrases: Record<string, [string, string]> = {
      'no-source': ['touches no source file', 'touch no source file'],
      title: ['is a release, chore or earlier revert', 'are releases, chores or earlier reverts'],
      'no-tests': ['changes no test', 'change no test'], old: ['is older than the window', 'are older than the window'],
      'branch-merge': ['is a merge commit', 'are merge commits'], limit: ['is above the limit for one night', 'are above the limit for one night'],
      'too-large': ['is too large to read', 'are too large to read'],
    };
    for (const [code, verbs] of Object.entries(phrases)) {
      for (const count of [1, 171]) {
        const facts = { ...fullNight(), cards: [], scope: { taken: 0, left: { [code]: count } } };
        const group = confessionDetails(facts, summarize(facts)).find(group => group.title === 'What we did not check');
        const text = group?.lines.map(value => plainText(value)).join('\n') ?? '';
        assert.ok(text.includes(String(count) + (count === 1 ? ' change ' : ' changes ') + (verbs[count === 1 ? 0 : 1])));
        assert.ok(text.includes(count === 1 ? 'was left out.' : 'were left out.'));
      }
    }
  },
  baseline(): void {
    const facts = fullNight();
    facts.baseline = { tests: 3, files: 2, checks: [],
      knownRed: [{ name: 'first', file: 'one.js' }, { name: 'second', file: 'two.js' }],
      unstable: [{ name: 'third', file: 'three.js' }],
      excluded: [{ file: 'test/build/error-serializer.test.js', reason: 'did not complete in 1 of 3 runs' }] };
    const lines = confessionDetails(facts, summarize(facts)).find(group => group.title === 'What was already broken')?.lines.map(value => plainText(value)) ?? [];
    assert.ok(lines.includes('Already failing before we started: first (one.js), second (two.js).'));
    assert.ok(lines.includes('Unstable before we started: third (three.js).'));
    assert.ok(lines.includes('Left out: test/build/error-serializer.test.js, because it did not complete in 1 of 3 runs.'));
    for (const render of [renderMarkdown, renderHtml]) {
      const output = render(facts);
      assert.ok(!output.includes('one.js). Unstable before'));
    }
  },
  confessions(): void {
    const facts = { ...fullNight(), cards: [makeCard(1, 'not_checked', { sentence: 'Not checked: this undo changes installed packages.' }),
      makeCard(2, 'not_checked', { sentence: 'Service was down.' })], outages: [] };
    const lines = confessionDetails(facts, summarize(facts)).find(group => group.title === 'What we did not check')?.lines.map(value => plainText(value)) ?? [];
    assert.ok(lines.includes('Not checked, because the undo changes installed packages: #7381 Example change 1.'));
    assert.ok(lines.includes('Not checked (Service was down): #7382 Example change 2.'));
    facts.confessions = Array.from({ length: 20 }, (_, index) => ({ kind: 'warning', item: null, at: facts.started, text: 'Problem ' + String(index) }));
    const result = confessions(facts, summarize(facts));
    assert.deepEqual(result.empty.map(value => plainText(value)), ['We also looked for crashes and outages, and found none.']);
    const mistakes = result.groups.find(group => group.title === 'What we got wrong');
    assert.equal(mistakes?.lines.filter(value => plainText(value).includes('more, listed in the technical details')).length, 1);
  },
  timeline(): void {
    const from = Date.parse('2026-05-02T13:35:00Z'), to = from + 61 * 60_000;
    const labels = axis({ from, to }, 0, at => String((16 + (at - from) / (to - from) * 268) / 300 * 100) + '%');
    assert.ok(labels.includes('>13:35</text>'));
    assert.ok(labels.includes('>14:36</text>'));
    const positions = Array.from(labels.matchAll(/x="([\d.]+)%"[^>]*text-anchor="([^"]+)"/gu), match => ({ x: Number(match[1]) * 3, anchor: match[2] }));
    positions.slice(1).forEach((position, index) => {
      const previous = positions[index];
      assert.ok(previous);
      const right = previous.x + (previous.anchor === 'start' ? 36 : 18);
      const left = position.x - (position.anchor === 'end' ? 36 : 18);
      assert.ok(left - right >= 8);
    });
    const card = makeCard(1, 'gave_up');
    const facts = { ...fullNight(), cards: [card], restarts: [], outages: [], spans: [{ name: card.name, from: fullNight().started, to: fullNight().plannedEnd }] };
    const output = renderHtml(facts);
    assert.ok(output.includes('Grey outline:'));
    assert.ok(!output.includes('Blue: ready.'));
  },
  cardLists(): void {
    const card = makeCard(1, 'ready', { kept: ['docs/Reference/Errors.md', 'docs/Reference/Routes.md'],
      olderLost: [93, 94, 95].map(number => ({ file: 'lib/handle-request.js', line: number, text: '    return old();' })),
      attempts: [{ number: 1, result: 'passed', minutes: 7, step: 'sonar', why: null }],
      tirion: { sessions: [], toolCalls: 13, refused: 1, minutes: 2, micros: 250_000, unknownCalls: 0, estimated: true, words: '' } });
    const facts = { ...fullNight(), cards: [card] };
    for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
      assert.ok(output.includes('Left as it is on purpose: docs/Reference/Errors.md, docs/Reference/Routes.md.'));
      assert.ok(!output.includes(':93:     return'));
      assert.ok(output.includes('Attempt 1 passed all checks in 7 min.'));
      assert.ok(output.includes('13 tool calls; 1 refused; 2 min; estimated $0.25.'));
    }
    assert.ok(renderHtml(facts).includes('<ul><li>lib/handle-request.js:93: return old();</li>'));
    assert.ok(renderMarkdown(facts).includes('- lib/handle-request.js:93: return old();\n- lib/handle-request.js:94: return old();'));
  },
};
