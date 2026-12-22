import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { BudgetExceeded, Unavailable } from '../src/durable/index.js';
import { runShift } from '../src/pipeline/shift.js';
import { mixControls } from '../src/pipeline/survey.js';
import { takeTirionReservation } from '../src/pipeline/meter.js';
import { nightWorld, type Scenario } from './fixtures/night-world.js';
import { temporary } from './helpers.js';

it('closes every outcome with its code-written card sentence', async () => {
  const scenarios: Scenario[] = ['ready', 'unwitnessed', 'tangled', 'brings_back', 'gave_up', 'not_checked'];
  const world = await nightWorld(await temporary(), { scenarios });
  const onProgress = vi.fn();
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, onProgress });
    expect(new Set(result.items.map(item => item.outcome))).toEqual(new Set(scenarios));
    const sentences = new Map(result.items.map(item => [item.outcome, item.reason]));
    expect(sentences.get('ready')).toMatch(/^Tested rollback\./u);
    expect(sentences.get('unwitnessed')).toMatch(/^Rollback, but no test/u);
    expect(sentences.get('tangled')).toBe('Undo #7388 first: its tests fail without this change.');
    expect(sentences.get('brings_back')).toContain('SonarQube reports a bug');
    expect(sentences.get('gave_up')).toBe('Given up after 2 attempts. Each one was refused because 1 line of the change was still there, first src/a.mjs:7.');
    expect(sentences.get('not_checked')).toContain('installed packages');
    expect(onProgress.mock.calls.length).toBeGreaterThanOrEqual(6);
  } finally { await world.close(); }
});

it('passes the configured attempt limit and epochs to the resume log', async () => {
  const world = await nightWorld(await temporary());
  world.tools.config = { ...world.tools.config, maxAttemptsPerChange: 3 };
  const resume = vi.spyOn(world.tools.log, 'resume');
  try {
    await world.addItem();
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.items[0]?.outcome).toBe('ready');
    expect(resume).toHaveBeenCalledOnce();
    const options = resume.mock.calls[0]?.[0];
    expect(options?.maxAttempts).toBe(3);
    expect(options?.maxStarts).toBe(5);
    expect(options?.epochs.close).toEqual(['pull', 'facts']);
    for (const outcome of ['ready', 'not_checked', 'gave_up', 'brings_back', 'unwitnessed', 'tangled']) {
      expect(options?.epochs[`close-${outcome}`]).toEqual(['pull', 'facts']);
    }
    expect(options?.epochs['write-3']).toEqual(['plan', 'rewrite', 'tests']);
    expect(options?.epochs['prove-3']).toEqual(['trace', 'suite', 'inspect', 'publish', 'sonar']);
  } finally { await world.close(); }
});

it('stops before recovery when an old writer survives all four checks', async () => {
  const world = await nightWorld(await temporary());
  const recover = vi.spyOn(world.tools.hub, 'recover');
  const end = vi.fn(() => Promise.resolve({ ended: [], survived: [6845], foreign: [] }));
  world.tools.endProcessesUnder = end;
  try {
    await expect(runShift({ ...world.tools, tools: world.tools, steps: world.steps })).rejects.toThrow(/6845.*workspace/u);
    expect(end).toHaveBeenCalledTimes(4);
    expect(recover).not.toHaveBeenCalled();
    expect(world.clock.now().getTime()).toBe(Date.parse('2030-01-01') + 30000);
  } finally { await world.close(); }
});

it('sums idle time while polling until the planned end', async () => {
  const world = await nightWorld(await temporary(), { scenarios: [], durationHours: 1 });
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.idleMs).toBe(60 * 60000);
    expect(world.clock.now().toISOString()).toBe(result.shift.plannedEnd);
    expect(result.stopped).toBe('time');
    expect(world.durable.ledger.events().filter(event => event.kind === 'idle')).toHaveLength(4);
  } finally { await world.close(); }
});

it('leaves the shift and items open when SIGINT interrupts a running step', async () => {
  const world = await nightWorld(await temporary(), { onStep: (_name, step) => {
    if (step === 'rewrite') process.emit('SIGINT');
  } });
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.stopped).toBe('interrupted');
    expect(result.shift.ended).toBeNull();
    expect(result.items.every(item => item.closed === null && item.outcome === null)).toBe(true);
  } finally { await world.close(); }
});

