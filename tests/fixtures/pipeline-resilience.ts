import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { Unavailable, BudgetExceeded } from '../../src/durable/index.js';
import { runShift } from '../../src/pipeline/shift.js';
import { undoChange, finishPull } from '../../src/pipeline/change.js';
import { closeAtEnd, closingWindow } from '../../src/pipeline/finalize.js';
import { retryCanary, waitingForCanary } from '../../src/pipeline/canary-retry.js';
import { clearErrors, noteError, stopTaking, type Night } from '../../src/pipeline/shift-state.js';
import { editWithTirion } from '../../src/pipeline/tirion-step.js';
import { contextFor, evidenceName, factsFor, value } from '../../src/pipeline/state.js';
import { commands, programs } from '../../src/pipeline/commands.js';
import { rewriteTask } from '../../src/pipeline/texts.js';
import { readyFacts } from './pipeline-data.js';
import { keptName } from '../../src/pipeline/names.js';
import { resumeLog } from '../../src/pipeline/resume.js';
import { baseEnv, rawOutput, runProcess } from '../../src/process/run-process.js';
import { nightWorld, type WorldOptions } from './night-world.js';
import { withRepo } from './repo.js';

type World = Awaited<ReturnType<typeof nightWorld>>;
async function withNight(options: WorldOptions, action: (world: World, root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'ripcord-resilience-'));
  const world = await nightWorld(root, options);
  try { await action(world, root); }
  finally { await world.close(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }
}
function nightFor(world: World): Night {
  const shift = world.durable.ledger.requireShift('night');
  return { tools: world.tools, options: { ...world.tools, tools: world.tools, steps: world.steps }, shift,
    signal: new AbortController().signal, base: shift.baseCommit, canary: 'unknown', idleMs: 0, stopped: 'time',
    durationsMs: [], surveyed: true, failures: { message: '', count: 0 }, active: new Map(),
    lastProgress: world.clock.now().getTime(), lastIdle: 0, progress: Promise.resolve() };
}
async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => { server.close(error => { if (error) reject(error); else resolve(); }); });
  return address.port;
}
async function realFetchOutage(): Promise<void> {
  const origin = `http://127.0.0.1:${String(await unusedPort())}/unavailable.git`;
  await withRepo(async repo => {
    await repo.hub.git.run(['remote', 'set-url', 'origin', origin]);
    await assert.rejects(repo.hub.fetch(), { name: 'Unavailable', message: 'Origin could not be fetched' });
    await assert.rejects(repo.hub.fetchTags(origin), { name: 'Unavailable', message: 'Release tags could not be fetched' });
  });
}
async function pollFailure(budget: boolean): Promise<void> {
  await withNight({ scenarios: [], durationHours: 6 }, async world => {
    let fetches = 0;
    world.tools.hub.fetch = () => {
      if (++fetches > 2) return Promise.reject(budget ? new BudgetExceeded() : new Error('Poll connection failed'));
      return Promise.resolve();
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.equal(result.stopped, budget ? 'budget' : 'time');
    if (!budget) {
      assert.equal(world.clock.now().toISOString(), result.shift.plannedEnd);
      assert.ok(fetches > 100);
      assert.ok(world.durable.ledger.events(0, { kind: 'poll-unavailable' }).length > 0);
    }
    assert.equal(world.durable.ledger.events(0, { kind: 'shift-error' }).length, 0);
  });
}
async function repeatedErrors(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const night = nightFor(world);
    noteError(night, 'Disk error'); noteError(night, 'Disk error'); noteError(night, 'Disk error');
    assert.equal(night.stopped, 'time'); assert.equal(stopTaking(night), true);
    assert.equal(night.cooldownUntil, world.clock.now().getTime() + 120_000);
    world.advance(120_000); assert.equal(stopTaking(night), false);
    night.active.set(item.key, { item, since: world.clock.now().getTime() });
    assert.equal(stopTaking(night), true);
    night.active.clear(); noteError(night, 'Disk error');
    assert.equal(night.cooldownUntil, world.clock.now().getTime() + 300_000);
    world.advance(300_000); noteError(night, 'Disk error');
    assert.equal(night.cooldownUntil, world.clock.now().getTime() + 600_000);
    world.advance(600_000); noteError(night, 'Disk error');
    assert.equal(night.cooldownUntil, world.clock.now().getTime() + 900_000);
    world.advance(900_000); noteError(night, 'Disk error');
    assert.equal(night.cooldownUntil, world.clock.now().getTime() + 900_000);
    clearErrors(night); assert.equal(night.trial, false); assert.equal(night.failures.count, 0);
    assert.ok(world.durable.ledger.events(0, { kind: 'repeated-error' }).every(event => event.message.includes('Disk error')));
  });
}
async function canaryBesideWorkers(): Promise<void> {
  const calls: string[] = [];
  await withNight({ scenarios: Array.from({ length: 92 }, () => 'ready'), onStep: (name, step) => { calls.push(`${name}/${step}`); } }, async world => {
    const item = await world.addItem();
    const night = nightFor(world);
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' });
    assert.equal(result.status, 'postponed');
    const pending = world.durable.ledger.requireItem(item.key);
    assert.equal(pending.reason, waitingForCanary);
    night.active.set('another-worker', { item: await world.addItem('night', 1), since: world.clock.now().getTime() });
    let checks = 0;
    world.tools.sonar.gate = () => ++checks === 1 ? Promise.reject(new Unavailable('SonarQube is away'))
      : Promise.resolve({ status: 'ERROR', conditions: [], newLines: 7 });
    retryCanary(night); world.advance(299_999); retryCanary(night); assert.equal(checks, 0);
    world.advance(1); retryCanary(night); await night.canaryTask;
    assert.equal(checks, 1); assert.equal(night.canary, 'unknown');
    world.advance(599_999); retryCanary(night); assert.equal(checks, 1);
    world.advance(1); retryCanary(night); await night.canaryTask;
    assert.equal(checks, 2); assert.equal(night.canary, 'rejected');
    assert.equal(world.durable.ledger.requireItem(item.key).notBefore, world.clock.now().toISOString());
    const finished = await undoChange({ item: pending, tools: world.tools, steps: world.steps, canary: night.canary });
    assert.equal(finished.decision?.outcome, 'ready');
    for (const step of ['revert', 'witness', 'plan', 'rewrite', 'tests', 'trace', 'suite', 'inspect', 'publish', 'sonar']) {
      assert.equal(calls.filter(call => call === `${item.name}/${step}`).length, 1, step);
    }
    assert.equal(night.active.size, 1);
  });
}

