import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Unavailable, Verdict } from '../../src/durable/index.js';
import { undoChange, finishPull } from '../../src/pipeline/change.js';
import { runShift } from '../../src/pipeline/shift.js';
import { report, safeHeartbeat, type Night } from '../../src/pipeline/shift-state.js';
import { evidenceName, factsFor, json, payload } from '../../src/pipeline/state.js';
import { branchName, keptName } from '../../src/pipeline/names.js';
import { crewReservation, meteredTools } from '../../src/pipeline/meter.js';
import { suiteFailure } from '../../src/pipeline/step-text.js';
import { decideOutcome } from '../../src/pipeline/outcome.js';
import { probeAndRank, survey } from '../../src/pipeline/survey.js';
import { baseCommit, exactWitness, finalCommit, readyFacts } from './pipeline-data.js';
import { withRecoveryNight } from './pipeline-recovery.js';

async function ledgerOutage(): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    const append = world.durable.ledger.appendEvent.bind(world.durable.ledger);
    const baseline = world.tools.suite.measureBaseline;
    let until = 0;
    let failures = 0;
    world.tools.suite.measureBaseline = input => {
      if (!until) { until = world.clock.now().getTime() + 120_000; return Promise.reject(new Error('ENOSPC baseline')); }
      return baseline(input);
    };
    world.durable.ledger.appendEvent = input => {
      if (world.clock.now().getTime() < until) { failures++; throw new Error('ENOSPC append'); }
      return append(input);
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.ok(failures > 0);
    assert.ok(result.items.some(item => item.outcome === 'ready'));
    assert.ok((await readFile(join(root, 'shift.log'), 'utf8')).includes('The night continues after an error:'));
  });
}
async function heartbeatFailure(): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    await world.addItem();
    const shift = world.durable.ledger.requireShift('night');
    const night: Night = { tools: world.tools, options: { ...world.tools, tools: world.tools, onProgress: () => { throw new Error('Report unavailable'); } },
      shift, signal: new AbortController().signal, base: baseCommit, canary: 'unknown', idleMs: 0, stopped: 'time', durationsMs: [], surveyed: true,
      failures: { message: '', count: 0 }, active: new Map(), lastProgress: 0, lastIdle: 0, progress: Promise.resolve() };
    world.durable.ledger.appendEvent = () => { throw new Error('ENOSPC ledger'); };
    safeHeartbeat(night);
    await report(night);
    const text = await readFile(join(root, 'shift.log'), 'utf8');
    assert.ok(text.includes('Heartbeat could not be recorded: ENOSPC ledger'));
    assert.ok(text.includes('Progress report could not be written: Report unavailable'));
  });
}
async function verifiedAtBudget(): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    const first = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' });
    assert.equal(first.status, 'postponed');
    const budget = world.tools.config.maxUsdBudget * 1_000_000;
    world.durable.ledger.reserve({ id: 'spent-at-end', item: item.key, source: 'omega', capMicros: budget, budgetMicros: budget });
    world.durable.ledger.settle('spent-at-end', budget);
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.equal(result.stopped, 'budget'); assert.equal(result.canary, 'rejected');
    assert.equal(world.durable.ledger.requireItem(item.key).outcome, 'ready');
  }, { scenarios: ['ready'] });
}
async function pullOwnership(): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem(); const change = payload(item).change;
    const context = { tools: world.tools, item, shift: world.durable.ledger.requireShift('night'), change };
    const decision = { outcome: 'not_checked' as const, sentence: 'Stopped', blockedBy: [] };
    const create = (head: string) => world.tools.github.ensurePullRequest({ branch: branchName(change.commit), head, base: 'main', title: 'Rollback', body: '', draft: false });
    await finishPull(context, decision);
    assert.equal(world.durable.ledger.events(0, { kind: 'pull-untouched' }).length, 0);
    const pull = await create(finalCommit);
    world.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'started', level: 'INFO', message: 'publish started', data: { step: 'publish' } });
    await finishPull(context, decision);
    assert.ok((await world.tools.github.openPullRequests()).some(row => row.number === pull.number));
    await world.tools.hub.keep(keptName(item.shift, change.commit, 'final', 1), 'd'.repeat(40));
    await finishPull(context, decision);
    assert.ok((await world.tools.github.openPullRequests()).some(row => row.number === pull.number));
    await world.tools.hub.keep(keptName(item.shift, change.commit, 'final', 2), finalCommit);
    await finishPull(context, decision);
    assert.equal((await world.tools.github.openPullRequests()).length, 0);
  }, { scenarios: ['ready'] });
}
async function probePreservesDelay(): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    world.durable.ledger.postpone(item.key, new Date(world.clock.now().getTime() + 120_000), 'Model overloaded');
    const before = world.durable.ledger.requireItem(item.key);
    await undoChange({ item: before, tools: world.tools, steps: world.steps, probeOnly: true });
    const after = world.durable.ledger.requireItem(item.key);
    assert.equal(after.notBefore, before.notBefore); assert.equal(after.reason, before.reason);
  });
}
function failedChecks(): Promise<void> {
  const witness = { ...exactWitness(), verdict: 'damaged', checks: [{ name: 'lint', base: 'passed', candidate: 'failed' }], noticed: [], noticedCount: 0 };
  const sentence = suiteFailure({ witness }, 1);
  assert.ok(sentence); assert.ok(sentence.includes('Failed checks: lint')); assert.ok(!sentence.includes('0 other tests'));
  const facts = readyFacts(); facts.status = 'exhausted'; facts.lastStep = 'suite';
  facts.attempts = [{ number: 1, result: 'failed', step: 'suite', why: 'Witness is damaged', evidence: json({ witness }), minutes: 0, rewrite: null, final: finalCommit }];
  assert.ok(decideOutcome(facts).sentence.includes('Failed checks: lint'));
  assert.equal(suiteFailure({ witness: { ...witness, verdict: 'unclear', reason: 'Could not read test output' } }, 1), undefined);
  return Promise.resolve();
}
async function releaseUnknown(): Promise<void> {
  await withRecoveryNight(async world => {
    await world.addItem();
    world.tools.target = { ...world.tools.target, releasesFrom: 'fixture-release-origin' };
    world.tools.hub.fetchTags = () => Promise.reject(new Unavailable('Tags offline'));
    const result = await survey(world.tools, world.durable.ledger.requireShift('night'));
    assert.ok(result.changes.every(change => change.releasedIn === 'unknown'));
    let ranked = false;
    world.tools.crew.rankChanges = inputs => {
      ranked = true;
      assert.ok(inputs.length > 0);
      assert.ok(inputs.every(input => input.released === null));
      return Promise.resolve({ order: inputs.map(input => ({ name: input.name, why: 'script' })), source: 'crew', repaired: [] });
    };
    await probeAndRank(world.tools, world.durable.ledger.requireShift('night'), 'survey', world.steps);
    assert.equal(ranked, true);
    const rows = await world.durable.journal.list({ taskId: 'night/survey' });
    assert.equal((rows.find(row => row.stepId === 'fetch')?.result as { tagsKnown: boolean }).tagsKnown, false);
    assert.equal(payload(world.durable.ledger.requireItem(`night/${result.changes[1]?.name ?? ''}`)).change.releasedIn, 'unknown');
  });
}
async function fullCrewCost(): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    let spent = 0;
    const cap = crewReservation(world.tools);
    world.tools.crew.spent = () => ({ microDollars: spent, unknownCalls: 0 });
    world.tools.crew.spentMicros = () => spent;
    world.tools.crew.rankChanges = () => { spent += cap * 2 + 17; return Promise.resolve({ order: [], source: 'crew', repaired: [] }); };
    await meteredTools(world.tools, item.key).crew.rankChanges([]);
    assert.equal(world.durable.ledger.spentMicros('night'), cap * 2 + 17);
  });
}
async function finalWitness(): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem(); const change = payload(item).change;
    const context = { tools: world.tools, item, shift: world.durable.ledger.requireShift('night'), change };
    const run = world.durable.runSteps;
    await run({ item: item.key, epoch: 'write-1', steps: [{ id: 'tests', run: () => ({ commit: finalCommit }) }] });
    await run({ item: item.key, epoch: 'prove-1', steps: [{ id: 'suite', run: () => json(exactWitness()) }] });
    const next = 'd'.repeat(40);
    await world.tools.hub.keep(keptName(item.shift, change.commit, 'final', 2), next);
    await run({ item: item.key, epoch: 'write-2', steps: [{ id: 'tests', run: () => ({ commit: next }) }] });
    await run({ item: item.key, epoch: 'prove-2', steps: [{ id: 'trace', run: () => { throw new Verdict({ reason: 'Stopped before suite' }); } }] });
    const facts = await factsFor(context, 'rejected');
    assert.equal(facts.final, next); assert.equal(facts.witness, null);
    const path = evidenceName(item.shift, item.name, 'facts');
    await world.tools.evidence.write(path, { final: facts.final, witness: facts.witness });
    assert.deepEqual(await world.tools.evidence.read(path), { final: next, witness: null });
  });
}
export const recoveryDetailCases: [string, () => Promise<void>][] = [
  ['survives a failed ledger append in the night error handler', ledgerOutage],
  ['logs heartbeat and report failures when the ledger cannot append', heartbeatFailure],
  ['keeps verified work ready when the canary arrives after budget exhaustion', verifiedAtBudget],
  ['closes only a pull whose head is a final kept by this shift', pullOwnership],
  ['preserves postponement reason and waiting time when probing', probePreservesDelay],
  ['names failed checks without inventing test damage', failedChecks],
  ['persists unknown releases after a failed tag fetch', releaseUnknown],
  ['settles all known crew cost even above a calls reservation', fullCrewCost],
  ['clears the prior attempts witness when a newer final has no suite result', finalWitness],
];
