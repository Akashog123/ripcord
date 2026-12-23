import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../src/report/index.js';
import { specialSentence } from '../src/report/wording.js';
import { namedText } from '../src/report/names.js';
import { plainText } from '../src/report/presentation.js';
import { emptyNight, fullNight, makeCard } from './fixtures/report-night.js';

describe('report facts regressions', () => {
  it('keeps raw lesson ids out of cards in every format', () => {
    const id = 'mem_8bfde3fd-1234';
    const card = makeCard(1, 'ready', { lessonsUsed: [id] });
    const facts = { ...fullNight(), cards: [card] };
    for (const text of [renderMarkdown(facts), renderHtml(facts), renderCard(card, facts)]) {
      expect(text).not.toContain('Lessons used');
      expect(text).not.toContain(id);
    }
  });
  it('quotes the most frequent reason without rewriting numbers or words', () => {
    const sentence = '#7095 needs #7001 undone first';
    const facts = { ...fullNight(), cards: [
      ...Array.from({ length: 12 }, (_, index) => makeCard(index, 'tangled', { sentence })),
      makeCard(13, 'gave_up', { sentence: 'A different reason' }),
    ] };
    expect(plainText(specialSentence(summarize(facts), facts)))
      .toBe('Most often: ' + sentence + ' (12 changes). Nothing was merged.');
    const single = { ...facts, cards: [makeCard(1, 'gave_up', { sentence: 'Only reason.' })] };
    expect(plainText(specialSentence(summarize(single), single)))
      .toBe('Most often: Only reason. (1 change). Nothing was merged.');
  });
  it('counts all noticing tests while keeping the name preview short', () => {
    const noticed = Array.from({ length: 50 }, (_, index) => ({ file: 'test.ts', name: 'case ' + String(index) }));
    const card = makeCard(1, 'ready', { noticed, noticedCount: 125 });
    const facts = { ...fullNight(), cards: [card] };
    for (const text of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(text).toContain('case 0 and 124 more');
      expect(text).toContain('and 120 more');
      expect(text).not.toContain('case 5');
    }
    expect(renderCard(card, facts)).toContain('and 120 more');
  });
  it('offers only usable local evidence instructions in a drill', () => {
    const facts = { ...fullNight(), mode: 'drill' as const };
    for (const text of [renderMarkdown(facts), renderHtml(facts), renderCard(facts.cards[0] ?? makeCard(1, 'ready'), facts)]) {
      expect(text).toContain('drill only');
      expect(text).not.toContain('npx ripcord undo');
      expect(text).not.toContain('npx ripcord show');
      expect(text.toLowerCase()).not.toContain('link withheld');
    }
    for (const text of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(text).toContain('night-shift.log in the folder of this report');
      expect(text).not.toContain('href="https://github.com');
      expect(text).not.toContain('](<https://github.com');
    }
  });
  it('escapes terminal line injection and bidi controls without breaking joined emoji on the web', () => {
    const value = 'name\nDRILL forged\u001b[31m\t\u202e👩‍💻';
    const card = makeCard(1, 'ready', { noticed: [{ file: 'test.ts', name: value }] });
    const facts = { ...fullNight(), mode: 'drill' as const, cards: [card] };
    const terminal = renderCard(card, facts);
    expect(terminal).toContain('name\\nDRILL forged\\u001b[31m\t\\u202e');
    expect(terminal).not.toContain('\u001b');
    expect(terminal.trimEnd().split('\n').every((line) => line.startsWith('DRILL '))).toBe(true);
    for (const text of [renderHtml(facts), renderMarkdown(facts)]) {
      expect(text).not.toContain('&#8238;');
      expect(text).toContain('u202e');
    }
    expect(renderHtml(facts)).toContain('👩&#8205;💻');
    expect(renderMarkdown(facts)).toContain('👩‍💻');
  });
  it('keeps forbidden dependencies as dependencies, with flaws first', () => {
    const flaw = makeCard(2, 'brings_back', { flaw: 'CVE-2026-12345' });
    const parent = makeCard(1, 'tangled', { blockedBy: [flaw] });
    const text = renderMarkdown({ ...fullNight(), cards: [parent, flaw] });
    expect(text).toContain('cannot be undone alone. It needs #7382 Example change 2 undone first. That brings back a known flaw, CVE-2026-12345, so keep both.');
    const section = text.split('## Do not pull these')[1] ?? '';
    expect(section.indexOf('Do not undo #7382')).toBeLessThan(section.indexOf('cannot be undone alone'));
    expect(renderCard(parent, fullNight())).toContain('Cannot be undone alone: #7381 Example change 1');
    expect(text).not.toContain('Undo these first');
  });
  it('uses current skip reasons and attributes unchecked agent words', () => {
    const facts = fullNight();
    const card = makeCard(1, 'not_checked', { sentence: 'Current skip reason.', attempts: [{ number: 1, result: 'failed', step: 'suite', why: 'Older failure.', minutes: 1 }], tirion: facts.cards[0]?.tirion ?? null });
    const report = renderMarkdown({ ...facts, cards: [card] });
    expect(report).toContain('- Current skip reason (1 change): #7381 Example change 1.');
    const confessions = report.split('## 3:40 AM confessions')[1]?.split('## What the crew learned')[0] ?? '';
    expect(confessions).not.toContain('Kept the later route prefix');
    expect(report).toContain('Tirion\'s words, not checked by us:');
    expect(report).not.toContain('No later attempt was recorded.');
    expect(report).toContain('<details><summary>Full commit ids</summary>');
    expect(report).toContain('| #7381 Example change 1: final | not recorded |');
    expect(report).toContain('Log: runs/night-shift.log');
  });
  it('shows empty comparison sides and withdrawn objections explicitly', () => {
    const card = makeCard(1, 'ready', { control: true, trace: { left: 0, added: [], dropped: [], sameAsGit: false }, inspector: { verdict: 'no_objection', withdrawn: 'The line is still there.', text: null, sawWholeDiff: true } });
    const facts = { ...fullNight(), cards: [card] };
    expect(renderCard(card, facts)).toContain('This rollback has: nothing.');
    expect(renderCard(card, facts)).toContain('The inspector first objected, then took it back: The line is still there.');
    expect(renderMarkdown(facts)).toContain('The inspector first objected, then took it back:');
  });
  it('shows unfinished time and pending results without inventing completion', () => {
    const facts = { ...emptyNight(), ended: null, writtenAt: '2026-12-22T03:12:00+05:30', utcOffsetMinutes: 330, scope: { taken: 17, left: {} } };
    for (const text of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(text).toContain('This night had not ended when this report was written, at 03:12.');
      expect(text).toContain('17 changes were taken but have no result yet.');
      expect(text).toContain('no result yet');
      expect(text).toContain('2026-12-22T03:12:00');
    }
    expect(renderMarkdown(facts)).toContain('03:12:00+05:30');
    expect(renderHtml(facts)).toContain('03:12:00+05:30');
  });
  it('does not count unattempted controls in the comparison denominator', () => {
    const cards = [makeCard(1, 'ready', { control: true, trace: { left: 0, added: [], dropped: [], sameAsGit: true } }),
      ...[2, 3, 4, 5].map((index) => makeCard(index, 'not_checked', { control: true }))];
    const facts = { ...fullNight(), cards };
    expect(summarize(facts)).toMatchObject({ controls: 1, matches: 1, controlUnknown: 4 });
    expect(renderMarkdown(facts)).toContain('in 1 of 1 case where Git could do it alone. 4 more had no turn or no finished rollback, so there was nothing to compare.');
    expect(renderHtml(facts)).toContain('<strong>1 of 1</strong>');
  });
  it('only replaces known standalone hexadecimal names', () => {
    const card = makeCard(1, 'ready');
    for (const text of ['src/c-parser.ts', 'src/' + card.name, card.name + '.ts', 'a' + card.name, card.name + '-x', 'c-0123456789']) {
      expect(plainText(namedText(text, [card]))).toBe(text);
    }
    expect(plainText(namedText('(' + card.name + ')', [card]))).toBe('(#7381 Example change 1)');
    const uppercase = { ...card, name: 'c-ABCDEF1234' };
    expect(plainText(namedText('(c-ABCDEF1234)', [uppercase]))).toBe('(#7381 Example change 1)');
    const facts = { ...fullNight(), cards: [], changes: [card], confessions: [{ kind: 'postponed', item: card.name, at: fullNight().started, text: card.name + ': kept for another night.' }] };
    expect(renderMarkdown(facts)).toContain('#7381 Example change 1: kept for another night.');
  });
  it('uses judged and unanswered Sonar counts without inventing a rejection', () => {
    const judged = [1, 2].map((index) => makeCard(index, 'ready', { sonar: { gate: 'OK', newLines: 0, issues: [], url: '' } }));
    const unanswered = makeCard(3, 'not_checked', { sonar: { gate: 'NONE', newLines: null, issues: [], url: '' } });
    const facts = { ...fullNight(), cards: [...judged, unanswered] };
    expect(summarize(facts)).toMatchObject({ sonarJudged: 2, sonarRejected: 0, sonarUnknown: 1 });
    for (const text of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(text).toContain('SonarQube judged 2 rollbacks and rejected none.');
      expect(text).toContain('1 change has no SonarQube result.');
    }
  });
  it('counts attempted abandoned controls but not untouched ones', () => {
    const compared = makeCard(1, 'ready', { control: true, trace: { left: 0, added: [], dropped: [], sameAsGit: true } });
    const gaveUp = makeCard(2, 'gave_up', { control: true, attempts: [{ number: 1, result: 'failed', step: 'trace', why: 'Cannot finish', minutes: 1 }] });
    const untouched = makeCard(3, 'not_checked', { control: true });
    const facts = { ...fullNight(), cards: [compared, gaveUp, untouched] };
    expect(summarize(facts)).toMatchObject({ matches: 1, controls: 2, compared: 1, controlUnknown: 1 });
    expect(renderMarkdown(facts)).toContain('in 1 of 2 cases where Git could do it alone. 1 more had no turn or no finished rollback, so there was nothing to compare.');
    expect(renderHtml(facts)).toContain('<strong>1 of 2</strong>');
  });
  it('limits empty-side claims to the displayed comparison preview', () => {
    const card = makeCard(1, 'ready', { control: true, trace: { left: 0, added: [], dropped: [], sameAsGit: false }, gitDiff: [
      ...Array.from({ length: 20 }, (_, index) => ({ file: 'file.ts', line: index + 1, text: 'git line', side: 'git' as const })),
      { file: 'file.ts', line: 21, text: 'ours hidden', side: 'ours' },
    ] });
    const text = renderCard(card, fullNight());
    expect(text).toContain('This rollback has: nothing in the first 20 lines.');
    expect(text).toContain('More differences are recorded; showing the first 20 lines.');
    expect(text).not.toContain('ours hidden');
  });
  it.each([
    ['rejected', 'rejected our planted bug, as it should'],
    ['not_rejected', 'let our planted bug through: nothing below is called ready'],
    ['unknown', 'never judged our planted bug this night'],
  ] as const)('explains the SonarQube planted bug result: %s', (result, value) => {
    const facts = { ...fullNight(), canary: { result, pull: null, conditions: [] } };
    expect(renderMarkdown(facts)).toContain('| SonarQube test | ' + value + ' |');
    expect(renderHtml(facts)).toContain('<dt>SonarQube test</dt><dd>' + value + '</dd>');
  });
  it('keeps mistake lines unique, puts final failures in their sections and avoids duplicate top warnings', () => {
    const report = renderMarkdown(fullNight());
    const mistakes = report.split('**What we got wrong**')[1]?.split('**What we could not do**')[0] ?? '';
    for (const number of [7381, 7386]) expect(Array.from(mistakes.matchAll(new RegExp('#' + String(number), 'gu')))).toHaveLength(1);
    expect(mistakes).toContain("The inspector's objection was ignored.");
    expect(mistakes).not.toContain('One changed parser line remains.');
    for (const number of [7384, 7385]) expect(mistakes).not.toContain('#' + String(number));
    const warnings = report.split('## Do not pull these')[1]?.split('## No test would notice')[0] ?? '';
    for (const number of [7384, 7385]) expect(Array.from(warnings.matchAll(new RegExp('#' + String(number), 'gu')))).toHaveLength(1);
    const gaveUp = report.split('**What we could not do**')[1]?.split('**What we did not check**')[0] ?? '';
    expect(gaveUp.trim()).toBe('- #7386 Parse quoted cookie values: One cookie-parser line remains after the rewrite budget ran out.');
    const top = report.split('| Fact | Value |')[0] ?? '';
    expect(top).toContain('# 2 tested rollbacks are waiting, 1 of them beyond what Git can undo');
    expect(top).toContain('Nothing was merged.');
    expect(top).not.toContain('Git alone could not do 1 of them.');
    expect(top).toContain('[**Do not undo 1 of these changes: a known flaw would come back. 1 needs another undo first.**](#do-not-pull-these)');
    expect(top.indexOf('Do not undo')).toBeLessThan(top.indexOf("Tirion matched Git's exact undo"));
    expect(top).not.toContain('Keep these on main');
    const lessons = report.split('## What the crew learned')[1]?.split('## The numbers')[0] ?? '';
    expect(lessons.trim()).toBe('#7381 Keep named params on nested routers. Keep the newer prefix. The planner read it before #7382.');
    expect(report).not.toContain('Learned from the first attempt');
    expect(renderHtml(fullNight())).toContain('white-space:nowrap');
    expect(fullNight().shift).toMatch(/^\d{4}-\d{2}-\d{2}-\d{4}$/u);
  });
  it('counts earlier Sonar rejections and unanswered requests separately', () => {
    const repaired = makeCard(1, 'ready', { sonar: { gate: 'OK', newLines: 1, issues: [], url: '' }, attempts: [
      { number: 1, result: 'failed', step: 'sonar', why: 'Gate red', minutes: 1 },
      { number: 2, result: 'passed', step: 'sonar', why: null, minutes: 1 },
    ] });
    const rejected = makeCard(2, 'gave_up', { sonar: { gate: 'ERROR', newLines: 1, issues: [], url: '' } });
    const missing = makeCard(3, 'not_checked', { attempts: [{ number: 1, result: 'stopped', step: 'sonar', why: null, minutes: 1 }] });
    const facts = { ...fullNight(), cards: [repaired, rejected, missing] };
    expect(summarize(facts)).toMatchObject({ sonarRejected: 2, sonarRepaired: 1, sonarUnknown: 1 });
    expect(renderMarkdown(facts)).toContain('SonarQube rejected 2 rollbacks; 1 of them passed on a later attempt.');
    expect(renderMarkdown(facts)).toContain('1 change has no SonarQube result.');
    expect(renderMarkdown(emptyNight())).toContain('No rollback reached SonarQube.');
  });
});