async function endWithoutGithub(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const night = nightFor(world);
    const facts = readyFacts();
    const context = { tools: world.tools, item, shift: night.shift, change: facts.change };
    assert.ok(facts.final);
    await world.tools.hub.keep(keptName(item.shift, facts.change.commit, 'final', 1), facts.final);
    world.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'started', level: 'INFO', message: 'Publish started', data: { step: 'publish' } });
    let requests = 0;
    world.tools.github.openPullRequests = () => { requests++; return new Promise(() => undefined); };
    const window = closingWindow(world.tools, 30);
    const decision = { outcome: 'not_checked' as const, sentence: 'The night ended.', blockedBy: [] };
    await closeAtEnd(context, facts, decision, window);
    await closeAtEnd({ ...context, item: await world.addItem('night', 0) }, facts, decision, window);
    assert.equal(requests, 1);
    const closed = world.durable.ledger.requireItem(item.key);
    assert.equal(closed.outcome, 'not_checked');
    assert.ok(closed.reason?.includes(`Pull request #${String(facts.pull?.number)}`));
    assert.ok(closed.reason?.includes('may still be open'));
    assert.equal(world.durable.ledger.events(0, { kind: 'pull-close-failed' }).length, 2);
    assert.ok(await world.tools.evidence.read(evidenceName(item.shift, item.name, 'facts')));
  });
}
async function keepDraftEvidence(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const facts = readyFacts(); assert.ok(facts.pull); assert.ok(facts.final);
    await world.tools.hub.keep(keptName(item.shift, facts.change.commit, 'final', 1), facts.final);
    world.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'started', level: 'INFO', message: 'Publish started', data: { step: 'publish' } });
    const body = 'Witness details\n\nTrace: original-trace\nEvidence: original-evidence';
    world.tools.github.openPullRequests = () => Promise.resolve([{ ...facts.pull as NonNullable<typeof facts.pull>, body, isDraft: false }]);
    const ensure = world.tools.github.ensurePullRequest;
    const bodies: string[] = [];
    world.tools.github.ensurePullRequest = input => { bodies.push(input.body); return ensure(input); };
    for (const outcome of ['brings_back', 'unwitnessed'] as const) {
      const decision = { outcome, sentence: `${outcome} reason`, blockedBy: [] };
      await finishPull({ tools: world.tools, item, shift: nightFor(world).shift, change: facts.change }, decision);
      assert.equal(bodies.at(-1), `${decision.sentence}\n\n${body}`);
    }
  });
}
async function newestMixedRanking(): Promise<void> {
  await withNight({ scenarios: Array.from({ length: 6 }, () => 'ready'), controls: [1, 4] }, async world => {
    world.changes.reverse();
    world.tools.crew.rankChanges = () => Promise.reject(new Unavailable('Model server is offline'));
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    assert.deepEqual(result.items.map(item => item.name), [1, 3, 2, 4, 6, 5].map(n => `c-${String(n).padEnd(10, '0')}`));
    assert.ok(result.items.every(item => item.outcome === 'ready'));
    assert.ok(world.durable.ledger.events(0, { kind: 'survey-warning' }).some(event => /newest first.*Model server is offline/u.test(event.message)));
    assert.notEqual(world.durable.ledger.requireItem('night/rank-survey').closed, null);
  });
}
async function acceptedTaskCommands(): Promise<void> {
  await withNight({}, async (world, root) => {
    const item = await world.addItem();
    const context = await contextFor(item, world.tools);
    context.tools.target = { ...context.tools.target, checks: [{ name: 'lint', args: ['{deps}/node_modules/eslint/bin/eslint.js', '.'] }] };
    const list = await commands(context);
    const text = rewriteTask({ change: context.change, brief: { mustGo: ['change'], mustStay: ['later work'], trap: 'none' },
      files: context.change.files.source, conflict: null, feedback: null, commands: list, markerId: 'regression-command' });
    const section = text.split('Commands that work:')[1]?.split('\n').find(line => line.startsWith('['));
    assert.ok(section);
    const emitted: unknown = JSON.parse(section);
    assert.deepEqual(emitted, list);
    assert.ok(list.some(command => command.startsWith('node --test ')));
    assert.ok(list.some(command => command.includes('eslint.js')));
    const guard = join(root, 'guard.mjs');
    await copyFile(resolve('src/tirion/guard.mjs'), guard);
    const policy = join(root, 'policy.json');
    await writeFile(policy, JSON.stringify({ shell: process.platform === 'win32' ? 'cmd' : 'posix', root,
      edit: context.change.files.source, programs: programs(context), log: join(root, 'guard.jsonl') }));
    for (const command of list) {
      assert.ok(!/[{}]/u.test(command), command);
      const result = await runProcess({ command: process.execPath, args: [guard], cwd: root,
        env: baseEnv(process.env), timeoutMs: 10_000, redact: rawOutput,
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'shell', tool_input: { command } }) });
      assert.equal(result.exitCode, 0, result.stderr); assert.equal(result.stdout, '', command);
    }
  });
}
async function storedAccounting(): Promise<void> {
  let active: World | undefined;
  await withNight({ durationHours: 6, onStep: (name, step) => {
    assert.ok(active); active.advance(60_000);
    if (step === 'rewrite') {
      active.durable.ledger.reserve({ id: 'measured', item: `night/${name}`, source: 'tirion', capMicros: 100_000, budgetMicros: 15_000_000 });
      active.durable.ledger.settle('measured', 73_000);
    }
  } }, async world => {
    active = world;
    const proof = world.steps.proveSteps;
    world.steps.proveSteps = (...args) => proof(...args).map(step => step.id !== 'suite' ? step : { ...step, run: async (prior, signal) => {
      const result = await step.run(prior, signal);
      assert.ok(result && typeof result === 'object' && !Array.isArray(result));
      return { ...result, checkMinutes: 2.5 };
    } });
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    const item = result.items[0]; assert.ok(item);
    const saved = await world.tools.evidence.read(evidenceName(item.shift, item.name, 'facts'));
    assert.ok(saved && typeof saved === 'object' && !Array.isArray(saved));
    assert.equal(saved.minutes, 10); assert.equal(saved.micros, 73_000); assert.equal(saved.checkMinutes, 2.5);
    assert.ok(Array.isArray(saved.attempts));
    const attempt = saved.attempts[0];
    assert.ok(attempt && typeof attempt === 'object' && !Array.isArray(attempt));
    assert.equal(attempt.minutes, 8);
  });
}

