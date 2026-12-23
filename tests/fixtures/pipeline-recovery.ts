import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Unavailable, Verdict, type Step } from '../../src/durable/index.js';
import { runShift } from '../../src/pipeline/shift.js';
import { survey } from '../../src/pipeline/survey.js';
import { checkCanary, canaryBranch, finishCanary } from '../../src/pipeline/canary.js';
import { nightWorld, type WorldOptions } from './night-world.js';
import { baseCommit } from './pipeline-data.js';

type World = Awaited<ReturnType<typeof nightWorld>>;
export async function withRecoveryNight(action: (world: World, root: string) => Promise<void>, options: WorldOptions = {}): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'ripcord-recovery-'));
  const world = await nightWorld(root, { durationHours: 2, scenarios: Array.from({ length: 24 }, () => 'ready'), ...options });
  const close = world.close;
  let closed = false;
  world.close = async () => { if (!closed) { closed = true; await close(); } };
  try { await action(world, root); }
  finally { await world.close(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }
}
export const outageSteps = {
  survey: ['fetch', 'list', 'baseline', 'enqueue'], canary: ['commit', 'publish', 'gate', 'close'],
  change: ['revert', 'witness', 'plan', 'rewrite', 'tests', 'trace', 'suite', 'inspect', 'publish', 'sonar', 'pull', 'facts'],
};
export const outageTable = Object.entries(outageSteps).flatMap(([stage, steps]) => steps.flatMap(step => [2, 10].map(minutes => ({ stage, step, minutes }))));
export async function ordinaryOutage({ stage, step, minutes }: typeof outageTable[number]): Promise<void> {
  await withRecoveryNight(async world => {
    let until: number | undefined;
    let failures = 0;
    const wrap = (steps: readonly Step[]): Step[] => steps.map(entry => entry.id !== step ? entry : { ...entry, run: async (prior, signal) => {
      until ??= world.clock.now().getTime() + minutes * 60_000;
      if (world.clock.now().getTime() < until) { failures++; throw new Error('ENOSPC: scripted disk full'); }
      return entry.run(prior, signal);
    } });
    const runSteps = world.durable.runSteps;
    world.durable.runSteps = input => runSteps({ ...input, steps: input.epoch.startsWith(stage) || (stage === 'change' && input.item.includes('/c-')) ? wrap(input.steps) : input.steps });
    if (stage === 'change') {
      const { probeSteps, writeSteps, proveSteps } = world.steps;
      world.steps.probeSteps = context => wrap(probeSteps(context));
      world.steps.writeSteps = (context, attempt) => wrap(writeSteps(context, attempt));
      world.steps.proveSteps = (context, attempt, prior) => wrap(proveSteps(context, attempt, prior));
    }
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.ok(failures > 0, `${stage}/${step} was exercised`);
    assert.ok(result.items.some(item => item.outcome === 'ready'), `${stage}/${step} for ${String(minutes)} minutes left the night empty`);
    assert.equal(result.stopped, 'time');
    assert.equal(world.clock.now().toISOString(), result.shift.plannedEnd);
  });
}
async function surveyVerdict(): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    const measure = world.tools.suite.measureBaseline;
    let calls = 0;
    world.tools.suite.measureBaseline = input => ++calls === 1 ? Promise.reject(new Verdict({ reason: 'Baseline was unstable' })) : measure(input);
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.ok(result.items.some(item => item.outcome === 'ready'));
    assert.ok(world.durable.ledger.items('night').some(item => item.name === 'survey-retry-1'));
    assert.ok((await readFile(join(root, 'shift.log'), 'utf8')).includes('Survey could not finish: Baseline was unstable'));
    const item = result.items[0]; assert.ok(item);
    assert.equal((item.payload as { base: string }).base, result.shift.baseCommit);
  });
}
async function fiveBaselineKills(): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    const shift = world.durable.ledger.startShift({ id: 'night', mode: 'live', baseCommit, plannedEnd: new Date(world.clock.now().getTime() + 7_200_000) });
    world.tools.suite.measureBaseline = () => Promise.reject(new Unavailable('Killed before baseline returned'));
    await assert.rejects(survey(world.tools, shift), Unavailable);
    for (let count = 0; count < 5; count++) world.durable.ledger.recordStart('night/survey', 'survey', 'baseline');
    await world.close();
    const resumed = await nightWorld(root, { durationHours: 2 });
    try {
      const result = await runShift({ ...resumed.tools, tools: resumed.tools, steps: resumed.steps });
      assert.equal(result.shift.id, 'night');
      assert.ok(result.items.some(item => item.outcome === 'ready'));
      assert.ok(resumed.durable.ledger.items('night').some(item => item.name === 'survey-retry-1'));
    } finally { await resumed.close(); }
  });
}
async function canaryAuthorization(code: number): Promise<void> {
  await withRecoveryNight(async world => {
    const until = world.clock.now().getTime() + 120_000;
    const gate = world.tools.sonar.gate;
    world.tools.sonar.gate = input => world.clock.now().getTime() < until ? Promise.reject(new Error(`HTTP ${String(code)}`)) : gate(input);
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.equal(result.canary, 'rejected');
    assert.ok(result.items.some(item => item.outcome === 'ready'));
    const warnings = world.durable.ledger.events(0, { kind: 'canary-unavailable' });
    assert.ok(warnings.some(event => event.level === 'WARN' && event.message.includes(`gate could not finish: HTTP ${String(code)}`)));
    assert.ok(world.durable.ledger.events(0, { item: 'night/canary', kind: 'finished' }).some(event =>
      event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data) && event.data.epoch === 'canary-1'));
  });
}
async function judgedCanary(): Promise<void> {
  await withRecoveryNight(async world => {
    const shift = world.durable.ledger.startShift({ id: 'night', mode: 'live', baseCommit, plannedEnd: new Date(world.clock.now().getTime() + 7_200_000) });
    const close = world.tools.github.closePullRequest;
    world.tools.github.closePullRequest = () => Promise.reject(new Error('HTTP 401'));
    assert.equal(await checkCanary(world.tools, shift, baseCommit), 'rejected');
    assert.equal(await checkCanary(world.tools, shift, baseCommit), 'rejected');
    const warnings = world.durable.ledger.events(0, { kind: 'canary-left-open' });
    const pull = (await world.tools.github.openPullRequests())[0]; assert.ok(pull);
    assert.equal(warnings.length, 1); assert.ok(warnings[0]?.message.includes(`#${String(pull.number)}`));
    world.tools.github.closePullRequest = close;
    await finishCanary(world.tools, shift);
    assert.equal((await world.tools.github.openPullRequests()).length, 0);
    const extra = await world.tools.github.ensurePullRequest({ branch: canaryBranch(shift.id), base: 'main', head: baseCommit, title: 'Created just before kill', body: '', draft: false });
    await finishCanary(world.tools, shift);
    assert.ok(!(await world.tools.github.openPullRequests()).some(p => p.number === extra.number));
  });
}
export const recoveryCases: [string, () => Promise<void>][] = [
  ['retries a baseline Verdict in a fresh survey epoch', surveyVerdict],
  ['resumes after five baseline kills with a fresh survey epoch', fiveBaselineKills],
  ['recovers from two minutes of canary HTTP 401', () => canaryAuthorization(401)],
  ['recovers from two minutes of canary HTTP 403', () => canaryAuthorization(403)],
  ['preserves the judged canary and closes by branch after a kill', judgedCanary],
];
