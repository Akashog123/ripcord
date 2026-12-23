import { expect, it, vi } from 'vitest';
import { Unavailable, Verdict } from '../src/durable/index.js';
import { closeChange, undoChange } from '../src/pipeline/change.js';
import { closingFacts, closingWindow } from '../src/pipeline/finalize.js';
import { report, type Night } from '../src/pipeline/shift-state.js';
import { retrySurvey } from '../src/pipeline/survey-retry.js';
import { contextFor, evidenceName, factsFor, json, payload } from '../src/pipeline/state.js';
import { probe } from '../src/pipeline/probe.js';
import { changeLabel } from '../src/pipeline/texts.js';
import { planTests } from '../src/rehearse/own-tests.js';
import { gitUndo } from '../src/rehearse/revert.js';
import { runWitness } from '../src/rehearse/witness.js';
import { oldTest, ownTest, source, withRepo, type Repo } from './fixtures/repo.js';
import { runShift } from '../src/pipeline/shift.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { nightWorld } from './fixtures/night-world.js';
import { temporary } from './helpers.js';

it('coalesces waiting reports and gives every caller a run started after its call', async () => {
  const world = await nightWorld(await temporary());
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  const started = Promise.withResolvers<undefined>();
  let runs = 0;
  const onProgress = vi.fn(async () => {
    runs++;
    if (runs === 1) { started.resolve(undefined); await first.promise; }
    else await second.promise;
  });
  const shift = world.durable.ledger.startShift({ id: 'night', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: '2030-01-02' });
  const night: Night = { tools: world.tools, shift, options: { ...world.tools, tools: world.tools, onProgress },
    progress: Promise.resolve(undefined), canary: 'unknown', idleMs: 0, stopped: 'time', signal: new AbortController().signal,
    base: shift.baseCommit, durationsMs: [], surveyed: true, failures: { message: '', count: 0 }, active: new Map(), lastProgress: 0, lastIdle: 0 };
  try {
    const running = report(night);
    await started.promise;
    const waiting = Array.from({ length: 100 }, () => report(night));
    first.resolve(undefined);
    await running;
    await Promise.resolve(undefined);
    expect(runs).toBe(2);
    second.resolve(undefined);
    await Promise.all(waiting);
    expect(runs).toBe(2);
  } finally { first.resolve(undefined); second.resolve(undefined); await night.progress; await world.close(); }
});

it('reads completed local evidence even after the GitHub closing window expired', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    const context = { tools: world.tools, item, shift: world.durable.ledger.requireShift(item.shift), change: result.facts.change };
    const window = closingWindow(world.tools);
    world.advance(120_001);
    await expect(window.attempt(() => Promise.resolve(undefined))).rejects.toThrow('closing window');
    const facts = await closingFacts(context, 'rejected');
    expect(facts.status).toBe('verified');
    expect(facts.final).toBe(result.facts.final);
    expect(facts.witness).toEqual(result.facts.witness);
  } finally { await world.close(); }
});

it.each(['finish', 'retire'] as const)('preserves every finished result when GitHub consumes the %s window', async mode => {
  const world = await nightWorld(await temporary(), { scenarios: ['unwitnessed', 'unwitnessed'] });
  try {
    const first = await world.addItem();
    const second = await world.addItem('night', 1);
    for (const item of [first, second]) {
      expect((await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' })).status).toBe('postponed');
    }
    world.tools.github.openPullRequests = () => {
      world.advance(120_001);
      return Promise.reject(new Unavailable('GitHub away'));
    };
    if (mode === 'retire') world.advance(3_600_001);
    await runShift({ ...world.tools, tools: world.tools, steps: world.steps, resumeShiftId: 'night', releaseLock: false,
      onShift: () => { if (mode === 'finish') world.advance(3_600_001); } });
    for (const item of [first, second]) {
      expect(world.durable.ledger.requireItem(item.key).outcome).toBe('unwitnessed');
      expect(await world.tools.evidence.read(evidenceName(item.shift, item.name, 'facts'))).toMatchObject({
        status: 'verified', witness: { verdict: 'silent' }, gate: { gate: { status: 'OK' } }, final: readyFacts().final,
      });
    }
  } finally { await world.close(); }
});

it.each(['permanent', 'outage'] as const)('distinguishes a %s failure to reopen a closed pull request', async kind => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const facts = readyFacts();
    const pull = facts.pull;
    if (!pull) throw new Error('Missing pull fixture');
    world.tools.github.pullRequest = () => Promise.resolve({ ...pull, state: 'CLOSED' });
    world.tools.github.reopenPullRequest = () => Promise.reject(kind === 'outage' ? new Unavailable('GitHub away') : new Error('Cannot reopen'));
    const result = await closeChange({ tools: world.tools, item, change: facts.change, shift: world.durable.ledger.requireShift(item.shift) }, facts);
    expect(result.status).toBe(kind === 'outage' ? 'postponed' : 'closed');
    if (kind === 'permanent') expect(result.decision).toMatchObject({ outcome: 'not_checked', sentence: 'The pull request was closed and GitHub did not open it again.' });
  } finally { await world.close(); }
});

