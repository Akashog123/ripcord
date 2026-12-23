import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { OmegaSpendBudgetExceededError } from '@future-agi/omega-core';
import { Unavailable, Verdict } from '../../src/durable/index.js';
import { endProcessesUnder } from '../../src/process/leftovers.js';
import { runShift } from '../../src/pipeline/shift.js';
import { checkCanary, canaryBranch } from '../../src/pipeline/canary.js';
import { closeChange, finishPull } from '../../src/pipeline/change.js';
import { applyAttemptStatus, factsFor, value } from '../../src/pipeline/state.js';
import { crewReservation, meteredTools } from '../../src/pipeline/meter.js';
import { branchName, keptName } from '../../src/pipeline/names.js';
import { heartbeatLine, outcomeLine, stepLine } from '../../src/pipeline/texts.js';
import { stepResultText, suiteFailure } from '../../src/pipeline/step-text.js';
import { readyFacts } from './pipeline-data.js';
import { write as writeSteps } from '../../src/pipeline/write.js';
import { gitUndo } from '../../src/rehearse/revert.js';
import { traceOf } from '../../src/rehearse/trace.js';
import { source, withRepo } from './repo.js';
import { nightWorld, type WorldOptions } from './night-world.js';

type World = Awaited<ReturnType<typeof nightWorld>>;
async function withNight(options: WorldOptions, action: (world: World, root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'ripcord-review-'));
  const world = await nightWorld(root, options);
  try { await action(world, root); }
  finally { await world.close(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }
}
function run(world: World, id = 'night', onProgress?: () => void) {
  return runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: id, ...(onProgress ? { onProgress } : {}) });
}
async function closingFailure(stage: string, all: boolean): Promise<void> {
  await withNight({ scenarios: ['ready', 'ready', 'ready'] }, async world => {
    const original = world.tools.github.closePullRequest;
    let failures = 0;
    world.tools.github.closePullRequest = async number => {
      const pull = (await world.tools.github.openPullRequests()).find(pull => pull.number === number);
      if (all || pull?.headRefName === branchName(world.changes[0]?.commit ?? '')) { failures++; throw new Error('gh HTTP 401'); }
      return original(number);
    };
    if (stage === 'middle') {
      const prove = world.steps.proveSteps;
      world.steps.proveSteps = (...args) => prove(...args).map(step => step.id !== 'sonar' ? step : {
        ...step, run: () => { throw new Verdict({ reason: 'No gate approval' }); },
      });
    } else {
      for (let index = 0; index < world.changes.length; index++) {
        const item = await world.addItem('night', index);
        world.durable.ledger.appendEvent({ shift: 'night', item: item.key, kind: 'started', level: 'INFO', message: 'Publish started', data: { step: 'publish' } });
        const change = world.changes[index]; assert.ok(change);
        await world.tools.hub.keep(keptName('night', change.commit, 'final', 1), 'a'.repeat(40));
        await world.tools.github.ensurePullRequest({ branch: branchName(change.commit), base: 'main', head: 'a'.repeat(40), title: 'Old request', body: 'Evidence', draft: true });
      }
      if (stage === 'retire') world.advance(3_600_001);
      else {
        const write = world.steps.writeSteps;
        world.steps.writeSteps = (...args) => write(...args).map(step => step.id !== 'plan' ? step : {
          ...step, run: () => { throw new Unavailable('Model offline'); },
        });
      }
    }
    let reports = 0;
    const result = await run(world, stage === 'retire' ? 'next-night' : 'night', () => { reports++; });
    assert.equal(result.stopped, 'time');
    assert.equal(world.clock.now().toISOString(), result.shift.plannedEnd);
    assert.ok(world.durable.ledger.items('night').filter(item => item.name.startsWith('c-')).every(item => item.closed !== null));
    assert.ok(world.durable.ledger.requireShift('night').ended);
    assert.ok(failures > 0);
    assert.ok(reports > 0);
    assert.ok(world.durable.ledger.events().some(event => /may still be open/u.test(event.message)));
    if (stage === 'retire') {
      assert.equal(result.shift.id, 'next-night');
      assert.ok(result.items.every(item => item.closed !== null));
      assert.equal(result.canary, 'rejected');
      assert.ok(result.items.every(item => item.outcome === 'ready'));
    }
  });
}
async function factsDiskFull(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const facts = readyFacts();
    facts.pull = await world.tools.github.ensurePullRequest({ branch: branchName(facts.change.commit), base: 'main',
      head: facts.final ?? '', title: 'Verified rollback', body: 'Evidence', draft: false });
    world.tools.evidence.write = () => Promise.reject(new Error('ENOSPC'));
    const result = await closeChange({ tools: world.tools, item, shift: world.durable.ledger.requireShift('night'), change: facts.change }, facts);
    assert.equal(result.decision?.outcome, 'not_checked');
    assert.match(world.durable.ledger.requireItem(item.key).reason ?? '', /ENOSPC.*may still be open|may still be open.*ENOSPC/u);
    assert.notEqual(world.durable.ledger.requireItem(item.key).closed, null);
  });
}
async function priorNightPull(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const change = world.changes[0]; assert.ok(change);
    const pull = await world.tools.github.ensurePullRequest({ branch: branchName(change.commit), base: 'main', head: change.commit, title: 'Tested yesterday', body: 'Evidence', draft: false });
    await finishPull({ tools: world.tools, item, shift: world.durable.ledger.requireShift('night'), change }, { outcome: 'not_checked', sentence: 'Not reached tonight.', blockedBy: [] });
    assert.ok((await world.tools.github.openPullRequests()).some(row => row.number === pull.number && !row.isDraft));
    assert.deepEqual(world.durable.ledger.events(0, { kind: 'pull-untouched' }), []);
  });
}
async function unknownCanary(): Promise<void> {
  await withNight({}, async world => {
    let gates = 0;
    world.tools.sonar.gate = () => { gates++; return Promise.resolve({ status: 'NONE', conditions: [], newLines: 7 }); };
    const result = await run(world);
    assert.equal(result.canary, 'unknown');
    assert.equal(result.items[0]?.outcome, 'not_checked');
    assert.match(result.items[0].reason ?? '', /SonarQube never judged the planted bug this night/u);
    assert.ok(gates > 1);
  });
}
async function timestampAndBase(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const facts = readyFacts(); facts.testedAt = '2029-12-31T23:55:00.000Z';
    applyAttemptStatus(facts, value({ status: 'verified', results: {}, evidence: null }));
    assert.equal(facts.testedAt, '2029-12-31T23:55:00.000Z');
    const later = 'b'.repeat(40);
    const current = world.durable.ledger.addItem({ shift: 'night', name: 'late-change', title: 'Merged later', payload: { ...value<Record<string, never>>(item.payload), base: later } });
    const stored = await factsFor({ tools: world.tools, item: current, shift: world.durable.ledger.requireShift('night'), change: facts.change }, 'unknown');
    assert.equal(stored.base, later);
  });
}
async function clearPostponement(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    world.durable.ledger.postpone(item.key, new Date(world.clock.now().getTime() + 30_000), 'Old outage');
    const claimed = world.durable.ledger.takeItem(item.key);
    assert.equal(claimed.notBefore, null); assert.equal(claimed.reason, null);
  });
}
async function closureEpochs(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const change = world.changes[0]; assert.ok(change);
    const context = { tools: world.tools, item, shift: world.durable.ledger.requireShift('night'), change };
    world.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'started', level: 'INFO', message: 'Publish started', data: { step: 'publish' } });
    await world.tools.hub.keep(keptName(item.shift, change.commit, 'final', 1), change.commit);
    const input = { branch: branchName(change.commit), base: 'main', head: change.commit, title: 'Ready', body: 'Evidence', draft: false };
    const facts = { ...readyFacts(), change, final: change.commit, pull: await world.tools.github.ensurePullRequest(input) };
    const closeItem = world.durable.ledger.closeItem.bind(world.durable.ledger);
    world.durable.ledger.closeItem = () => { throw new Error('Killed before ledger closure'); };
    await assert.rejects(closeChange(context, facts, { outcome: 'ready', sentence: 'Tested rollback.', blockedBy: [] }), /Killed before ledger closure/u);
    world.durable.ledger.closeItem = closeItem;
    const pull = await world.tools.github.ensurePullRequest(input);
    await closeChange(context, facts, { outcome: 'not_checked', sentence: 'The gate changed.', blockedBy: [] });
    assert.ok(!(await world.tools.github.openPullRequests()).some(row => row.number === pull.number));
    for (const epochId of ['close-ready', 'close-not_checked']) {
      const rows = await world.durable.journal.list({ taskId: item.key, epochId, status: 'succeeded' });
      assert.deepEqual(rows.map(row => row.stepId).toSorted((a, b) => a.localeCompare(b)), ['facts', 'pull']);
    }
  });
}
async function retireCanary(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const shift = world.durable.ledger.requireShift(item.shift);
    world.tools.sonar.gate = () => Promise.resolve({ status: 'NONE', conditions: [], newLines: 7 });
    assert.equal(await checkCanary(world.tools, shift, shift.baseCommit), 'unknown');
    const pull = (await world.tools.github.openPullRequests()).find(row => row.headRefName === canaryBranch(shift.id));
    assert.ok(pull);
    world.advance(3_600_001);
    await run(world, 'next-night');
    assert.ok(!(await world.tools.github.openPullRequests()).some(row => row.number === pull.number));
  });
}
async function startupPrograms(): Promise<void> {
  const folder = resolve('target-workspace/review-clean-start');
  const self = { pid: 10, ppid: 1, created: '1', executable: 'node', commandLine: 'supervisor' };
  const rows = [self, ...['bash', 'tail', 'editor', 'node', 'git', 'check-target'].map((name, index) => ({
    pid: index + 20, ppid: 1, created: '2', executable: name, commandLine: `${name} "${folder}"`,
  }))];
  const ended: number[] = [];
  const result = await endProcessesUnder(folder, { pid: self.pid, platform: 'linux', programs: ['node', 'git', 'check-target'],
    list: () => Promise.resolve(rows), killProcess: pid => { ended.push(pid); return Promise.resolve('ended'); } });
  assert.deepEqual([...new Set(ended)].toSorted((a, b) => a - b), [23, 24, 25]);
  assert.deepEqual(result.survived.toSorted((a, b) => a - b), [23, 24, 25]);
  assert.deepEqual(result.foreign.map(row => row.name).toSorted((a, b) => a.localeCompare(b)), ['bash', 'editor', 'tail']);
  await withNight({ scenarios: [] }, async (world, root) => {
    world.tools.endProcessesUnder = () => Promise.resolve({ ended: [], survived: [], foreign: [{ name: 'bash', pid: 20 }] });
    assert.equal((await run(world)).stopped, 'time');
    assert.match(await readFile(join(root, 'shift.log'), 'utf8'), /bash \(20\)/u);
  });
}
async function unknownCrewCost(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    let spent = 51;
    let unknownCalls = 0;
    world.tools.crew.spentMicros = () => spent;
    world.tools.crew.spent = () => ({ microDollars: spent, unknownCalls });
    world.tools.crew.writeHeadline = () => { spent += 7; unknownCalls++; throw new Unavailable('HTTP 503'); };
    const tools = meteredTools(world.tools, item.key);
    for (let index = 0; index < 12; index++) await assert.rejects(tools.crew.writeHeadline({ counts: {}, names: [], hours: 1, restarts: 0 }), Unavailable);
    assert.equal(world.durable.ledger.spentMicros('night'), 84);
    assert.equal(world.durable.ledger.events(0, { kind: 'cost-unknown' }).length, 12);
  });
}
async function readableLogs(): Promise<void> {
  const facts = readyFacts();
  assert.equal(stepLine(facts.change, 'witness', 0, false, { result: null, seconds: 0 }), '#7381: Git has no clean rollback, so there was nothing to test.');
  assert.match(heartbeatLine({ minutesLeft: 30, open: 2, closed: 1, micros: 530_000, reservedMicros: 2_500_000, workers: [], freeMemoryMb: 1024 }), /\$0\.53 spent, up to \$2\.50 more reserved/u);
  assert.equal(outcomeLine(facts.change, { outcome: 'ready', sentence: 'Tested rollback.', blockedBy: [] }), '#7381: Tested rollback.');
  for (const [verdict, words] of [['exact', 'the same tests as expected'], ['silent', 'no test notices the undo'], ['tangled', 'other tests fail too']]) {
    assert.equal(stepResultText('witness', { verdict }), words);
  }
  assert.match(stepResultText('rewrite', { files: 1 }), /^1 file$/u);
  assert.equal(suiteFailure({ witness: { suite: {}, damage: [{ file: 'test/a.mjs', test: { name: 'first' } }, {}, {}] } }, 51), 'the suite ran in 51 s and 3 other tests fail: test/a.mjs: first.');
  await withNight({}, async (world, root) => {
    await run(world);
    assert.match(await readFile(join(root, 'shift.log'), 'utf8'), /TAKE\s+#100 ready/u);
  });
}
async function dueBesideWorker(): Promise<void> {
  const blocked = Promise.withResolvers<undefined>();
  let retries = 0;
  let wokeOnTime = false;
  let fallbackFired = false;
  const fallback = setTimeout(() => { fallbackFired = true; blocked.resolve(undefined); }, 30_000);
  try {
    await withNight({ scenarios: ['ready', 'ready'], onStep: async (name, step) => {
      if (step !== 'rewrite') return;
      if (name === 'c-1000000000') await blocked.promise;
      else if (++retries === 1) throw new Unavailable('Brief outage', 60_000);
      else { wokeOnTime = !fallbackFired; blocked.resolve(undefined); }
    } }, async world => {
      world.tools.config = { ...world.tools.config, workers: 2 };
      const result = await run(world);
      assert.equal(result.stopped, 'time');
      assert.equal(wokeOnTime, true);
      assert.ok(result.items.every(item => item.outcome === 'ready'));
    });
  } finally { clearTimeout(fallback); blocked.resolve(undefined); }
}
async function outageDispatch(): Promise<void> {
  const starts: number[] = [];
  let active: World | undefined;
  await withNight({ scenarios: Array.from({ length: 125 }, () => 'ready'), durationHours: 1, onStep: (_name, step) => {
    if (step === 'plan') { assert.ok(active); starts.push(active.clock.now().getTime()); throw new Unavailable('Model HTTP 503'); }
  } }, async world => {
    active = world;
    const result = await run(world);
    assert.equal(result.stopped, 'time');
    assert.ok(starts.length < 20, `${String(starts.length)} starts during outage`);
    const cooldowns = world.durable.ledger.events(0, { kind: 'repeated-error' });
    assert.deepEqual(cooldowns.slice(0, 4).map(event => /Waiting (\d+) min/u.exec(event.message)?.[1]), ['2', '5', '10', '15']);
    assert.ok((starts[3] ?? 0) - (starts[2] ?? 0) >= 120_000);
    assert.equal(world.durable.ledger.spentMicros('night'), 0);
  });
}
async function crewCallBudget(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    let spent = 0;
    world.tools.crew.spentMicros = () => spent;
    world.tools.crew.spent = () => ({ microDollars: spent, unknownCalls: 0 });
    world.tools.crew.inspectUndo = () => { spent++; throw new OmegaSpendBudgetExceededError({ status: 'block', dimension: 'usd', limit: 1, projected: 2 }); };
    const tools = meteredTools(world.tools, item.key);
    const result = await world.durable.runSteps({ item: item.key, epoch: 'crew-cap', steps: [{ id: 'inspect', run: () => tools.crew.inspectUndo(value({})).then(() => null) }] });
    assert.equal(result.status, 'failed');
    assert.equal(world.durable.ledger.startsOf(item.key, 'crew-cap', 'inspect'), 1);
    assert.equal(world.durable.ledger.reservations(item.key, '')[0]?.reserved, crewReservation(tools));
    assert.equal(world.durable.ledger.spentMicros('night'), 1);
  });
}
async function realConflictCredit(): Promise<void> {
  await withNight({}, async world => withRepo(async repo => {
    const feature = await repo.commit('Feature in two files', { 'src/a.mjs': source(2), 'src/b.mjs': source(2) });
    const change = await repo.change(feature);
    const base = await repo.commit('Later deletion', { 'src/a.mjs': null });
    const item = await world.addItem();
    world.tools.hub = repo.hub;
    world.tools.gitUndo = gitUndo;
    world.tools.traceOf = traceOf;
    world.tools.crew.planUndo = input => Promise.resolve({ files: input.allowedFiles, mustGo: ['feature'], mustStay: [], trap: '', traceId: 'plan' });
    world.tools.tirion = () => Promise.resolve({ kind: 'finished', sessionId: 'no-edit', finalText: 'No edit.', toolCalls: [{ name: 'read' }],
      denials: [], sandboxDegraded: false, lingering: false, durationMs: 1,
      usage: { run: { tokens: 0, microDollars: 0 }, session: { tokens: 0, microDollars: 0 } } });
    const context = { tools: world.tools, item, shift: world.durable.ledger.requireShift('night'), change, base, attempt: 1, feedback: undefined,
      prepared: { hash: 'fixture', root: join(repo.root, 'folders'), nodeModules: join(repo.root, 'deps') },
      baseline: { files: [], checks: [], redChecks: [], knownRed: [], unstable: [], excluded: [] } };
    const steps = writeSteps(context);
    const planStep = steps.find(step => step.id === 'plan'); assert.ok(planStep);
    const plan = await planStep.run({});
    assert.deepEqual(value<{ conflicts: string[] }>(plan).conflicts, ['src/a.mjs']);
    const rewrite = steps.find(step => step.id === 'rewrite'); assert.ok(rewrite);
    await assert.rejects(async () => rewrite.run({ plan }), (error: unknown) => {
      assert.ok(error instanceof Verdict);
      assert.equal(value<{ reason: string }>(error.evidence).reason, 'Tirion changed nothing');
      return true;
    });
  }));
}
async function cleanupFailure(): Promise<void> {
  await withNight({}, async world => {
    let closes = 0;
    let armed = false;
    const close = world.tools.hub.close.bind(world.tools.hub);
    world.tools.hub.close = folder => {
      if (armed && ++closes === 1) throw new Error('Cleanup failed');
      return close(folder);
    };
    const write = world.steps.writeSteps;
    world.steps.writeSteps = (context, ...args) => write(context, ...args).map(step => step.id !== 'plan' ? step : {
      ...step, run: async (results, signal) => {
        await context.tools.hub.folder(context.base, { root: context.prepared.root, label: 'one' });
        await context.tools.hub.folder(context.base, { root: context.prepared.root, label: 'two' });
        armed = true;
        return step.run(results, signal);
      },
    });
    const result = await run(world);
    assert.equal(result.items[0]?.outcome, 'ready');
    assert.ok(closes >= 2);
    assert.equal(world.durable.ledger.events(0, { kind: 'folder-retained' }).length, 1);
  });
}
export const reviewCases: readonly (readonly [string, () => Promise<void>])[] = [
  ...['middle', 'end', 'retire'].flatMap(stage => [false, true].map(all => [
    `closes the ledger and writes reports after 401 for ${all ? 'all items' : 'one item'} at ${stage}`,
    () => closingFailure(stage, all),
  ] as const)),
  ['rejects Git edits left by a real modify-delete conflict when Tirion does nothing', realConflictCredit],
  ['keeps verified work and continues cleaning other folders after one cleanup throws', cleanupFailure],
  ['downgrades ready and closes the ledger when facts storage is full', factsDiskFull],
  ['leaves a prior-night rollback untouched without publication this shift', priorNightPull],
  ['retries gate NONE and preserves the unknown canary in the final report', unknownCanary],
  ['keeps the proof timestamp and each changes own surveyed base', timestampAndBase],
  ['clears old postponement metadata when taking a change', clearPostponement],
  ['closes pulls again in an outcome-specific epoch after ready changes', closureEpochs],
  ['retires the canary pull request along with the expired night', retireCanary],
  ['warns for shells and editors but blocks on surviving known writers', startupPrograms],
  ['settles unknown-price crew outages using only their measured spend delta', unknownCrewCost],
  ['uses factual readable outcome, suite, worker and money log text', readableLogs],
  ['limits an exceeded crew call to one plain failed attempt', crewCallBudget],
  ['wakes a free worker when postponed work is due beside a running worker', dueBesideWorker],
  ['slows 125 unavailable changes using the shared bounded cooldown ladder', outageDispatch],
];
