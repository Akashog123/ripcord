import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { GitHub } from '../../src/github/github.js';
import { createRedactor } from '../../src/redact.js';
import { BudgetExceeded, Unavailable, Verdict } from '../../src/durable/index.js';
import { runShift } from '../../src/pipeline/shift.js';
import { undoChange } from '../../src/pipeline/change.js';
import { meteredTools, reserveTirion } from '../../src/pipeline/meter.js';
import { stopTaking, type Night } from '../../src/pipeline/shift-state.js';
import { probe } from '../../src/pipeline/probe.js';
import { snapshot } from '../../src/pipeline/step-support.js';
import { gitUndo } from '../../src/rehearse/revert.js';
import type { PipelineContext } from '../../src/pipeline/tools.js';
import { branchName } from '../../src/pipeline/names.js';
import { nightWorld, type WorldOptions } from './night-world.js';
import { withFolder, withRepo, writeUpdates } from './repo.js';

type World = Awaited<ReturnType<typeof nightWorld>>;
async function directory(action: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'ripcord-fault-'));
  try { await action(root); }
  finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }
}
async function withNight(options: WorldOptions, action: (world: World, root: string) => Promise<void>): Promise<void> {
  await directory(async root => {
    const world = await nightWorld(root, options);
    try { await action(world, root); }
    finally { await world.close(); }
  });
}
function run(world: World) { return runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' }); }
function noErrors(world: World): void {
  assert.deepEqual(world.durable.ledger.events().filter(event => ['shift-error', 'item-error', 'poisoned'].includes(event.kind)), []);
}
async function surveyOutage(resumed: boolean): Promise<void> {
  await withNight({ durationHours: 2, scenarios: ['ready', 'ready'] }, async world => {
    if (resumed) await world.addItem();
    const started = world.clock.now().getTime();
    const list = world.tools.changes.listChanges;
    world.tools.changes.listChanges = options => {
      if (world.clock.now().getTime() - started < 1_200_000) throw new Unavailable('Network is away');
      return list(options);
    };
    const pauses: number[] = [];
    const sleep = world.tools.clock.sleep;
    world.tools.clock = { ...world.tools.clock, sleep: (ms, signal) => { pauses.push(ms); return sleep(ms, signal); } };
    const result = await run(world);
    assert.deepEqual(pauses.slice(0, 7), [30_000, 60_000, 120_000, 300_000, 300_000, 300_000, 300_000]);
    assert.ok(result.items.every(item => item.outcome === 'ready'));
    assert.equal(result.stopped, 'time');
    assert.equal(world.clock.now().toISOString(), result.shift.plannedEnd);
    noErrors(world);
  });
}
async function delayedWitness(): Promise<void> {
  const calls: string[] = [];
  let ranked = false;
  await withNight({ scenarios: ['ready', 'ready', 'ready'], onStep: (name, step) => {
    calls.push(`${name}/${step}`);
    if (step === 'witness') assert.ok(ranked);
  } }, async world => {
    const rank = world.tools.crew.rankChanges.bind(world.tools.crew);
    world.tools.crew.rankChanges = (inputs, options) => {
      assert.equal(calls.filter(call => call.endsWith('/revert')).length, 3);
      assert.equal(calls.filter(call => call.endsWith('/witness')).length, 0);
      assert.ok(inputs.every(input => input.witness === null));
      ranked = true;
      return rank(inputs, options);
    };
    const result = await run(world);
    assert.ok(result.items.every(item => item.outcome === 'ready'));
    for (const change of world.changes) {
      assert.equal(calls.filter(call => call === `${change.name}/revert`).length, 1);
      assert.equal(calls.filter(call => call === `${change.name}/witness`).length, 1);
      assert.equal(world.durable.ledger.startsOf(`night/${change.name}`, 'probe', 'revert'), 1);
      assert.equal(world.durable.ledger.startsOf(`night/${change.name}`, 'probe', 'witness'), 1);
    }
  });
}
async function medianCutoff(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const shift = world.durable.ledger.requireShift('night');
    const night: Night = { tools: world.tools, options: { ...world.tools, tools: world.tools }, shift,
      signal: new AbortController().signal, base: shift.baseCommit, canary: 'rejected', idleMs: 0, stopped: 'time',
      durationsMs: [120_000, 180_000, 2_400_000], surveyed: true, failures: { message: '', count: 0 },
      active: new Map([[item.key, { item, since: world.clock.now().getTime() }]]), lastProgress: 0, lastIdle: 0, progress: Promise.resolve() };
    world.advance(45 * 60_000);
    assert.equal(stopTaking(night), false);
    night.durationsMs = [2_400_000];
    assert.equal(stopTaking(night), true);
    night.shift = { ...shift, plannedEnd: new Date(world.clock.now().getTime() + 21 * 60_000).toISOString() };
    assert.equal(stopTaking(night), false);
  });
}
async function idleUntilEnd(): Promise<void> {
  await withNight({ scenarios: [], durationHours: 1 }, async world => {
    let polls = 0;
    world.tools.hub.fetch = () => { polls++; return Promise.resolve(); };
    const result = await run(world);
    assert.equal(result.stopped, 'time');
    assert.equal(result.idleMs, 3_600_000);
    assert.equal(world.clock.now().toISOString(), result.shift.plannedEnd);
    assert.ok(polls > 10);
    assert.equal(world.durable.ledger.events().filter(event => event.kind === 'idle').length, 4);
  });
}
async function closeUnsafePull(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const prove = world.steps.proveSteps;
    world.steps.proveSteps = (...args) => prove(...args).map(step => step.id !== 'sonar' ? step : {
      ...step, run: () => { throw new Verdict({ reason: 'No gate approval' }); },
    });
    const close = world.tools.github.closePullRequest;
    const comments: string[] = [];
    world.tools.github.closePullRequest = async (number, comment) => {
      comments.push(comment ?? '');
      await close(number, comment);
      throw new Error('Interrupted after closing the pull request');
    };
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    assert.equal(result.decision?.outcome, 'gave_up');
    assert.deepEqual(comments, [`Ripcord closed this: ${result.decision.sentence}`]);
    assert.deepEqual(await world.tools.github.openPullRequests(), []);
    const records = await world.durable.journal.list({ taskId: item.key, epochId: 'close-gave_up' });
    assert.ok(records.some(record => record.stepId === 'pull' && record.status === 'succeeded'));
    assert.equal(world.durable.ledger.requireItem(item.key).outcome, 'gave_up');
  });
}
async function retainDrafts(): Promise<void> {
  await withNight({ scenarios: ['ready', 'unwitnessed', 'brings_back'] }, async world => {
    const result = await run(world);
    const pulls = await world.tools.github.openPullRequests();
    for (const item of result.items) {
      const pull = pulls.find(pull => pull.headRefName === branchName(item.name.slice(2).padEnd(40, '0')));
      assert.ok(pull);
      assert.equal(pull.isDraft, item.outcome !== 'ready');
    }
  });
}
async function readableVerdict(): Promise<void> {
  await withNight({ scenarios: ['gave_up'] }, async world => {
    await run(world);
    const lines = world.durable.ledger.events().filter(event => event.kind === 'step-result' && event.message.includes('line of the change was still there'));
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.ok(line.message.includes('1 line of the change was still there, first src/a.mjs:7.'));
      assert.ok(!line.message.includes('{'));
    }
  });
}
async function fallbackReason(thrown: boolean): Promise<void> {
  await withNight({}, async world => {
    world.tools.crew.rankChanges = () => thrown ? Promise.reject(new Error('Malformed ranking'))
      : Promise.resolve({ order: [], source: 'newest first', repaired: [], reason: 'Model unavailable' });
    const result = await run(world);
    assert.equal(result.items[0]?.outcome, 'ready');
    const rankings = world.durable.ledger.events().filter(event => event.kind === 'ranking');
    assert.deepEqual(rankings.map(event => event.message), ['The crew could not rank the changes. They are taken newest first.']);
    const reason = thrown ? 'Malformed ranking' : 'Model unavailable';
    assert.equal(world.durable.ledger.events().filter(event => event.kind === 'survey-warning' && event.message.includes(reason)).length, 1);
    noErrors(world);
  });
}
async function rankingOutage(): Promise<void> {
  await withNight({}, async world => {
    world.tools.crew.rankChanges = () => Promise.reject(new Unavailable('Ranking is offline'));
    let ranked = false;
    let observed = false;
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night', onProgress: async () => {
      const records = await world.durable.journal.list({ taskId: 'night/rank-survey', epochId: 'rank' });
      observed ||= records.length > 0;
      ranked ||= records.some(record => record.status === 'succeeded');
    } });
    assert.equal(result.items[0]?.outcome, 'ready');
    assert.ok(observed);
    assert.equal(ranked, true);
    const warnings = world.durable.ledger.events().filter(event => event.kind === 'survey-warning');
    assert.ok(warnings.some(event => event.message.includes('Ranking is offline')));
    assert.ok(warnings.some(event => event.message.includes('newest first')));
    noErrors(world);
  });
}
async function closeAdapter(): Promise<void> {
  for (const mode of ['existing', 'close-lost']) await directory(async root => {
    const state = join(root, 'github');
    const github = new GitHub({ fork: 'example/fork', redact: createRedactor(['fixture-secret']), command: process.execPath,
      commandArgs: [resolve('tests/fixtures/tools-gh.mjs'), mode, state], sleep: () => Promise.resolve() });
    await github.closePullRequest(7, 'Ripcord closed this: fixture-secret');
    await github.closePullRequest(7, 'Ripcord closed this: fixture-secret');
    const log = await readFile(`${state}.log`, 'utf8');
    assert.equal(log.split('\n').filter(line => line.includes('"close"')).length, 1);
    assert.ok(log.includes('"--comment","Ripcord closed this: [redacted]"'));
    assert.ok(!log.includes('fixture-secret'));
  });
}
async function headlineFallback(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    world.tools.crew.writeHeadline = () => Promise.resolve({ headline: 'Night', sentence: 'Checks finished.', source: 'template', reason: 'The scribe invented a number' });
    const tools = meteredTools(world.tools, item.key);
    const input = { counts: {}, names: [], hours: 1, restarts: 0 };
    await tools.crew.writeHeadline(input);
    await tools.crew.writeHeadline(input);
    assert.deepEqual(world.durable.ledger.events().filter(event => event.kind === 'headline-fallback').map(event => event.message), ['The scribe invented a number']);
  });
}
async function resumeMoney(): Promise<void> {
  await withNight({}, async (world, root) => {
    const item = await world.addItem();
    const ledger = world.durable.ledger;
    ledger.reserve({ id: 'abandoned', item: item.key, source: 'tirion', capMicros: 73, budgetMicros: 15_000_000 });
    ledger.reserve({ id: 'settled', item: item.key, source: 'omega', capMicros: 51, budgetMicros: 15_000_000 });
    ledger.settle('settled', 7);
    let calls = 0;
    const settle = ledger.settleOpen.bind(ledger);
    ledger.settleOpen = shift => { calls++; return settle(shift); };
    const prepare = world.tools.workspace.prepare;
    world.tools.workspace.prepare = base => {
      assert.equal(ledger.reservations(item.key, 'abandoned')[0]?.settled, 73);
      return prepare(base);
    };
    await run(world);
    assert.equal(calls, 1);
    assert.equal(ledger.reservations(item.key, 'settled')[0]?.settled, 7);
    assert.ok((await readFile(join(root, 'shift.log'), 'utf8')).includes('settled 1 interrupted reservations'));
  });
}
async function expiredShift(): Promise<void> {
  await withNight({}, async (world, root) => {
    const item = await world.addItem('old-night');
    world.advance(3_600_001);
    const reports: string[] = [];
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'new-night',
      onProgress: state => { reports.push(state.shift.id); } });
    assert.equal(result.shift.id, 'new-night');
    assert.equal(result.items[0]?.outcome, 'ready');
    assert.notEqual(world.durable.ledger.requireShift('old-night').ended, null);
    assert.equal(world.durable.ledger.requireItem(item.key).reason, 'the night ended while Ripcord was not running');
    assert.ok(reports.includes('old-night'));
    assert.ok(reports.includes('new-night'));
    const log = await readFile(join(root, 'shift.log'), 'utf8');
    assert.ok(log.includes('Closing expired shift old-night'));
    assert.ok(log.includes('START    Shift new-night on '));
  });
}
async function tirionContention(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const ledger = world.durable.ledger;
    const budget = world.tools.config.maxUsdBudget * 1_000_000;
    const other = ledger.addItem({ shift: item.shift, name: 'other', title: 'Other work', payload: null });
    ledger.reserve({ id: 'other', item: other.key, source: 'omega', capMicros: budget, budgetMicros: budget });
    assert.throws(() => reserveTirion(world.tools, item.key, 'blocked'), Unavailable);
    ledger.settle('other', budget - 17);
    assert.equal(reserveTirion(world.tools, item.key, 'last'), 17);
    ledger.settle('last', 17);
    assert.throws(() => reserveTirion(world.tools, item.key, 'exhausted'), BudgetExceeded);
  });
}
async function interruptAndResume(signal: 'SIGINT' | 'SIGTERM'): Promise<void> {
  await directory(async root => {
    const first = await nightWorld(root, { onStep: (_name, step) => { if (step === 'rewrite') process.emit(signal); } });
    let shiftId: string;
    try {
      const result = await run(first);
      shiftId = result.shift.id;
      assert.equal(result.stopped, 'interrupted');
      assert.equal(result.shift.ended, null);
      assert.ok(result.items.every(item => item.closed === null));
      const log = await readFile(join(root, 'shift.log'), 'utf8');
      assert.ok(log.endsWith('Stopped by hand. The same command goes on with this shift.\n'));
    } finally { await first.close(); }
    const resumed = await nightWorld(root);
    try {
      const result = await run(resumed);
      assert.equal(result.shift.id, shiftId);
      assert.equal(result.shift.resumes, 1);
      assert.equal(result.items[0]?.outcome, 'ready', result.items[0]?.reason ?? 'Missing outcome');
      assert.equal(resumed.durable.ledger.startsOf(result.items[0].key, 'probe', 'witness'), 1);
    } finally { await resumed.close(); }
  });
}
async function ignoredFolder(): Promise<void> {
  await withRepo(async repo => {
    await repo.commit('Tracked build output', { 'dist/index.js': 'export const built = true;\n' });
    await repo.commit('Ignore build output', { '.gitignore': 'dist/\n' });
    const removed = await repo.commit('Remove tracked output', { 'dist/index.js': null });
    const change = { ...await repo.change(removed), files: { source: ['dist/index.js'], tests: [], other: [] } };
    await withNight({}, async world => {
      world.tools.target = { ...world.tools.target, source: [...world.tools.target.source, 'dist/**'] };
      const item = await world.addItem();
      world.tools.hub = repo.hub;
      world.tools.gitUndo = gitUndo;
      const context: PipelineContext = { item, shift: world.durable.ledger.requireShift(item.shift), change,
        tools: world.tools, base: removed, baseline: { files: [], checks: [], redChecks: [], knownRed: [], unstable: [], excluded: [] },
        prepared: { hash: 'test', root: join(repo.root, 'folders'), nodeModules: join(repo.root, 'deps') } };
      const revert = probe(context).find(step => step.id === 'revert');
      assert.ok(revert);
      await assert.rejects(async () => revert.run({}), error => {
        assert.ok(error instanceof Verdict);
        assert.ok(error.evidence !== null && typeof error.evidence === 'object' && !Array.isArray(error.evidence));
        assert.equal(error.evidence.reason, 'Files of the change were ignored by Git');
        assert.deepEqual(error.evidence.facts, { files: ['dist/index.js'] });
        return true;
      });
      await withFolder(repo, removed, async folder => {
        await writeUpdates(folder.path, { 'dist/unrelated.js': 'not part of this change\n' });
        const saved = await snapshot(context, folder, removed, 'revert');
        assert.deepEqual(saved.ignored, ['dist/']);
        assert.deepEqual(saved.changed, []);
      });
    });
  });
}
export const nightFaultCases: readonly (readonly [string, () => Promise<void>])[] = [
  ['waits out a twenty-minute survey outage at startup', () => surveyOutage(false)],
  ['waits out a twenty-minute survey outage on resume', () => surveyOutage(true)],
  ['ranks with only reverts, then resumes the probe epoch for its witness', delayedWitness],
  ['uses a capped median even while another worker is active', medianCutoff],
  ['polls and sends heartbeats until the planned end of an empty night', idleUntilEnd],
  ['leaves SIGINT work open and resumes the same shift', () => interruptAndResume('SIGINT')],
  ['leaves SIGTERM work open and resumes the same shift', () => interruptAndResume('SIGTERM')],
  ['durably closes unsafe pull requests and repeats safely after a lost response', closeUnsafePull],
  ['keeps only ready requests non-draft and preserves unwitnessed and brings-back drafts', retainDrafts],
  ['logs the reason of verdicts instead of JSON', readableVerdict],
  ['logs a ranking fallback reason once', () => fallbackReason(false)],
  ['falls back with a reason when ranking throws a non-outage error', () => fallbackReason(true)],
  ['preserves a ranking outage instead of hiding it behind a fallback', rankingOutage],
  ['closes through GitHub once with a redacted reason even after a lost response', closeAdapter],
  ['logs a headline fallback reason once', headlineFallback],
  ['settles interrupted reservations once before new work', resumeMoney],
  ['reports an expired shift and starts a new one in the same run', expiredShift],
  ['distinguishes Tirion contention from settled exhaustion in one reservation helper', tirionContention],
  ['refuses restored files hidden by an ignored folder, but not absent files', ignoredFolder],
];