it.each(['revert', 'rewrite'] as const)('contains broken items and cools down after repeated errors in %s until the planned end', async stage => {
  for (const repeated of [false, true]) {
    const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready', 'ready', 'ready'], durationHours: 1,
      onStep: (name, step) => {
        if (step === stage && (repeated || name === 'c-1000000000')) throw new Error('Writer crashed');
      } });
    try {
      const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
      expect(result.stopped).toBe('time');
      expect(world.clock.now().toISOString()).toBe(result.shift.plannedEnd);
      expect(result.shift.ended).not.toBeNull();
      expect(result.items.filter(item => item.outcome === 'ready')).toHaveLength(repeated ? 0 : 3);
      expect(result.items.filter(item => item.outcome === 'not_checked')).toHaveLength(repeated ? 4 : 1);
      const errors = world.durable.ledger.events(0, { kind: 'item-error' });
      expect(errors).toHaveLength(repeated ? 4 : 1);
      const pauses = world.durable.ledger.events(0, { kind: 'repeated-error' });
      expect(pauses.map(event => event.message)).toEqual(repeated ? [
        'Waiting 2 min before trying one change alone: Writer crashed',
        'Waiting 5 min before trying one change alone: Writer crashed',
      ] : []);
      if (repeated) expect(Date.parse(errors[3]?.time ?? '') - Date.parse(errors[2]?.time ?? '')).toBeGreaterThanOrEqual(120_000);
    } finally { await world.close(); }
  }
});

it('stops taking work at the settled spending limit or the capped duration estimate', async () => {
  for (const limit of ['budget', 'time'] as const) {
    const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready'], durationHours: 1,
      onStep: (_name, step) => {
        if (step !== 'rewrite') return;
        if (limit === 'time') world.advance(41 * 60000);
        else {
          const ledger = world.durable.ledger;
          ledger.settleOpen('night');
          const budget = world.tools.config.maxUsdBudget * 1_000_000;
          const available = budget - ledger.spentMicros('night');
          ledger.reserve({ id: 'cap', item: ledger.items('night').find(item => item.name.startsWith('c-'))?.key ?? '',
            source: 'tirion', capMicros: available, budgetMicros: budget });
          ledger.settle('cap', available);
        }
      } });
    try {
      const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
      expect(result.stopped).toBe(limit);
      expect(result.items.map(item => item.outcome)).toEqual(['ready', 'not_checked']);
    } finally { await world.close(); }
  }
});

it.each(['revert', 'plan', 'rewrite', 'trace'])('stops with budget, never errors, after typed exhaustion in %s', async stage => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready'], onStep: (_name, step) => {
    if (step === stage) throw new BudgetExceeded();
  } });
  try {
    const failedJournals = new Map<string, Awaited<ReturnType<typeof world.durable.journal.list>>>();
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps,
      onProgress: async state => {
        for (const item of state.items) failedJournals.set(item.key, await world.durable.journal.list({ taskId: item.key, status: 'failed' }));
      } });
    expect(result.stopped).toBe('budget');
    expect(result.items.every(item => item.outcome === 'not_checked' && item.reason === 'The money left for this night does not pay for another attempt.')).toBe(true);
    const events = world.durable.ledger.events();
    expect(events.some(event => ['item-error', 'repeated-error', 'crashed', 'shift-error'].includes(event.kind))).toBe(false);
    expect(events.filter(event => event.kind === 'poisoned')).toMatchObject([
      { data: { step: stage, starts: 1, reason: 'The budget for this night is used up' } },
    ]);
    for (const item of result.items) expect(failedJournals.get(item.key)).toEqual([]);
  } finally { await world.close(); }
});

it.each(['survey', 'canary', 'rank', 'rewrite'] as const)('recognizes settled-budget exhaustion from the ledger in %s', async stage => {
  const world = await nightWorld(await temporary());
  const ledger = world.durable.ledger;
  const exhaust = (): never => {
    const item = ledger.items('night')[0];
    if (!item) throw new Error('Missing budget fixture item');
    const budget = world.tools.config.maxUsdBudget * 1_000_000;
    const available = budget - ledger.spentMicros('night');
    ledger.reserve({ id: 'spent', item: item.key, source: 'omega', capMicros: available, budgetMicros: budget });
    ledger.settle('spent', available);
    ledger.reserve({ id: 'over-budget', item: item.key, source: 'omega', capMicros: budget, budgetMicros: budget });
    throw new Error('The ledger allowed spending over budget');
  };
  if (stage === 'survey') world.tools.changes.listChanges = exhaust;
  else if (stage === 'canary') world.tools.sonar.gate = exhaust;
  else if (stage === 'rank') world.tools.crew.rankChanges = exhaust;
  else {
    const writeSteps = world.steps.writeSteps;
    world.steps.writeSteps = (...args) => writeSteps(...args).map(step => step.id === 'rewrite' ? { ...step, run: exhaust } : step);
  }
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    expect(result.stopped).toBe('budget');
    expect(result.shift.ended).not.toBeNull();
    expect(result.items.every(item => item.outcome === 'not_checked' && item.reason === 'The money left for this night does not pay for another attempt.')).toBe(true);
    const events = ledger.events();
    expect(events.filter(event => event.kind === 'poisoned')).toHaveLength(1);
    expect(events.some(event => ['crashed', 'item-error', 'repeated-error', 'shift-error'].includes(event.kind))).toBe(false);
  } finally { await world.close(); }
});

