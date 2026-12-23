import assert from 'node:assert/strict';
import { Unavailable, Verdict } from '../../src/durable/index.js';
import { unfinishedTirion } from '../../src/pipeline/unfinished-runs.js';
import { undoChange } from '../../src/pipeline/change.js';
import { editWithTirion, saveReceipt, settleAbandoned } from '../../src/pipeline/tirion-step.js';
import { contextFor, json } from '../../src/pipeline/state.js';
import { keptName } from '../../src/pipeline/names.js';
import { withRecoveryNight } from './pipeline-recovery.js';
import { baseCommit, finalCommit } from './pipeline-data.js';

type World = Parameters<Parameters<typeof withRecoveryNight>[0]>[0];
function fakeEdits(world: World, kind: 'sandboxDegraded' | 'lingering' | 'normal', micros = 17): () => number {
  let calls = 0;
  world.tools.tirion = options => {
    calls++;
    options.onUsage?.(micros);
    return Promise.resolve({ kind: 'finished', sessionId: `session-${String(calls)}`, finalText: 'Removed feature', toolCalls: [{ name: 'edit' }],
      denials: [], sandboxDegraded: kind === 'sandboxDegraded', lingering: kind === 'lingering', durationMs: 1000,
      usage: { run: { tokens: 10, microDollars: micros }, session: { tokens: 10, microDollars: micros } } });
  };
  world.tools.hub.snapshot = (_folder, input) => Promise.resolve({ commit: finalCommit,
    tree: input.message.endsWith('-before') ? baseCommit : finalCommit, changed: ['src/a.mjs'], ignored: [], ignoredComplete: true });
  return () => calls;
}
async function limitedRuns(kind: 'sandboxDegraded' | 'lingering'): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    const calls = fakeEdits(world, kind);
    const write = world.steps.writeSteps;
    world.steps.writeSteps = (context, attempt) => write(context, attempt).map(step => step.id !== 'rewrite' ? step : { ...step, run: async (_prior, signal) =>
      json(await editWithTirion({ ...context, attempt, feedback: undefined }, { path: root, commit: context.base, git: world.tools.hub.git }, 'Undo', ['src/a.mjs'], 'rewrite', context.base, signal)) });
    const item = await world.addItem();
    for (let count = 0; count < 8 && world.durable.ledger.requireItem(item.key).closed === null; count++) {
      await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      world.advance(1_800_000);
    }
    const final = world.durable.ledger.requireItem(item.key);
    assert.notEqual(final.closed, null);
    if (kind === 'sandboxDegraded') {
      assert.equal(calls(), 3); assert.equal(final.outcome, 'not_checked');
      assert.deepEqual(world.durable.ledger.events(0, { item: item.key, kind: 'tirion-unfinished' }).map(event => event.data), [{ micros: 17 }, { micros: 17 }, { micros: 17 }]);
      assert.match(final.reason ?? '', /Tirion ran 3 times on this change and never finished:.*required sandbox/u);
    } else {
      assert.equal(calls(), 2);
      assert.equal(world.durable.ledger.events(0, { item: item.key, kind: 'tirion-unfinished' }).length, 0);
      const rows = await world.durable.journal.list({ taskId: item.key, status: 'failed' });
      assert.equal(rows.filter(row => row.stepId === 'rewrite').length, 2);
      assert.ok(rows.every(row => row.error?.includes('Tirion left a program running')));
    }
    assert.equal(world.durable.ledger.reservations(item.key, '').filter(row => row.settled === 17).length, calls());
  }, { scenarios: ['ready'] });
}
async function postRunRetry(stage: 'events' | 'snapshot' | 'receipt' | 'keep'): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    const calls = fakeEdits(world, 'normal');
    const item = await world.addItem();
    const context = { ...await contextFor(item, world.tools), attempt: 1, feedback: undefined };
    let failures = 0;
    const fail = (): void => { if (++failures <= 2) throw new Error('EPERM: receipt file locked'); };
    const write = world.tools.evidence.write.bind(world.tools.evidence);
    world.tools.evidence.write = (path, content) => {
      if ((stage === 'events' && path.includes('rewrite-1-events')) || (stage === 'receipt' && path.includes('candidate-1'))) fail();
      return write(path, content);
    };
    const snapshot = world.tools.hub.snapshot.bind(world.tools.hub);
    world.tools.hub.snapshot = (folder, input) => {
      if (stage === 'snapshot' && input.message === 'Ripcord rewrite') { fail(); }
      return snapshot(folder, input);
    };
    const keep = world.tools.hub.keep.bind(world.tools.hub);
    world.tools.hub.keep = (name, commit) => { if (stage === 'keep') { fail(); } return keep(name, commit); };
    const result = await editWithTirion(context, { path: root, commit: context.base, git: world.tools.hub.git }, 'Undo', ['src/a.mjs'], 'rewrite', context.base);
    await saveReceipt(context, 'candidate', result.commit, result);
    assert.equal('reservation' in result, false);
    assert.equal(calls(), 1); assert.equal(failures, 3);
    assert.equal(await world.tools.hub.kept(keptName(item.shift, context.change.commit, 'candidate', 1)), finalCommit);
    assert.equal(world.durable.ledger.spentMicros('night'), 17);
  }, { scenarios: ['ready'] });
}
async function freeUnfinishedRuns(): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    fakeEdits(world, 'sandboxDegraded', 0);
    const item = await world.addItem();
    const context = { ...await contextFor(item, world.tools), attempt: 1, feedback: undefined };
    for (let run = 0; run < 4; run++) {
      await assert.rejects(editWithTirion(context, { path: root, commit: context.base, git: world.tools.hub.git }, 'Undo', ['src/a.mjs'], 'rewrite', context.base), Unavailable);
    }
    assert.equal(unfinishedTirion(world.tools, item.key), undefined);
    assert.deepEqual(world.durable.ledger.events(0, { item: item.key, kind: 'tirion-unfinished' }), []);
  }, { scenarios: ['ready'] });
}
async function threeRewriteKills(): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    const calls = fakeEdits(world, 'normal');
    const item = await world.addItem();
    const context = { ...await contextFor(item, world.tools), attempt: 1, feedback: undefined };
    const ledger = world.durable.ledger;
    for (let kill = 1; kill <= 3; kill++) {
      ledger.recordStart(item.key, 'write-1', 'rewrite');
      ledger.reserve({ id: `${item.key}/write-1/rewrite/${String(kill)}`, item: item.key, source: 'tirion', capMicros: 17, budgetMicros: 15_000_000 });
      settleAbandoned(context, 'rewrite');
    }
    const write = world.steps.writeSteps;
    world.steps.writeSteps = (input, attempt) => write(input, attempt).map(step => step.id !== 'rewrite' ? step : { ...step, run: async (_prior, signal) =>
      json(await editWithTirion({ ...input, attempt, feedback: undefined }, { path: root, commit: input.base, git: world.tools.hub.git }, 'Undo', ['src/a.mjs'], 'rewrite', input.base, signal)) });
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    assert.equal(result.decision?.outcome, 'ready');
    assert.equal(calls(), 1);
    assert.equal(ledger.startsOf(item.key, 'write-1', 'rewrite'), 4);
    assert.equal(ledger.reservations(item.key, '').filter(row => row.settled === 17).length, 4);
    assert.equal(ledger.events(0, { item: item.key, kind: 'tirion-unfinished' }).length, 0);
  }, { scenarios: ['ready'] });
}
async function throwingPaidRun(kind: 'crash' | 'verdict' | 'stop' | 'free'): Promise<void> {
  await withRecoveryNight(async (world, root) => {
    const item = await world.addItem();
    const controller = new AbortController();
    const context = { ...await contextFor(item, world.tools), attempt: 1, feedback: undefined };
    world.tools.tirion = options => {
      options.onUsage?.(kind === 'free' ? 0 : 17);
      if (kind === 'stop') controller.abort(new Error('Stopped'));
      throw kind === 'verdict' ? new Verdict('Wrong files') : new Error('Connection lost');
    };
    for (let run = 0; run < 3; run++) {
      await assert.rejects(editWithTirion(context, { path: root, commit: context.base, git: world.tools.hub.git },
        'Undo', [], 'rewrite', context.base, controller.signal));
    }
    const events = world.durable.ledger.events(0, { item: item.key, kind: 'tirion-unfinished' });
    assert.equal(events.length, kind === 'crash' ? 3 : 0);
    assert.equal(unfinishedTirion(world.tools, item.key) !== undefined, kind === 'crash');
  }, { scenarios: ['ready'] });
}

export const recoveryTirionCases: [string, () => Promise<void>][] = [
  ...(['crash', 'verdict', 'stop', 'free'] as const).map(kind => [`counts thrown paid runs correctly for ${kind}`, () => throwingPaidRun(kind)] as [string, () => Promise<void>]),
  ['finishes a change after three kills during the same rewrite', threeRewriteKills],
  ['does not end a change after free unfinished Tirion runs', freeUnfinishedRuns],
  ['bounds paid Tirion runs with a degraded sandbox to three', () => limitedRuns('sandboxDegraded')],
  ['spends an attempt when Tirion leaves a program running', () => limitedRuns('lingering')],
  ...(['events', 'snapshot', 'receipt', 'keep'] as const).map(stage => [`retries ${stage} after Tirion without paying another run`, () => postRunRetry(stage)] as [string, () => Promise<void>]),
];
