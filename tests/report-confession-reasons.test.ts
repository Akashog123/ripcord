import { expect, it } from 'vitest';
import { collectedCard } from '../src/report/collect-card.js';
import { confessionDetails } from '../src/report/confessions.js';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../src/report/index.js';
import { plainText } from '../src/report/presentation.js';
import { commitLabel, refusalDescription } from '../src/pipeline/refusals.js';
import { humanReason } from '../src/report/attempt-reason.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

it.each([
  ['damaged', 'broke 1 test of #1234, "later test" and 1 of unknown origin'],
  ['unclear', 'the test file test/unfinished.js did not end as it does today'],
  ['unclear-without-file', 'could not get a clear test result'],
])('explains %s suite evidence without claiming unclear tests broke', (scenario, expected) => {
  const damage = [
    { kind: 'fail', file: 'test/later.js', test: { name: 'later test' }, title: 'Later fix (#1234)' },
    { kind: 'fail', file: 'test/other.js', test: { name: 'another test' } },
    ...(scenario === 'unclear-without-file' ? [] : [{ kind: 'file', file: 'test/unfinished.js', test: { name: 'not a broken test' } }]),
  ];
  const evidence = { witness: { verdict: scenario === 'damaged' ? 'damaged' : 'unclear', damage } };
  expect(refusalDescription('suite', evidence)).toBe(expected);
  const facts = readyFacts(), template = makeCard(1, 'gave_up');
  facts.attempts = [{ number: 1, result: 'failed', step: 'suite', why: 'Witness is unclear', evidence, minutes: 1, rewrite: null, final: null }];
  const card = collectedCard({ key: 'night/change', shift: 'night', name: facts.change.name, title: facts.change.title,
    payload: { base: template.base }, outcome: 'gave_up', reason: 'Given up.', priority: 0, added: facts.change.date, notBefore: null, closed: facts.change.date }, facts);
  expect(card.attempts[0]?.why).toBe(expected);
  for (const output of [renderMarkdown({ ...fullNight(), cards: [card] }), renderHtml({ ...fullNight(), cards: [card] })]) {
    expect(output).not.toContain('Witness is unclear');
  }
  expect(humanReason('Witness is unclear')).toBe('could not get a clear test result');
});

it.each([
  ['#5768 later fix', '#5768'],
  ['Later fix (#5768)', '#5768'],
  ['Merge pull request #5768 from owner/fix', '#5768'],
  ['Later fix mentioning #5768', 'aaaaaaaaaa'],
  ['#5768word is not a pull number', 'aaaaaaaaaa'],
])('labels stored refusal origin %s without losing its identity', (title, expected) => {
  expect(commitLabel('a'.repeat(40), title)).toBe(expected);
});

const why = 'broke 3 tests of #5768, "Ensure that non-existing errors are not in Errors.md documented"';
function groups(cards = fullNight().cards) {
  const facts = { ...fullNight(), cards, confessions: [] };
  return confessionDetails(facts, summarize(facts)).map(group => ({ title: group.title, lines: group.lines.map(value => plainText(value)) }));
}
it.each(['suite', 'trace', 'tests', 'inspect', 'sonar', 'rewrite'])('prefers refusal evidence for %s and falls back only without a description', step => {
  const facts = readyFacts();
  const evidence = {
    witness: { damage: Array.from({ length: 3 }, () => ({ title: '#5768 later fix', test: { name: 'Ensure that non-existing errors are not in Errors.md documented' } })) },
    trace: { left: [{ file: 'src/a.ts', line: 4 }] }, problems: ['test/a.ts:3 later work'],
    inspection: { verdict: 'objection', file: 'src/a.ts', line: 4, failingCase: 'loses later work' },
  };
  facts.attempts = [{ number: 1, result: 'failed', step, why: 'stored reason', evidence, minutes: 1, rewrite: null, final: null }];
  const template = makeCard(1, 'gave_up');
  const item = { key: 'night/change', shift: 'night', name: facts.change.name, title: facts.change.title, payload: { base: template.base }, outcome: 'gave_up', reason: 'Given up.', priority: 0, added: facts.change.date, notBefore: null, closed: facts.change.date };
  const card = collectedCard(item, facts);
  if (step === 'suite') expect(card.attempts[0]?.why).toBe(why);
  else if (step === 'rewrite') expect(card.attempts[0]?.why).toBe('stored reason');
  else expect(card.attempts[0]?.why).not.toBe('stored reason');
});
it('keeps failed final outcomes out of mistakes and copies the final sentence without additions', () => {
  const sentence = `Given up after 2 attempts. Each one ${why}.`;
  const card = makeCard(1, 'gave_up', { sentence, attempts: [1, 2].map(number => ({ number, result: 'failed', step: 'suite', why, minutes: 1 })) });
  const result = groups([card]);
  expect(result.find(group => group.title === 'What we got wrong')?.lines).toEqual([]);
  expect(result.find(group => group.title === 'What we could not do')?.lines).toEqual([`#7381 Example change 1: ${sentence}`]);
});
it('describes each recovered attempt once, excludes valid objections and keeps tangled changes out of confessions', () => {
  const card = makeCard(1, 'ready', { attempts: [
    { number: 1, result: 'failed', step: 'suite', why: `attempt 1 failed. ${why}`, minutes: 1 },
    { number: 2, result: 'passed', step: 'sonar', why: null, minutes: 1 },
  ] });
  const result = groups([card]);
  expect(result[0]?.lines).toEqual([`#7381 Example change 1: the first attempt ${why}. The second one passed.`]);
  const tangled = { ...card, outcome: 'tangled' as const, inspector: { verdict: 'objection' as const, text: 'Valid objection', withdrawn: null, sawWholeDiff: true } };
  expect(groups([tangled]).flatMap(group => group.lines)).toEqual(expect.not.arrayContaining([expect.stringContaining('#7381')]));
  expect(groups([{ ...tangled, outcome: 'gave_up' }])[0]?.lines).toEqual([]);
});
it('keeps withdrawn objections and groups repeated recorded events without repeating their sentence', () => {
  const card = makeCard(1, 'gave_up', { inspector: { verdict: 'withdrawn', text: 'The later guard was kept.', withdrawn: null, sawWholeDiff: true } });
  const facts = { ...fullNight(), cards: [card], confessions: [0, 1].map(index => ({
    kind: 'recorded', item: 'night/' + card.name, at: new Date(Date.parse(fullNight().started) + index * 60_000).toISOString(), text: card.name + ': A recorded mistake.',
  })) };
  const text = confessionDetails(facts, summarize(facts))[0]?.lines.map(value => plainText(value)).join(' ') ?? '';
  expect(text).toContain('The inspector first objected, then took it back: The later guard was kept.');
  expect(text.split('A recorded mistake.')).toHaveLength(2);
  expect(text).toContain('Repeated 2 times');
});
it.each(['Witness is damaged', 'Witness is tangled', 'Witness is unclear', 'Lines of the change remain'])('does not print the old shorthand %s in reports or cards', shorthand => {
  const card = makeCard(1, 'ready', { sentence: shorthand, attempts: [{ number: 1, result: 'failed', step: 'suite', why: shorthand, minutes: 1 }] });
  const facts = { ...fullNight(), cards: [card], confessions: [] };
  for (const output of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) expect(output).not.toContain(shorthand);
});