it('waits for an active reservation to settle rather than ending the shift for budget', async () => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready', 'ready'] });
  world.tools.config = { ...world.tools.config, workers: 2, maxAttemptsPerChange: 4 };
  const writeSteps = world.steps.writeSteps;
  const reserved = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  let settled = false;
  world.steps.writeSteps = (context, attempt) => {
    const steps = writeSteps(context, attempt);
    if (context.change.name === world.changes[2]?.name) {
      expect(settled).toBe(true);
      return steps;
    }
    if (context.change.name === world.changes[0]?.name) {
      return steps.map(step => step.id !== 'rewrite' ? step : { ...step, run: async (prior, signal) => {
        await reserved.promise;
        const paid = takeTirionReservation(world.tools, context.item.key, 'first-call');
        world.durable.ledger.settle(paid.id, 17);
        return step.run(prior, signal);
      } });
    }
    const budget = world.tools.config.maxUsdBudget * 1_000_000;
    world.durable.ledger.reserve({ id: 'active', item: context.item.key, source: 'tirion',
      capMicros: budget - world.durable.ledger.spentMicros(context.shift.id), budgetMicros: budget });
    reserved.resolve(undefined);
    return steps.map(step => step.id !== 'rewrite' ? step : { ...step, run: async (prior, signal) => {
      await release.promise;
      world.durable.ledger.settle('active', 0);
      settled = true;
      return step.run(prior, signal);
    } });
  };
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, onProgress: state => {
      if (state.items[0]?.closed) setImmediate(() => { release.resolve(undefined); });
    } });
    expect(settled).toBe(true);
    expect(result.stopped).toBe('time');
    expect(result.items.map(item => item.outcome)).toEqual(['ready', 'ready', 'ready']);
    expect(world.durable.ledger.events(0, { kind: 'money-wait' }).map(event => event.message)).toEqual([
      'New changes wait until running work gives back its reserved money.',
    ]);
    expect(world.durable.ledger.events().some(event => ['poisoned', 'item-error', 'shift-error'].includes(event.kind))).toBe(false);
  } finally { await world.close(); }
});

it('stops before taking another item when less than one crew reservation remains', async () => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready'], onStep: (_name, step) => {
    if (step !== 'rewrite') return;
    const budget = world.tools.config.maxUsdBudget * 1_000_000;
    const ledger = world.durable.ledger;
    ledger.settleOpen('night');
    const available = budget - 1 - ledger.spentMicros('night');
    ledger.reserve({ id: 'almost-all', item: 'night/' + (world.changes[0]?.name ?? ''), source: 'tirion', capMicros: available, budgetMicros: budget });
    ledger.settle('almost-all', available);
  } });
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night' });
    expect(result.stopped).toBe('budget');
    expect(result.items.map(item => item.outcome)).toEqual(['ready', 'not_checked']);
  } finally { await world.close(); }
});

it('mixes one control after every two hard changes', () => {
  expect(mixControls(['a', 'b', 'c', 'd', 'e', 'f'], new Set(['a', 'c'])))
    .toEqual(['b', 'd', 'a', 'e', 'f', 'c']);
});

it('lets other changes run while a service is down', async () => {
  let first = true;
  const seen: string[] = [];
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready'], durationHours: 1, onStep: (name, step) => {
    if (step !== 'rewrite') return;
    seen.push(name);
    if (first) { first = false; throw new Unavailable('The model server is overloaded', 359000); }
  } });
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.items.every(item => item.outcome === 'ready')).toBe(true);
    expect(seen).toEqual([world.changes[0]?.name, world.changes[1]?.name, world.changes[0]?.name]);
  } finally { await world.close(); }
});

it('prevents ready when SonarQube accepts the canary and closes its pull request', async () => {
  const root = await temporary();
  const world = await nightWorld(root, { canary: 'OK' });
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.canary).toBe('not_rejected');
    expect(result.items[0]?.outcome).toBe('not_checked');
    expect(result.items[0]?.reason).toContain('canary');
    expect(await readFile(join(root, 'pulls.json'), 'utf8')).toBe('[]');
  } finally { await world.close(); }
});
