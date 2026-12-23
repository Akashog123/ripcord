import { describe, expect, it } from 'vitest';
import { decideOutcome } from '../src/pipeline/outcome.js';
import type { ItemFacts } from '../src/pipeline/tools.js';
import type { Outcome } from '../src/report/types.js';
import { difference } from './fixtures/results.js';
import { exactWitness, readyFacts } from './fixtures/pipeline-data.js';

type Rule = { name: string; outcome: Outcome; set(facts: ItemFacts): void; holds(facts: ItemFacts): boolean };
const silent = (facts: ItemFacts): void => { facts.witness = { ...exactWitness(), verdict: 'silent', noticedCount: 0, noticed: [] }; };
const rules: Rule[] = [
  { name: 'packages', outcome: 'not_checked', set: facts => { facts.change.packages = true; }, holds: facts => facts.change.packages },
  { name: 'unavailable', outcome: 'not_checked', set: facts => { facts.unavailable = 'GitHub is down'; }, holds: facts => facts.unavailable !== null },
  { name: 'poisoned', outcome: 'not_checked', set: facts => { facts.status = 'poisoned'; }, holds: facts => facts.status === 'poisoned' },
  { name: 'gone', outcome: 'not_checked', set: facts => { facts.undo = { state: 'gone', conflicts: { source: [], tests: [], other: [] }, commit: null }; }, holds: facts => facts.undo?.state === 'gone' },
  { name: 'spending limit', outcome: 'not_checked', set: facts => { facts.budgetExceeded = true; }, holds: facts => facts.budgetExceeded },
  { name: 'night ended', outcome: 'not_checked', set: facts => { facts.ended = true; facts.status = 'pending'; }, holds: facts => facts.ended && facts.status === 'pending' },
  { name: 'advisory', outcome: 'brings_back', set: facts => { facts.flaw = 'CVE-2026-1234'; }, holds: facts => facts.flaw !== null },
  { name: 'all checks hold', outcome: 'ready', set: facts => { facts.status = 'verified'; },
    holds: facts => facts.status === 'verified' && facts.witness?.verdict === 'exact' },
  { name: 'silent equal to Git', outcome: 'unwitnessed', set: silent,
    holds: facts => facts.status === 'verified' && facts.witness?.verdict === 'silent' && facts.trace?.sameAsGit === true },
  { name: 'later tests only', outcome: 'tangled', set: facts => {
    facts.status = 'exhausted'; facts.lastStep = 'suite';
    facts.witness = { ...exactWitness(), verdict: 'tangled', damage: [{ ...difference(), age: 'later', commit: 'd'.repeat(40), title: 'Later feature' }] };
  }, holds: facts => facts.witness?.verdict === 'tangled' && facts.lastStep === 'suite' },
  { name: 'SonarQube flaw', outcome: 'brings_back', set: facts => {
    facts.status = 'exhausted';
    if (facts.gate) facts.gate.issues = [{ key: 'bug', rule: 'rule', message: 'Failure', file: 'src/a.mjs', type: 'BUG', severity: 'MAJOR' }];
  }, holds: facts => (facts.gate?.issues.length ?? 0) > 0 },
  { name: 'silent without Git', outcome: 'gave_up', set: facts => {
    silent(facts); if (facts.trace) facts.trace.sameAsGit = null;
  }, holds: facts => facts.witness?.verdict === 'silent' && facts.trace?.sameAsGit === null },
  { name: 'other failure', outcome: 'gave_up', set: facts => { facts.status = 'exhausted'; }, holds: facts => facts.status === 'exhausted' },
];

function firstRule(facts: ItemFacts): Rule {
  const result = rules.find(rule => rule.holds(facts));
  if (!result) throw new Error('Fixture has no matching rule');
  return result;
}

const sentences: Record<string, string> = {
  packages: 'Not checked: this undo changes installed packages.',
  unavailable: 'Not checked: GitHub is down.',
  poisoned: 'Not checked: a step crashed five times.',
  gone: 'Nothing of the change is left on main.',
  'spending limit': 'The money left for this night does not pay for another attempt.',
  'night ended': 'Not checked: the night ended before all checks finished.',
  advisory: 'Do not undo: a known flaw comes back.',
  'all checks hold': 'Tested rollback. 2 tests notice it, the other 2,515 give the same result as today.',
  'silent equal to Git': 'Rollback, but no test shows a difference. It is identical to Git’s undo.',
  'later tests only': 'Undo dddddddddd first: its tests fail without this change.',
  'SonarQube flaw': 'Do not undo: SonarQube reports a bug or vulnerability in the last attempt.',
  'silent without Git': 'No test notices this undo, and Git has no answer to compare it with.',
  'other failure': 'We could not do it. The required checks did not all pass.',
};