it.each(['MERGED', 'CLOSED', 'branch'] as const)('describes a person changing a pull request: %s', async state => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const facts = readyFacts();
    const pull = facts.pull;
    if (!pull) throw new Error('Missing pull fixture');
    world.tools.github.pullRequest = () => Promise.resolve({ ...pull, state: state === 'branch' ? 'OPEN' : state,
      baseRefName: state === 'branch' ? 'another' : pull.baseRefName });
    world.tools.github.reopenPullRequest = () => Promise.reject(new Error('Cannot reopen'));
    const result = await closeChange({ tools: world.tools, item, change: facts.change, shift: world.durable.ledger.requireShift(item.shift) }, facts);
    const action = state === 'MERGED' ? 'merged' : 'changed the branch of';
    expect(result.decision?.sentence).toBe(state === 'CLOSED' ? 'The pull request was closed and GitHub did not open it again.'
      : `Not checked: a person ${action} pull request #${String(pull.number)} during the night.`);
  } finally { await world.close(); }
});

it('recovers a completed higher attempt after the configured limit is lowered', async () => {
  const world = await nightWorld(await temporary());
  const prove = world.steps.proveSteps;
  world.steps.proveSteps = (context, attempt, written) => attempt === 1
    ? [{ id: 'trace', run: () => { throw new Verdict('Try again'); } }] : prove(context, attempt, written);
  try {
    const item = await world.addItem();
    await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' });
    world.tools.config = { ...world.tools.config, maxAttemptsPerChange: 1 };
    const facts = await factsFor(await contextFor(item, world.tools), 'rejected');
    expect(facts.attempts.map(attempt => attempt.number)).toEqual([1, 2]);
    expect(facts.status).toBe('verified');
    const rewrite = vi.spyOn(world.steps, 'writeSteps');
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('ready');
    expect(rewrite).not.toHaveBeenCalled();
  } finally { await world.close(); }
});

async function preparationWorld(repo: Repo, commit: string) {
  const world = await nightWorld(repo.root);
  const change = await repo.change(commit);
  world.changes.splice(0, 1, change);
  world.tools.hub = repo.hub;
  world.tools.gitUndo = gitUndo;
  world.tools.suite.runWitness = runWitness;
  world.steps.probeSteps = probe;
  const added = await world.addItem();
  world.durable.ledger.updateItem(added.key, { payload: json({ ...payload(added), base: repo.head }) });
  return { world, item: world.durable.ledger.requireItem(added.key) };
}

it('keeps the real planTests refusal of a later changed test rename in a clean undo', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('rename tests', { 'test/a.mjs': null, 'test/b.mjs': oldTest, 'src/a.mjs': source(2) });
    await repo.commit('later test', { 'test/b.mjs': oldTest + "test('later', () => {});\n",
      'src/a.mjs': source(2) });
    const { world, item } = await preparationWorld(repo, commit);
    world.steps.probeSteps = context => probe(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: async (prior, signal) => {
        await planTests({ hub: repo.hub, base: context.base, change: context.change });
        return step.run(prior, signal);
      } });
    const planner = vi.spyOn(world.tools.crew, 'planUndo');
    const tirion = vi.spyOn(world.tools, 'tirion');
    try {
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      const sentence = 'Not checked: this change renamed a test file that later work changed (test/b.mjs).';
      expect(result.facts.undo?.state).toBe('clean');
      expect(result.decision).toMatchObject({ outcome: 'not_checked', sentence });
      expect(world.durable.ledger.requireItem(item.key).reason).toBe(sentence);
      const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
      expect(event?.message).toBe(`${changeLabel(payload(item).change)} probe: ${sentence.slice('Not checked: '.length)}`);
      expect(event?.message).not.toContain('could not finish');
      expect(result.facts.attempts).toEqual([]);
      expect(planner).not.toHaveBeenCalled();
      expect(tirion).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
}, 90_000);

