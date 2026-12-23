import assert from 'node:assert/strict';
import { Unavailable, Verdict } from '../../src/durable/index.js';
import { closeChange, undoChange } from '../../src/pipeline/change.js';
import { closeAtEnd, closingWindow } from '../../src/pipeline/finalize.js';
import { checkCanary } from '../../src/pipeline/canary.js';
import { probeAndRank } from '../../src/pipeline/survey.js';
import { runShift } from '../../src/pipeline/shift.js';
import { payload } from '../../src/pipeline/state.js';
import { baseCommit, readyFacts } from './pipeline-data.js';
import { withRecoveryNight } from './pipeline-recovery.js';

async function readyPull(state: 'open' | 'closed' | 'head' | 'base' | 'merged' | 'away' | 'ended'): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    const change = payload(item).change;
    const context = { tools: world.tools, item, shift: world.durable.ledger.requireShift(item.shift), change };
    const facts = { ...readyFacts(), change };
    assert.ok(facts.pull);
    const pullState = state === 'closed' ? 'CLOSED' : 'OPEN';
    const current: Omit<NonNullable<typeof facts.pull>, 'state'> & { state: 'OPEN' | 'CLOSED' | 'MERGED' } = { ...facts.pull, state: state === 'merged' ? 'MERGED' : pullState,
      headRefOid: state === 'head' ? baseCommit : facts.pull.headRefOid, baseRefName: state === 'base' ? 'other' : 'main' };
    let reopened = 0;
    world.tools.github.pullRequest = () => state === 'away' || state === 'ended' ? Promise.reject(new Error('GitHub away')) : Promise.resolve(current);
    world.tools.github.reopenPullRequest = () => { reopened++; return Promise.resolve({ ...current, state: 'OPEN' }); };
    const decision = { outcome: 'ready' as const, sentence: 'Verified rollback.', blockedBy: [] };
    if (state === 'ended') {
      await closeAtEnd(context, facts, decision, closingWindow(world.tools));
      assert.equal(world.durable.ledger.requireItem(item.key).outcome, 'ready');
      assert.equal(world.durable.ledger.events(0, { kind: 'pull-close-failed' })[0]?.level, 'WARN');
      return;
    }
    const result = await closeChange(context, facts, decision);
    assert.equal(result.status, state === 'away' ? 'postponed' : 'closed');
    const expected = ['head', 'base', 'merged'].includes(state) ? 'not_checked' : 'ready';
    assert.equal(result.decision?.outcome, state === 'away' ? undefined : expected);
    assert.equal(reopened, state === 'closed' ? 1 : 0);
    if (state === 'away') assert.equal(world.durable.ledger.requireItem(item.key).closed, null);
  }, { scenarios: ['ready'] });
}
async function retireVerified(): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    assert.equal((await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' })).status, 'postponed');
    const shift = world.durable.ledger.requireShift(item.shift);
    assert.equal(await checkCanary(world.tools, shift, shift.baseCommit), 'rejected');
    world.advance(3_600_001);
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, resumeShiftId: shift.id });
    assert.equal(result.items[0]?.outcome, 'ready');
    assert.equal(world.durable.ledger.database.prepare('SELECT COUNT(*) AS n FROM shift').get()?.n, 1);
  }, { scenarios: ['ready'] });
}
async function expiresDuringCleanup(): Promise<void> {
  await withRecoveryNight(async world => {
    await world.addItem();
    world.tools.workspace.sweep = () => { world.advance(3_600_001); return Promise.resolve([]); };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, resumeShiftId: 'night' });
    assert.equal(result.shift.id, 'night');
    assert.notEqual(result.shift.ended, null);
    assert.equal(world.durable.ledger.database.prepare('SELECT COUNT(*) AS n FROM shift').get()?.n, 1);
  }, { scenarios: ['ready'] });
}
async function attemptedProbeFailure(): Promise<void> {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' });
    const prepare = world.tools.workspace.prepare.bind(world.tools.workspace);
    let calls = 0;
    world.tools.workspace.prepare = (...args) => ++calls === 1 ? Promise.reject(new Error('EPERM folder')) : prepare(...args);
    await probeAndRank(world.tools, world.durable.ledger.requireShift(item.shift), 'survey', world.steps);
    assert.equal(world.durable.ledger.requireItem(item.key).closed, null);
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    assert.equal(result.decision?.outcome, 'ready');
  }, { scenarios: ['ready'] });
}
async function poisonedPoll(): Promise<void> {
  await withRecoveryNight(async world => {
    let head = baseCommit;
    const newer = 'd'.repeat(40);
    const git = world.tools.hub.git.run.bind(world.tools.hub.git);
    world.tools.hub.git.run = (args, ...rest) => args.includes('rev-parse') ? Promise.resolve(head) : git(args, ...rest);
    const list = world.tools.changes.listChanges;
    world.tools.changes.listChanges = async (...args) => { const result = await list(...args); return { ...result, changes: head === baseCommit ? result.changes.slice(0, 1) : result.changes }; };
    const baseline = world.tools.suite.measureBaseline;
    let failures = 0;
    world.tools.suite.measureBaseline = input => head === newer && failures++ === 0 ? Promise.reject(new Verdict('Baseline changed')) : baseline(input);
    const prove = world.steps.proveSteps;
    world.steps.proveSteps = (...args) => prove(...args).map(step => step.id !== 'sonar' ? step : { ...step, run: (prior, signal) => { head = newer; return step.run(prior, signal); } });
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.ok(result.items.length === 2 && result.items.every(item => item.outcome === 'ready'));
    assert.ok(world.durable.ledger.items('night').some(item => item.name === `survey-${newer.slice(0, 10)}-retry-1`));
  }, { scenarios: ['ready', 'ready'] });
}
async function acquisitionFailure(): Promise<void> {
  await withRecoveryNight(async world => {
    const reserve = world.durable.ledger.reserve.bind(world.durable.ledger);
    let failed = false;
    world.durable.ledger.reserve = input => {
      if (!failed && input.id.includes('/attempt-0/')) { failed = true; throw new Unavailable('Disk busy', 1000); }
      reserve(input);
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.ok(failed);
    assert.ok(result.items.every(item => item.outcome === 'ready'));
  }, { scenarios: ['ready', 'ready'] });
}
export const lifecycleCases: [string, () => Promise<void>][] = [
  ...(['open', 'closed', 'head', 'base', 'merged', 'away', 'ended'] as const).map(state => [`reconciles a ready pull that is ${state}`, () => readyPull(state)] as [string, () => Promise<void>]),
  ['keeps verified work and its stored canary when retiring', retireVerified],
  ['does not create a second pinned shift after cleanup passes its end', expiresDuringCleanup],
  ['keeps attempted work open after a probe file error', attemptedProbeFailure],
  ['retries a poisoned new-head survey in a fresh epoch', poisonedPoll],
  ['releases the worker after acquiring a reservation fails', acquisitionFailure],
];
