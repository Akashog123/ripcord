import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../src/report/index.js';
import { emptyNight, fullNight, killedNight, makeCard } from './fixtures/report-night.js';
import { duration, plural } from '../src/report/text.js';

const fixture = (name: string) => new URL('./fixtures/' + name, import.meta.url);
function assertBalanced(document: string): void {
  const stack: string[] = [];
  for (const match of document.matchAll(/<(\/?)([a-z][\w-]*)(?:\s[^<>]*?)?>/giu)) {
    const [, closing, name] = match;
    if (name === undefined || name === 'meta') continue;
    if (closing === '/') expect(stack.pop()).toBe(name);
    else stack.push(name);
  }
  expect(stack).toEqual([]);
}
function numbers(text: string): number[] {
  return Array.from(text.matchAll(/\d+/gu), (match) => Number(match[0]));
}

describe('morning report', () => {
  it('matches both stored full-night snapshots', async () => {
    const facts = fullNight();
    expect(renderMarkdown(facts)).toBe(await readFile(fixture('report-night.md'), 'utf8'));
    expect(renderHtml(facts)).toBe(await readFile(fixture('report-night.html'), 'utf8'));
  });

  it('derives every aggregate number in the Markdown numbers section from summarize', () => {
    const facts = fullNight();
    const s = summarize(facts);
    expect(s.outcomes).toEqual({ ready: 2, unwitnessed: 1, tangled: 1, brings_back: 1, gave_up: 1, not_checked: 2 });
    expect(s).toMatchObject({ total: 8, readyBeyondGit: 1, controls: 3, matches: 2, repaired: 1, sonarRejected: 1, attemptMinutes: 91, tirionMinutes: 42, checkMinutes: 20, unknownChecks: 3 });
    const report = renderMarkdown(facts);
    const section = report.split('## The numbers')[1]?.split('| Fact | Value |')[0] ?? '';
    expect(numbers(section)).toEqual([
      s.sonarRejected,
      s.outcomes.ready, s.outcomes.tangled, s.outcomes.brings_back, s.outcomes.unwitnessed, s.outcomes.gave_up, s.outcomes.not_checked,
    ]);
    expect(section).not.toContain('unknown: 0');
    expect(section).toContain('SonarQube rejected ' + plural(s.sonarRejected, 'rollback') + '.');
    const confessions = report.split('## 3:40 AM confessions')[1]?.split('## What the crew learned')[0] ?? '';
    expect(confessions).toContain(duration(s.failedAttemptMinutes) + ' on attempts that failed');
    expect(confessions).toContain(duration(s.stoppedAttemptMinutes) + ' on attempts that were cut off');
    expect(confessions).toContain(duration(s.idleMinutes) + ' idle');
    const comparison = "Tirion matched Git's exact undo in 2 of 3 cases where Git could do it alone.";
    expect(report.split(comparison)).toHaveLength(2);
    expect(section).not.toContain(comparison);
    expect(renderHtml(facts).split('Tirion matched Git&#39;s exact undo')).toHaveLength(2);
    expect(report).toContain('| Worked | 2 h 14 min |\n| Idle | 4 h 29 min |\n| Restarts | no restarts |\n| Changes looked at | 8 |\n| Left out | 6 |');
    expect(report).toContain('| Change | Git alone | Tests that notice | Undo it |\n| --- | --- | --- | --- |\n| [#7381 Keep named params on nested routers](<https://github.com/harbor/web/pull/8101>) | could not | test/router.test.ts: keeps nested route parameters | npx ripcord undo 7381 |');
  });

  it('does not trust the prewritten headline, scope total or unrelated service counters for card counts', () => {
    const facts = fullNight();
    facts.headline = '999 rollbacks for invented/project';
    facts.scope.taken = 999;
    facts.sonarFound = 999;
    facts.gateErrors = 999;
    expect(renderMarkdown(facts)).not.toContain('999');
    expect(summarize(facts).total).toBe(8);
  });

  it('handles an empty night without inventing evidence', () => {
    const facts = emptyNight();
    for (const text of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(text).toContain('SonarQube never judged our planted bug this night, so nothing is called ready.');
      expect(text).not.toContain('tested rollbacks waiting');
      expect(text).toContain('No rollback reached SonarQube.');
      expect(text).toContain('We do not know the state of the base tests or checks.');
      expect(text).not.toContain('Before we started: 0 tests');
      expect(text).toContain('Do not pull any rollback');
      expect(text).not.toContain('NaN');
    }
  });

  it('lists both kills and downtime in the declared zone without inventing an end', () => {
    const facts = killedNight();
    for (const text of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(text).toContain('Times are UTC');
      expect(text).toContain('2026-05-02 00:41');
      expect(text).toContain('2026-05-02 02:12');
      expect(text).toContain('8 min down across 2 restarts');
      expect(text).toContain('This night is still open.');
      expect(text).not.toContain('Ended unknown');
      expect(text).toContain('between two steps');
      expect(text).toContain('in the middle of #7381 (writing the rollback)');
      expect(text).not.toContain('step not known');
      expect(text).not.toContain('while working on c-aaaaaaaaa1');
    }
    expect(summarize(facts).restarts).toBe(2);
  });

  it('preserves unknown downtime and names recorded crew trace files in both formats', () => {
    const facts = killedNight();
    facts.restarts = [{ at: facts.started, downMinutes: null, interrupted: [], kept: 0 }];
    facts.outages = [{ service: 'SonarQube', minutes: null }];
    facts.traces = [{ id: 'crew-id', file: '.ripcord/traces/night-start.json' }];
    expect(summarize(facts)).toMatchObject({ downtimeMinutes: null, outageMinutes: null });
    for (const text of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(text).toContain('downtime not known');
      expect(text).toContain('time not known waiting for SonarQube');
      expect(text).toContain('Trace id: crew-id; file: .ripcord/traces/night-start.json');
    }
  });
  it('puts a missed canary first in confessions and warns before offering pulls', () => {
    const facts = fullNight();
    facts.canary.result = 'not_rejected';
    const report = renderMarkdown(facts);
    const confession = report.split('## 3:40 AM confessions')[1] ?? '';
    expect(confession.trimStart()).toMatch(/^STOP: SonarQube did not reject the known bug/u);
    expect(report).toContain('Do not pull any rollback');
    expect(report).not.toContain('## Pull these if you must');
    for (const item of [
      'Already failing before we started: renews a short-lived certificate (test/tls.test.ts).',
      'Unstable before we started: closes a socket before timeout (test/stream.test.ts).',
      'Left out: test/browser.test.ts, because no browser on this worker.',
      "The inspector's objection was ignored.", 'One cookie-parser line remains after the rewrite budget ran out.',
      '**What we did not check**', 'The model service was down when the body-buffer check was due', '17 min waiting for the model server',
    ]) expect(confession).toContain(item);
  });

  it('uses singular words for one test, attempt count and rollback', () => {
    const card = makeCard(1, 'ready', { noticed: [{ file: 'router.ts', name: 'notices' }], suite: { passed: 1, failed: 0, knownRed: 0, skipped: 0 } });
    const facts = { ...emptyNight(), cards: [card], canary: { result: 'rejected' as const, pull: null, conditions: [] } };
    expect(renderMarkdown(facts)).toContain('1 tested rollback is waiting');
    expect(renderCard(card, facts)).toContain('1 test passed');
    expect(renderCard(card, facts)).not.toContain('1 tests');
  });

  it('keeps all missing evidence unknown and a missing comparison out of matches', () => {
    const card = makeCard(1, 'not_checked', { control: true, trace: null, sonar: null, suite: null, inspector: null, tirion: null, checkMinutes: null, testedAt: 'invalid' });
    const facts = { ...emptyNight(), cards: [card] };
    expect(summarize(facts)).toMatchObject({ controls: 0, matches: 0, controlUnknown: 1 });
    const text = renderCard(card, facts);
    expect(text).toContain('Not recorded: SonarQube, suite, inspector, Tirion, trace, Git comparison, branch, final commit, trace id, test time, recheck duration.');
    const cardBody = text.split('How to check this report')[0] ?? '';
    expect(cardBody.match(/^Not recorded:/gmu)).toHaveLength(1);
    expect(cardBody).not.toContain('0 min');
  });

  it('labels stand-ins and starts a drill report and title with DRILL', () => {
    const facts = { ...fullNight(), mode: 'drill' as const };
    expect(renderMarkdown(facts)).toMatch(/^# DRILL/u);
    expect(renderHtml(facts)).toContain('<title>DRILL:');
    expect(renderHtml(facts)).toContain('Tirion, the models, GitHub and SonarQube were stand-ins.');
    expect(renderCard(makeCard(1, 'ready'), facts).trim().split('\n').every((line) => line.startsWith('DRILL '))).toBe(true);
  });

  it('is deterministic and leaves the one facts object untouched', () => {
    const facts = fullNight();
    const before = structuredClone(facts);
    expect(renderMarkdown(facts)).toBe(renderMarkdown(facts));
    expect(renderHtml(facts)).toBe(renderHtml(facts));
    expect(facts).toEqual(before);
  });

  it('produces balanced, self-contained HTML with one h1 and allowlisted links', () => {
    const document = renderHtml(fullNight());
    assertBalanced(document);
    expect(document.match(/<h1>/gu)).toHaveLength(1);
    expect(document).not.toMatch(/<script|<link|<img|<iframe|\ssrc=|url\(/giu);
    expect(document).toContain('<th scope="col">');
    expect(document).toContain('Read these lines in lib/router.ts, new in this rollback:');
    expect(document).toContain('<pre><code>84: return match.parent.params;</code></pre>');
    expect(document).toContain('overflow-x:auto');
    expect(document).toContain('max-width:880px');
    expect(document).toContain('@media print');
    for (const match of document.matchAll(/href="([^"]+)"/gu)) {
      const href = match[1] ?? '';
      if (href.startsWith('#')) expect(document).toContain(' id="' + href.slice(1) + '"');
      else expect(href).toMatch(/^https:\/\/(?:github\.com|sonarcloud\.io)\//u);
    }
    expect(document).toContain('if (!signal.aborted) write(chunk);');
    expect(document.replace('<!doctype html>', '').replace('if (!signal.aborted) write(chunk);', '')).not.toMatch(/\b(?:proven|guaranteed|safe)\b|\u2014|!|\p{Extended_Pictographic}/gu);
  });
});
