import { describe, expect, it } from 'vitest';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { controlSentence } from '../src/report/document.js';
import { plainText } from '../src/report/presentation.js';
import { summarize } from '../src/report/summarize.js';
import { emptyNight, fullNight, makeCard } from './fixtures/report-night.js';

function confessionText(): string {
  return renderMarkdown(fullNight()).split('## 3:40 AM confessions')[1]?.split('## The numbers')[0]?.split('## What the crew learned')[0] ?? '';
}

describe('plain morning reading regressions', () => {
  it('uses five bold confession groups in order and preserves reasons and follow-up', () => {
    const text = confessionText();
    const labels = ['What we got wrong', 'What we could not do', 'What we did not check', 'What was already broken', 'Where the time went'];
    expect(Array.from(text.matchAll(/^\*\*(.*?)\*\*$/gmu), (match) => match[1])).toEqual(labels);
    expect(text).toContain('#7381 Keep named params on nested routers: the first attempt failed: The newer prefix was removed. The second one passed.');
    expect(text).toContain('#7386 Parse quoted cookie values: One cookie-parser line remains after the rewrite budget ran out.');
    expect(text).toContain('4 changes are older than the window and were left out.');
    expect(text).toContain('2 changes are above the limit for one night and were left out.');
    expect(text).toContain('Before we started: 415 tests in 28 files, lint and type check green.');
    expect(text).toContain('We also looked for crashes, and found none.');
    expect(text).not.toContain('c-aaaaaaaaa1');
    expect(text).not.toContain('Baseline check:');
  });

  it('groups unchecked changes with the same reason on one line', () => {
    const cards = [1, 2].map((index) => makeCard(index, 'not_checked', { sentence: 'Changes installed packages.' }));
    const text = renderMarkdown({ ...emptyNight(), cards }).split('## The numbers')[0] ?? '';
    expect(text).toContain('- Not checked (Changes installed packages): #7381 Example change 1, #7382 Example change 2.');
    expect(text.match(/^- Not checked \(Changes installed packages\):/gmu)).toHaveLength(1);
  });

  it('ends a shortened unchecked list after the technical-details pointer', () => {
    const cards = Array.from({ length: 103 }, (_, index) => makeCard(index + 1, 'not_checked', { sentence: 'Service was down.' }));
    for (const render of [renderMarkdown, renderHtml]) {
      const text = render({ ...emptyNight(), cards, scope: { taken: cards.length, left: {} } });
      expect(text.replaceAll('&quot;', '"')).toContain('Example change 5, and 98 more, listed under "Not checked" in the technical details.');
      expect(text).not.toContain('Example change 5. and');
    }
  });

  it('omits empty groups and zero time entries without losing the green baseline', () => {
    const facts = fullNight();
    facts.cards = [];
    facts.confessions = [];
    facts.scope = { taken: 0, left: {} };
    facts.restarts = [];
    facts.outages = [{ service: 'Models', minutes: 0 }];
    facts.idleMinutes = 0;
    facts.baseline = { tests: 1, files: 1, checks: [{ name: 'lint', state: 'green' }], knownRed: [], unstable: [], excluded: [] };
    const text = renderMarkdown(facts).split('## 3:40 AM confessions')[1]?.split('## The numbers')[0]?.split('## What the crew learned')[0] ?? '';
    expect(text).toContain('**What was already broken**');
    expect(text).toContain('Before we started: 1 test in 1 file, lint green.');
    for (const title of ['What we got wrong', 'What we could not do', 'What we did not check', 'Where the time went']) {
      expect(text).not.toContain('**' + title + '**');
      expect(text).not.toContain('Nothing to confess about:');
    }
    expect(text).toContain('We also looked for crashes and excluded files, and found none.');
    expect(text).not.toContain('0 min');
    expect(text).not.toContain('waiting for');
  });

  it.each([
    { state: 'conflict' as const, same: true, label: 'could not' },
    { state: 'clean' as const, same: true, label: 'could, and we got the same' },
    { state: 'clean' as const, same: false, label: 'could, and we differ' },
    { state: 'clean' as const, same: null, label: 'could; comparison unknown' },
    { state: 'gone' as const, same: true, label: 'unknown' },
  ])('keeps Git state separate from the comparison: $state, $same', ({ state, same, label }) => {
    const card = makeCard(1, 'ready', {
      control: false, git: { state, conflicts: [] },
      trace: { left: 0, added: [], dropped: [], sameAsGit: same },
      noticed: [1, 2, 3].map((number) => ({ file: 'tests/router.ts', name: 'test ' + String(number) })),
    });
    const facts = { ...fullNight(), cards: [card] };
    const report = renderMarkdown(facts);
    const row = report.split('## Pull these if you must')[1]?.split('\n## ')[0] ?? '';
    expect(row).toContain('| ' + label + ' | tests/router.ts: test 1 and 2 more |');
    expect(row).not.toContain('test 2');
    expect(row).not.toContain('test 3');
    const cards = report.split('## The cards')[1]?.split('\n## ')[0] ?? '';
    for (const number of [1, 2, 3]) expect(cards).toContain('- tests/router.ts: test ' + String(number));
  });

  it('keeps the short numbers paragraph grammatical for unknown comparisons', () => {
    for (const count of [1, 2]) {
      const facts = { ...fullNight(), cards: Array.from({ length: count }, (_, index) => makeCard(index + 1, 'ready', { control: true })) };
      const text = plainText(controlSentence(summarize(facts)));
      expect(text).toBe("No rollback could be compared with Git's own undo this night.");
      expect(renderMarkdown(facts)).toContain('**' + String(count) + '** changes looked at');
    }
    expect(renderHtml({ ...fullNight(), cards: [makeCard(1, 'ready')] })).toContain('<strong>1</strong>ready</div>');
  });

  it('puts reasons and numbered dependencies first in warning lines', () => {
    const text = renderMarkdown(fullNight()).split('## Do not pull these')[1]?.split('## No test would notice')[0] ?? '';
    expect(text.trim().split('\n\n')).toEqual([
      'Do not undo #7385 Reject encoded traversal in static files: a known flaw comes back, CVE-2026-12345.',
      '#7384 Flush streamed responses early cannot be undone alone. It needs #7401 Stop writes after abort undone first.',
    ]);
    expect(text).not.toMatch(/\bc-[\w-]+/gu);
  });

  it('keeps the four-column table readable below 640 px with selectable command boxes', () => {
    const document = renderHtml(fullNight());
    expect(document).toContain('@media(max-width:639px){.ready-table,.ready-table tbody,.ready-table tr{display:block;min-width:0;width:100%}');
    expect(document).toContain('.table-box{overflow-x:visible}');
    expect(document).toContain('.command,.undo{user-select:all;');
    expect(document).toContain('<div class="command" tabindex="0"><code>npx ripcord undo 7381</code></div>');
    const table = document.split('<table class="ready-table">')[1]?.split('</table>')[0] ?? '';
    expect(Array.from(table.matchAll(/<th scope="col">(.*?)<\/th>/gu), (match) => match[1])).toEqual(['Change', 'Git alone', 'Tests that notice', 'Undo it']);
    expect(table).toContain('<a href="https://github.com/harbor/web/pull/8101">#7381 Keep named params on nested routers</a>');
    const cellLabels = Array.from(table.matchAll(/data-label="([^"]*)"/gu), (match) => match[1]);
    expect(cellLabels).toEqual(['Change', 'Git alone', 'Tests that notice', 'Undo it', 'Change', 'Git alone', 'Tests that notice', 'Undo it']);
  });
});
