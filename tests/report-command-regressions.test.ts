import { expect, it } from 'vitest';
import { collectedCard } from '../src/report/collect-card.js';
import { confessions, confessionDetails } from '../src/report/confessions.js';
import { collectFacts } from '../src/report/collect.js';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../src/report/index.js';
import { plainText } from '../src/report/presentation.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { emptyNight, makeCard } from './fixtures/report-night.js';
import { nightWorld } from './fixtures/night-world.js';
import { withDirectory } from './fixtures/repo.js';

function checkedNight() {
  return { ...emptyNight(), canary: { result: 'rejected' as const, pull: null, conditions: [] } };
}

it('keeps total trace lines, recounts and SonarQube reanalyses in collected cards', () => {
  const facts = readyFacts();
  if (!facts.trace) throw new Error('Missing trace');
  facts.trace.left = Array.from({ length: 20 }, (_, line) => ({ file: 'src/a.mjs', line, text: 'left' }));
  facts.trace.leftCount = 37;
  facts.recounted = [{ file: 'test/a.mjs', line: 8, old: '97 errors', new: '96 errors' }];
  facts.sonarReanalyses = 2;
  const card = collectedCard({ key: 'night/change', shift: 'night', name: facts.change.name, title: facts.change.title,
    payload: { base: 'a'.repeat(40) }, outcome: 'ready', reason: 'Checked.', priority: 0,
    added: facts.change.date, notBefore: null, closed: facts.change.date }, facts);
  expect(card.trace?.left).toBe(37);
  expect(card).toMatchObject({ recounted: facts.recounted, sonarReanalyses: 2 });
  for (const output of [renderCard(card, checkedNight()), renderMarkdown({ ...checkedNight(), cards: [card] }), renderHtml({ ...checkedNight(), cards: [card] })]) {
    expect(output).toContain('Recounted: test/a.mjs:8, 97 became 96.');
    expect(output).toContain('SonarQube was asked again twice.');
  }
});

it('counts exclusions from the newest completed survey, not the sum or an unfinished survey', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const ledger = world.durable.ledger;
      const shift = ledger.startShift({ id: 'night', mode: 'live', baseCommit: 'a'.repeat(40),
        plannedEnd: new Date(world.clock.now().getTime() + 3_600_000) });
      for (const [name, count, done] of [['survey', 2, true], ['survey-2', 3, true], ['survey-3', 99, false]] as const) {
        world.advance(1000);
        const item = ledger.addItem({ shift: shift.id, name, title: name, payload: { excluded: { old: count } } });
        if (done) ledger.closeItem(item.key, 'ready', 'Survey finished.');
      }
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: shift.id });
      expect(facts.scope.left).toEqual({ old: 3 });
    } finally { await world.close(); }
  });
});

it.each([false, true])('uses the newest survey counts, skipping a closed survey with no result: empty counts %s', emptyCounts => {
  return withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const ledger = world.durable.ledger;
      ledger.startShift({ id: 'night', mode: 'live', baseCommit: 'a'.repeat(40),
        plannedEnd: new Date(world.clock.now().getTime() + 3_600_000) });
      const complete = ledger.addItem({ shift: 'night', name: 'survey', title: 'Completed survey', payload: { excluded: { old: 3, 'no-tests': 2 } } });
      ledger.closeItem(complete.key, 'ready', 'Survey finished.');
      world.advance(1000);
      const later = ledger.addItem({ shift: 'night', name: 'survey-2', title: 'Later survey', payload: emptyCounts ? { excluded: {} } : null });
      ledger.closeItem(later.key, emptyCounts ? 'ready' : 'not_checked', emptyCounts ? 'Survey finished.' : 'The night ended.');
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      expect(facts.scope.left).toEqual(emptyCounts ? {} : { old: 3, 'no-tests': 2 });
    } finally { await world.close(); }
  });
});

it('does not deny a recovered step crash when the program never restarted', () => {
  const facts = { ...checkedNight(), confessions: [{ at: '2026-05-02T01:00:00Z', kind: 'crashed', item: 'night/c-a', text: 'The suite crashed, then recovered.' }] };
  expect(confessions(facts, summarize(facts)).empty.map(value => plainText(value)).join(' ')).not.toContain('crashes');
});

it.each([false, true])('claims overload retries only with a later recorded start: %s', retried => {
  const facts = checkedNight();
  facts.confessions = [1, 2].map(minute => ({ at: `2026-05-02T01:0${String(minute)}:00Z`, kind: 'unavailable', item: 'night/c-a', text: 'Model server overloaded' }));
  facts.starts = retried ? [{ at: '2026-05-02T01:03:00Z', item: 'night/c-a' }] : [];
  const text = confessionDetails(facts, summarize(facts)).flatMap(group => group.lines.map(value => plainText(value))).join(' ');
  expect(text).toContain(retried ? 'Those changes waited and were tried again.' : 'and were not tried again before the end');
});

it('escapes a title ending in a backslash before the Markdown link delimiter', () => {
  const card = makeCard(1, 'ready', { title: 'Trailing\\', pull: { number: 1, url: 'https://github.com/test/repo/pull/1', draft: false } });
  expect(renderMarkdown({ ...checkedNight(), cards: [card] })).toContain('[#7381 Trailing\\\\](<https://github.com/test/repo/pull/1>)');
});

it('groups new lines by file, caps them at twelve and renders source as code', () => {
  const card = makeCard(1, 'ready', { trace: { left: 0, sameAsGit: null, dropped: [],
    added: Array.from({ length: 18 }, (_, index) => ({ file: 'lib/content-type-parser.js', line: 253 + index, text: '  return "<script>";' })) } });
  const facts = { ...checkedNight(), cards: [card] };
  const heading = 'Read these lines in lib/content-type-parser.js, new in this rollback:';
  for (const output of [renderCard(card, facts), renderMarkdown(facts), renderHtml(facts)]) {
    expect(output.split(heading)).toHaveLength(2);
    expect(output).toContain('253:');
    expect(output).toContain('264:');
    expect(output).not.toContain('265:');
    expect(output).toContain('and 6 more');
  }
  for (const output of [renderMarkdown(facts), renderHtml(facts)]) {
    expect(output).toContain('<pre><code>253:');
    expect(output).toContain('&lt;script&gt;');
  }
});
