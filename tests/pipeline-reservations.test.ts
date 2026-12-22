import { expect, it } from 'vitest';
import { withRecoveryNight } from './fixtures/pipeline-recovery.js';
import { beginAttemptReservation, budgetReason, crewReservation, meteredTools, takeTirionReservation, tirionReservation } from '../src/pipeline/meter.js';
import { runShift, WorkspaceBusy } from '../src/pipeline/shift.js';
import { knownFailure } from '../src/cli/night.js';
import { restoredBudget } from '../src/cli/night-start.js';
import { inFolder } from '../src/pipeline/step-support.js';
import { contextFor, value } from '../src/pipeline/state.js';
import { Verdict } from '../src/durable/index.js';

it('replenishes empty crew and Tirion pools without spending an attempt', async () => {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    const release = beginAttemptReservation(world.tools, item.key, 1);
    world.tools.crew.planUndo = () => Promise.reject(new Error('HTTP 401'));
    const metered = meteredTools(world.tools, item.key);
    try {
      for (let call = 0; call < 6; call++) {
        await expect(metered.crew.planUndo(value({}))).rejects.toThrow('HTTP 401');
        const slot = takeTirionReservation(world.tools, item.key, `extra-${String(call)}`);
        world.durable.ledger.settle(slot.id, 0);
      }
    } finally { release(); }
    expect(await world.durable.journal.list({ taskId: item.key, status: 'failed' })).toEqual([]);
    expect(world.durable.ledger.spentMicros('night')).toBe(0);
  });
});
it('conservatively settles claimed credit after its settlement failed', async () => {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    const release = beginAttemptReservation(world.tools, item.key, 1);
    const slot = takeTirionReservation(world.tools, item.key, 'unused');
    release();
    expect(world.durable.ledger.reservations(item.key, slot.id)[0]?.settled).toBe(slot.cap);
  });
});
it('does not let folder cleanup replace work or its verdict', async () => {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    const context = await contextFor(item, world.tools);
    world.tools.hub.close = () => Promise.reject(new Error('Folder busy'));
    await expect(inFolder(context, context.base, 'result', () => Promise.resolve(17))).resolves.toBe(17);
    const verdict = new Verdict('Wrong files');
    await expect(inFolder(context, context.base, 'verdict', () => Promise.reject(verdict))).rejects.toBe(verdict);
    expect(world.durable.ledger.events(0, { kind: 'folder-retained' })).toHaveLength(2);
  });
});
it('caps calls and starts one-worker one-attempt work after a paid ranking', async () => {
  await withRecoveryNight(async world => {
    world.tools.config = { ...world.tools.config, workers: 1, maxAttemptsPerChange: 1 };
    let spend = 0;
    const rank = world.tools.crew.rankChanges.bind(world.tools.crew);
    world.tools.crew.spentMicros = () => spend;
    world.tools.crew.spent = () => ({ microDollars: spend, unknownCalls: 0 });
    world.tools.crew.rankChanges = (...args) => { spend += 17_000; return rank(...args); };
    expect(crewReservation(world.tools)).toBeLessThanOrEqual(250_000);
    expect(tirionReservation(world.tools)).toBeLessThanOrEqual(1_500_000);
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.items.every(item => item.outcome === 'ready')).toBe(true);
  }, { scenarios: ['ready'] });
});
it('uses at least 85 percent of a default budget for full paid attempts', async () => {
  await withRecoveryNight(async world => {
    const item = await world.addItem();
    world.tools.config = { ...world.tools.config, workers: 2, maxAttemptsPerChange: 3 };
    for (let attempt = 1; attempt <= 4; attempt++) {
      const release = beginAttemptReservation(world.tools, item.key, attempt);
      for (const slot of world.durable.ledger.reservations(item.key, '')) {
        if (slot.settled === null) world.durable.ledger.settle(slot.id, slot.reserved);
      }
      release();
    }
    expect(world.durable.ledger.spentMicros('night')).toBeGreaterThanOrEqual(12_750_000);
    expect(budgetReason(world.tools, 'night')).toBe('$2.00 of $15.00 is free. The money left for this night does not pay for another attempt.');
  });
});
it('subtracts open reservations and explains money returned at the end', async () => {
  await withRecoveryNight(async world => {
    world.tools.config = { ...world.tools.config, maxUsdBudget: 110 };
    const item = await world.addItem();
    const ledger = world.durable.ledger;
    ledger.reserve({ id: 'paid', item: item.key, source: 'tirion', capMicros: 103_900_000, budgetMicros: 110_000_000 });
    ledger.settle('paid', 103_900_000);
    ledger.reserve({ id: 'running', item: item.key, source: 'tirion', capMicros: 3_000_000, budgetMicros: 110_000_000 });
    expect(budgetReason(world.tools, 'night')).toBe('$3.10 of $110.00 is free. The money left for this night does not pay for another attempt.');
    ledger.settle('running', 0);
    expect(budgetReason(world.tools, 'night')).toBe('$6.10 of $110.00 was not used: it did not cover another attempt while the last ones were running.');
  });
});
it('stores the original budget before program-start exists', async () => {
  await withRecoveryNight(async world => {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    const changed = { ...world.tools.config, maxUsdBudget: 999 };
    expect(restoredBudget(changed, world.durable.ledger, result.shift.id).maxUsdBudget).toBe(15);
    expect(world.durable.ledger.events(0, { kind: 'shift-started' })).toHaveLength(1);
  }, { scenarios: [] });
});
it('exports a typed workspace-busy startup failure', async () => {
  await withRecoveryNight(async world => {
    world.tools.endProcessesUnder = () => Promise.resolve({ ended: [], survived: [123], foreign: [] });
    const failure = await runShift({ ...world.tools, tools: world.tools, releaseLock: false }).then(() => undefined, (error: unknown) => error);
    expect(failure).toBeInstanceOf(WorkspaceBusy);
    expect(knownFailure(failure)?.exitCode).toBe(3);
  });
});