async function journalAccounting(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    await world.durable.runSteps({ item: item.key, epoch: 'write-1', steps: [{ id: 'rewrite', run: () => { world.advance(120_000); return null; } }] });
    const facts = await factsFor({ tools: world.tools, item, shift: world.durable.ledger.requireShift('night'), change: readyFacts().change }, 'unknown');
    assert.equal(facts.minutes, 2); assert.equal(facts.attempts[0]?.minutes, 2);
  });
}
async function internalResume(): Promise<void> {
  await withNight({}, async (world, root) => {
    const queued = await world.addItem();
    const ledger = world.durable.ledger;
    const complete: Record<string, string[]> = { survey: ['fetch', 'list', 'advisories', 'baseline', 'enqueue'],
      canary: ['commit', 'publish', 'gate', 'close'], 'rank-survey': ['rank'] };
    for (const [name, ids] of Object.entries(complete)) {
      const item = ledger.addItem({ shift: 'night', name, title: name, payload: null });
      await world.durable.runSteps({ item: item.key, epoch: name.startsWith('rank') ? 'rank' : name,
        steps: ids.map(id => ({ id, run: () => null })) });
    }
    await world.durable.runSteps({ item: queued.key, epoch: 'probe', steps: [{ id: 'revert', run: () => null }] });
    const unfinished = ledger.addItem({ shift: 'night', name: 'survey-new', title: 'Survey', payload: null });
    await world.durable.runSteps({ item: unfinished.key, epoch: unfinished.name, steps: [{ id: 'fetch', run: () => null }] });
    await resumeLog(world.tools, ledger.requireShift('night'));
    for (const name of Object.keys(complete)) assert.notEqual(ledger.requireItem(`night/${name}`).closed, null);
    assert.equal(ledger.requireItem(unfinished.key).closed, null);
    const log = await readFile(join(root, 'shift.log'), 'utf8');
    assert.ok(log.includes('survey-new continues at step 2 of 5 (list)'));
    assert.ok(!log.includes('step list unavailable'));
    assert.ok(!log.includes(queued.name));
  });
}
async function scopedEventQueries(): Promise<void> {
  await withNight({}, async world => {
    const item = await world.addItem();
    const ledger = world.durable.ledger;
    ledger.addItem({ shift: 'night', name: 'unrelated', title: 'Unrelated change', payload: null });
    ledger.transaction(() => {
      const insert = ledger.database.prepare('INSERT INTO event(time,shift,level,kind,item,message,data) VALUES(?,?,?,?,?,?,?)');
      for (let index = 0; index < 30_000; index++) insert.run(ledger.now(), 'night', 'INFO', index % 2 ? 'started' : 'postponed',
        index === 29_999 ? item.key : 'night/unrelated', 'Measurement', '{"step":"rewrite","epoch":"write-1"}');
    });
    const started = performance.now();
    assert.equal(ledger.events().length, 30_000);
    const full = performance.now() - started;
    const scoped = performance.now();
    assert.equal(ledger.events(0, { item: item.key, kind: 'started', last: true }).length, 1);
    assert.equal(ledger.eventCount(item.key, 'postponed'), 0);
    console.log(`30,000 events: all ${full.toFixed(2)} ms; dispatcher rows ${(performance.now() - scoped).toFixed(2)} ms`);
    const original = ledger.events.bind(ledger);
    ledger.events = (after, filter) => { assert.ok(filter?.item, 'Dispatcher must query only this change'); return original(after, filter); };
    const night = nightFor(world);
    night.lastProgress = 0; night.active.set(item.key, { item, since: world.clock.now().getTime() });
    const { heartbeat } = await import('../../src/pipeline/shift-state.js');
    const { postpone } = await import('../../src/pipeline/change.js');
    heartbeat(night);
    await postpone({ tools: world.tools, item, shift: night.shift, change: readyFacts().change }, 'Service down');
  });
}