function assertDecision(facts: ItemFacts, rule: Rule): void {
  const result = decideOutcome(facts);
  expect(result.outcome).toBe(rule.outcome);
  expect(result.sentence).toBe(sentences[rule.name]);
  expect(result.sentence.length).toBeLessThanOrEqual(200);
  expect(result.sentence).not.toMatch(/[\r\n—]|proven|guaranteed|\bsafe\b/u);
  expect(result.sentence.length).toBeGreaterThan(0);
  if (result.outcome !== 'tangled') expect(result.blockedBy).toEqual([]);
}

describe('Outcome precedence', () => {
  it.each([1, 2, 3, 5])('names up to three of %s blocking changes', count => {
    const facts = readyFacts();
    facts.status = 'exhausted'; facts.lastStep = 'suite';
    const numbers = [7388, 7412, 7413, 7414, 7415].slice(0, count);
    facts.witness = { ...exactWitness(), verdict: 'tangled', damage: numbers.map((pr, index) => ({
      ...difference(), age: 'later', commit: String(index + 1).repeat(40), title: `Related #999 fix (#${String(pr)})`,
    })) };
    const labels: Record<number, string> = { 1: '#7388', 2: '#7388 and #7412' };
    const names = labels[count] ?? '#7388, #7412 and #7413';
    const result = decideOutcome(facts);
    expect(result.sentence).toBe(`Undo ${names}${count > 3 ? ' and 2 more' : ''} first: ${count === 1 ? 'its' : 'their'} tests fail without this change.`);
    expect(result.blockedBy.map(change => change.pr)).toEqual(numbers);
  });
  it.each(rules)('$name', rule => {
    const facts = readyFacts();
    rule.set(facts);
    assertDecision(facts, rule);
  });

  for (const [index, left] of rules.entries()) {
    for (const right of rules.slice(index + 1)) {
      const versions = [[left, right], [right, left]].map(order => {
        const facts = readyFacts();
        for (const rule of order) rule.set(facts);
        return facts;
      });
      const facts = versions.find(value => left.holds(value) && right.holds(value));
      if (facts) it(`${left.name} with ${right.name}`, () => { assertDecision(facts, firstRule(facts)); });
    }
  }

  it.each([
    { disputed: [], sentence: sentences.gone },
    { disputed: ['checks/test.mjs'], sentence: sentences['night ended'] },
  ])('only treats gone as final without disputed files: $disputed', ({ disputed, sentence }) => {
    const facts = readyFacts();
    facts.ended = true;
    facts.status = 'pending';
    facts.undo = { state: 'gone', disputed, conflicts: { source: [], tests: [], other: [] }, commit: null };
    expect(decideOutcome(facts)).toMatchObject({ outcome: 'not_checked', sentence });
  });

  it('states the counts and does not mutate facts', () => {
    const facts = readyFacts();
    const before = structuredClone(facts);
    expect(decideOutcome(facts)).toEqual({ outcome: 'ready', sentence: 'Tested rollback. 2 tests notice it, the other 2,515 give the same result as today.', blockedBy: [] });
    expect(facts).toEqual(before);
  });

  it.each(['not_rejected', 'unknown'] as const)('never marks ready when the canary is %s', canary => {
    expect(decideOutcome({ ...readyFacts(), canary }).outcome).toBe('not_checked');
  });

  it.each(rules)('applies the canary restriction only to ready alongside $name', rule => {
    const facts = readyFacts(); rule.set(facts);
    const original = decideOutcome(facts);
    facts.canary = 'not_rejected';
    const result = decideOutcome(facts);
    if (original.outcome === 'ready') expect(result.outcome).toBe('not_checked');
    else expect(result).toEqual(original);
  });

  it('records a service outage even when no message was kept', () => {
    const facts = readyFacts(); facts.status = 'unavailable';
    expect(decideOutcome(facts)).toMatchObject({ outcome: 'not_checked', sentence: 'Not checked: a service is still unavailable.' });
  });

  it('retains the silent-without-Git explanation', () => {
    const facts = readyFacts(); silent(facts); facts.trace = null;
    expect(decideOutcome(facts).sentence).toBe('No test notices this undo, and Git has no answer to compare it with.');
  });

  it.each(['ERROR', 'WARN', 'NONE'] as const)('does not pass a %s gate', status => {
    const facts = readyFacts();
    if (facts.gate) facts.gate.gate.status = status;
    expect(decideOutcome(facts).outcome).not.toBe('ready');
  });

  const missingChecks: { name: string; remove: (facts: ItemFacts) => void }[] = [
    { name: 'Tirion', remove: facts => { facts.writtenByTirion = false; } },
    { name: 'trace', remove: facts => { facts.trace = null; } },
    { name: 'left lines', remove: facts => { if (facts.trace) facts.trace.left.push({ file: 'src/a.mjs', line: 1, text: 'left' }); } },
    { name: 'untraceable source', remove: facts => { if (facts.trace) facts.trace.untraceable.push('src/a.mjs'); } },
    { name: 'witness', remove: facts => { facts.witness = null; } },
    { name: 'notices', remove: facts => { if (facts.witness) facts.witness.noticedCount = 0; } },
    { name: 'inspector', remove: facts => { facts.inspection = null; } },
    { name: 'objection', remove: facts => { facts.inspection = { verdict: 'objection', sawWholeDiff: true, traceId: 't', file: 'src/a.mjs', line: 1, failingCase: 'lost fix' }; } },
    { name: 'pull request', remove: facts => { facts.pull = null; } },
    { name: 'draft', remove: facts => { if (facts.pull) facts.pull.isDraft = true; } },
    { name: 'published head', remove: facts => { if (facts.pull) facts.pull.headRefOid = 'e'.repeat(40); } },
    { name: 'analysis head', remove: facts => { if (facts.gate) facts.gate.commit = 'e'.repeat(40); } },
    { name: 'gate', remove: facts => { facts.gate = null; } },
    { name: 'final commit', remove: facts => { facts.final = null; } },
  ];
  it.each(missingChecks)('requires $name', ({ remove }) => {
    const facts = readyFacts(); remove(facts);
    expect(decideOutcome(facts).outcome).not.toBe('ready');
  });

  it('treats NONE as unavailable, but not an old analysis of another commit', () => {
    const facts = readyFacts();
    if (!facts.gate) throw new Error('Missing gate fixture');
    facts.gate.gate.status = 'NONE';
    expect(decideOutcome(facts).outcome).toBe('not_checked');
    facts.gate.commit = 'e'.repeat(40);
    expect(decideOutcome(facts).outcome).toBe('gave_up');
  });

  it('uses only the last suite damage and deduplicates named later commits', () => {
    const facts = readyFacts(); rules.find(rule => rule.name === 'later tests only')?.set(facts);
    const damage = facts.witness?.damage[0];
    if (!damage || !facts.witness) throw new Error('Missing damage fixture');
    facts.witness.damage.push({ ...damage });
    expect(decideOutcome(facts).blockedBy).toEqual([{ commit: 'd'.repeat(40), title: 'Later feature', pr: null }]);
    facts.lastStep = 'inspect';
    expect(decideOutcome(facts).outcome).toBe('gave_up');
    facts.lastStep = 'suite'; damage.age = 'older';
    expect(decideOutcome(facts).outcome).toBe('gave_up');
  });

  it('does not turn a completed item into not checked when the night ends', () => {
    expect(decideOutcome({ ...readyFacts(), ended: true }).outcome).toBe('ready');
  });

  it.each(['SECURITY', 'RELIABILITY'])('checks every SonarQube impact for %s', quality => {
    const facts = readyFacts(); facts.status = 'exhausted';
    if (!facts.gate) throw new Error('Missing gate');
    facts.gate.issues = [{ key: 'issue', severity: 'HIGH', rule: 'rule', message: 'flaw', file: 'src/a.mjs', impacts: [
      { softwareQuality: 'MAINTAINABILITY', severity: 'LOW' }, { softwareQuality: quality, severity: 'HIGH' },
    ] }];
    expect(decideOutcome(facts).outcome).toBe('brings_back');
    facts.gate.issues[0]?.impacts?.pop();
    expect(decideOutcome(facts).outcome).toBe('gave_up');
  });

  it('requires the inspector to have seen the whole diff', () => {
    const facts = readyFacts();
    if (facts.inspection) facts.inspection.sawWholeDiff = false;
    expect(decideOutcome(facts).outcome).not.toBe('ready');
  });

  it('bounds a hostile failure and recognizes modern SonarQube issue qualities', () => {
    const facts = readyFacts(); facts.status = 'exhausted';
    facts.attempts.push({ number: 1, result: 'failed', step: 'rewrite', why: '\n' + 'x'.repeat(400), minutes: 1, evidence: null, rewrite: null, final: null });
    expect(decideOutcome(facts).sentence).toHaveLength(200);
    if (facts.gate) facts.gate.issues.push({ key: 's', rule: 's', message: 'flaw', file: 'src/a.mjs', quality: 'SECURITY', severity: 'HIGH' });
    expect(decideOutcome(facts).outcome).toBe('brings_back');
    if (facts.gate) facts.gate.commit = 'e'.repeat(40);
    expect(decideOutcome(facts).outcome).toBe('gave_up');
  });
});