it.each([false, true])('keeps the first real preparation problem and the known-flaw warning: flaw=%s', async knownFlaw => {
  await withRepo(async repo => {
    const commit = await repo.commit('feature', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const base = repo.head;
    const invalid = await repo.commit('invalid prepared tests', { 'test/a.mjs': '' });
    const { world, item: added } = await preparationWorld(repo, commit);
    const change = { ...payload(added).change, flaw: knownFlaw ? 'GHSA-aaaa-bbbb-0001' : null, flawFrom: knownFlaw ? 'message' as const : null };
    world.durable.ledger.updateItem(added.key, { payload: json({ ...payload(added), base, change }) });
    const item = world.durable.ledger.requireItem(added.key);
    world.steps.probeSteps = context => [...probe(context).filter(step => step.id === 'revert'),
      { id: 'witness', run: async () => json(await runWitness({ hub: repo.hub, base, candidate: base, final: invalid,
        change, root: context.prepared.root, target: world.tools.target, baseline: context.baseline })) }];
    try {
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      const rows = await world.durable.journal.list({ taskId: item.key, status: 'failed' });
      const evidence = JSON.parse(rows.find(row => row.stepId === 'witness')?.error ?? '{}') as { problems: string[] };
      expect(evidence.problems.length).toBeGreaterThan(0);
      const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
      expect(event?.message).toBe(`${changeLabel(change)} probe: ${evidence.problems[0] ?? ''}`);
      if (knownFlaw) {
        expect(result.decision?.outcome).toBe('brings_back');
        expect(result.decision?.sentence).toContain('Do not undo');
      } else {
        expect(result.decision?.outcome).toBe('not_checked');
        expect(result.decision?.sentence).toContain(evidence.problems[0]);
      }
      expect(result.facts.attempts).toEqual([]);
    } finally { await world.close(); }
  });
}, 90_000);

it('uses the public preparation explanation on the card and in the log', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const steps = world.steps.probeSteps;
    world.steps.probeSteps = context => steps(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: () => { throw new Verdict({ reason: 'Candidate and final differ outside the change test files', file: 'src/a.mjs' }); } });
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    const reason = "Git's undo and the prepared tests do not agree about a file outside the tests of this change (src/a.mjs).";
    expect(result.decision?.sentence).toBe(`Not checked: ${reason}`);
    const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
    expect(event?.message).toBe(`${changeLabel(payload(item).change)} probe: ${reason}`);
    expect(result.facts.attempts).toEqual([]);
  } finally { await world.close(); }
});

it('normalizes and caps preparation sentences through the outcome decision', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const steps = world.steps.probeSteps;
    world.steps.probeSteps = context => steps(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: () => { throw new Verdict({ problems: ['A\u0001guard\u2028changed — ' + 'x'.repeat(220)] }); } });
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.sentence).toBe('Not checked: A guard changed , ' + 'x'.repeat(166) + '...');
    expect(result.decision?.sentence).toHaveLength(200);
  } finally { await world.close(); }
});

it('closes a person-owned rollback branch without paying for another rewrite', async () => {
  const world = await nightWorld(await temporary());
  const prove = world.steps.proveSteps;
  const branch = `ripcord/undo-${world.changes[0]?.commit.slice(0, 10) ?? ''}`;
  world.steps.proveSteps = (context, attempt, written) => prove(context, attempt, written).map(step => step.id === 'publish'
    ? { id: step.id, run: () => { throw new Verdict({ reason: `Not checked: a person pushed to ${branch}.`, personPushed: branch }); } } : step);
  const writes = vi.spyOn(world.steps, 'writeSteps');
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision).toMatchObject({ outcome: 'not_checked', sentence: `Not checked: a person pushed to ${branch}.` });
    expect(writes).toHaveBeenCalledOnce();
  } finally { await world.close(); }
});

it.each(['recovers', 'never succeeds'] as const)('pins no startup base before fetching: %s', async mode => {
  const world = await nightWorld(await temporary(), { scenarios: [], durationHours: 0.5 });
  let fetched = false;
  let calls = 0;
  const git = world.tools.hub.git.run.bind(world.tools.hub.git);
  world.tools.hub.fetch = () => {
    calls++;
    if (calls === 1 || mode === 'never succeeds') return Promise.reject(new Unavailable('Origin away'));
    fetched = true;
    return Promise.resolve();
  };
  world.tools.hub.git.run = (args, options) => {
    if (args.includes('rev-parse')) expect(fetched).toBe(true);
    return git(args, options);
  };
  try {
    const operation = runShift({ ...world.tools, tools: world.tools, steps: world.steps, releaseLock: false });
    if (mode === 'never succeeds') {
      await expect(operation).rejects.toThrow('The night ended before the first origin fetch succeeded');
      expect(world.durable.ledger.openShift('live')).toBeUndefined();
      expect(world.clock.now().getTime()).toBe(Date.parse('2030-01-01T00:30:00Z'));
    } else {
      expect((await operation).shift.baseCommit).toBe('b'.repeat(40));
      expect(calls).toBeGreaterThanOrEqual(2);
    }
  } finally { await world.close(); }
});

it('retries an initial survey in a thirty minute night until a fetch succeeds', async () => {
  const world = await nightWorld(await temporary());
  let calls = 0;
  try {
    const result = await retrySurvey(world.tools, new Date(world.clock.now().getTime() + 1_800_000).toISOString(), new AbortController().signal,
      () => ++calls === 1 ? Promise.reject(new Unavailable('fetch away')) : Promise.resolve('fetched'), () => undefined);
    expect(result).toBe('fetched');
    expect(calls).toBe(2);
  } finally { await world.close(); }
});