async function innerCallOutage(call: 'plan' | 'inspect' | 'tirion', minutes: number): Promise<void> {
  await withNight({ scenarios: Array.from({ length: 24 }, () => 'ready'), durationHours: 2, retrySleepMs: 1000 }, async world => {
    const until = world.clock.now().getTime() + minutes * 60_000;
    let failures = 0;
    const fail = (): void => {
      if (world.clock.now().getTime() < until) { failures++; throw new Error('Model HTTP 401'); }
    };
    world.tools.crew.planUndo = () => { fail(); return Promise.resolve(value({})); };
    world.tools.crew.inspectUndo = () => { fail(); return Promise.resolve(value({})); };
    world.tools.tirion = options => {
      options.onWork?.(false);
      fail();
      return Promise.reject(new Error('Unexpected restored run'));
    };
    const wrap: typeof world.steps.writeSteps = (context, attempt) => write(context, attempt).map(step => ({ ...step,
      run: async (prior, signal) => {
        if (step.id === 'plan' && call === 'plan') await context.tools.crew.planUndo(value({}));
        if (step.id === 'rewrite' && call === 'tirion' && world.clock.now().getTime() < until) {
          await editWithTirion({ ...context, attempt, feedback: undefined },
            { path: context.prepared.root, commit: context.base, git: context.tools.hub.git }, 'Undo', [], 'rewrite', context.base, signal);
        }
        return step.run(prior, signal);
      } }));
    const write = world.steps.writeSteps;
    world.steps.writeSteps = wrap;
    const prove = world.steps.proveSteps;
    world.steps.proveSteps = (context, ...args) => prove(context, ...args).map(step => step.id !== 'inspect' || call !== 'inspect' ? step : {
      ...step, run: async (prior, signal) => { await context.tools.crew.inspectUndo(value({})); return step.run(prior, signal); },
    });
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, releaseLock: false });
    assert.ok(failures > 0);
    assert.ok(result.items.some(item => item.outcome === 'ready'));
    assert.ok(world.durable.ledger.events(0, { kind: 'repeated-error' }).length > 0,
      JSON.stringify(world.durable.ledger.events().filter(event => ['item-error', 'postponed', 'crashed'].includes(event.kind)).slice(0, 25)));
    for (const item of result.items) {
      assert.equal((await world.durable.journal.list({ taskId: item.key, status: 'failed' })).length, 0);
    }
    assert.equal(world.durable.ledger.spentMicros(result.shift.id), 0);
    assert.equal(world.durable.ledger.events(0, { kind: 'tirion-unfinished' }).length, 0);
    assert.equal(world.durable.ledger.events(0, { kind: 'cost-unknown' }).length, 0);
  });
}

export const resilienceCases: [string, () => Promise<void>][] = [
  ...(['plan', 'inspect', 'tirion'] as const).flatMap(call => [2, 20].map(minutes => [
    `recovers from ${String(minutes)} minutes of errors inside ${call} without a failed attempt`, () => innerCallOutage(call, minutes),
  ] as [string, () => Promise<void>])),
  ['turns real origin and release fetch failures into an outage', realFetchOutage],
  ['continues six hours after ordinary poll errors', () => pollFailure(false)],
  ['still ends for used-up money in poll', () => pollFailure(true)],
  ['backs off repeated errors and tries one change alone', repeatedErrors],
  ['rechecks an unknown canary beside occupied workers without repeating proven work', canaryBesideWorkers],
  ['closes the ledger when GitHub hangs using one shared closing deadline', endWithoutGithub],
  ['puts draft reasons before the original evidence', keepDraftEvidence],
  ['uses newest first with mixed controls immediately after a ranking outage', newestMixedRanking],
  ['runs every emitted task command through the real guard', acceptedTaskCommands],
  ['stores step minutes and settled change spend', storedAccounting],
  ['recovers elapsed step minutes from the journal without timing events', journalAccounting],
  ['closes completed internal items and resumes unfinished ones with a step list', internalResume],
  ['measures 30,000 events and limits dispatcher queries in the database', scopedEventQueries],
];
