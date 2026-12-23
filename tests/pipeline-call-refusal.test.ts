import { OmegaSpendBudgetExceededError } from '@future-agi/omega-core';
import { expect, it, vi } from 'vitest';
import { attemptState } from '../src/durable/attempts.js';
import { undoChange } from '../src/pipeline/change.js';
import { runShift } from '../src/pipeline/shift.js';
import { withRecoveryNight } from './fixtures/pipeline-recovery.js';
import { inspectionInput, planInput } from './fixtures/crew-data.js';

const sentence = 'Not checked: One question to the crew would have cost more than its cap of $0.10.';
function refused(): OmegaSpendBudgetExceededError {
  return new OmegaSpendBudgetExceededError({ status: 'block', dimension: 'usd', limit: 0.1, projected: 1 });
}

it.each(['plan', 'inspect'] as const)('closes three unstarted %s calls without attempts, then waits with seven changes left', async operation => {
  await withRecoveryNight(async world => {
    const controller = new AbortController();
    const call = vi.fn(() => Promise.reject(refused()));
    if (operation === 'plan') world.tools.crew.planUndo = call;
    else world.tools.crew.inspectUndo = call;
    const write = world.steps.writeSteps, prove = world.steps.proveSteps;
    world.steps.writeSteps = (context, attempt) => write(context, attempt).map(step => step.id !== 'plan' || operation !== 'plan' ? step
      : { ...step, run: async () => { await context.tools.crew.planUndo(planInput); return null; } });
    world.steps.proveSteps = (context, attempt, prior) => prove(context, attempt, prior).map(step => step.id !== 'inspect' || operation !== 'inspect' ? step
      : { ...step, run: async () => { await context.tools.crew.inspectUndo(inspectionInput); return null; } });
    const sleep = world.clock.sleep;
    let waited = false;
    world.clock.sleep = (ms, signal) => {
      const waits = world.durable.ledger.events(0, { kind: 'repeated-error' });
      if (waits.length > 0) {
        waited = true;
        const changes = world.durable.ledger.items('night').filter(item => item.name.startsWith('c-'));
        expect(changes.filter(item => item.closed !== null)).toHaveLength(3);
        expect(changes.filter(item => item.closed === null)).toHaveLength(7);
        expect(waits[0]?.message).toContain('Waiting 2 min');
        controller.abort(new Error('Observed the error cooldown'));
      }
      return sleep(ms, signal);
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night', signal: controller.signal, releaseLock: false });
    expect(waited).toBe(true);
    expect(result.stopped).toBe('interrupted');
    expect(call).toHaveBeenCalledTimes(3);
    const refusedItems = world.durable.ledger.items('night').filter(item => item.reason === sentence);
    expect(refusedItems).toHaveLength(3);
    for (const item of refusedItems) {
      expect(item.outcome).toBe('not_checked');
      expect(await attemptState(world.durable.journal, item.key, 2)).toMatchObject({ next: 1, left: 2 });
      expect(world.durable.ledger.reservations(item.key, '').every(slot => slot.settled !== null)).toBe(true);
    }
    expect(world.durable.ledger.events(0, { kind: 'item-error' })).toHaveLength(3);
  }, { scenarios: Array.from({ length: 10 }, () => 'ready') });
});

it.each(['plan', 'inspect'] as const)('keeps a billed %s refusal as a verdict', async operation => {
  await withRecoveryNight(async world => {
    let spent = 0;
    world.tools.crew.spentMicros = () => spent;
    world.tools.crew.spent = () => ({ microDollars: spent, unknownCalls: 0 });
    const call = vi.fn(() => { spent++; return Promise.reject(refused()); });
    if (operation === 'plan') world.tools.crew.planUndo = call;
    else world.tools.crew.inspectUndo = call;
    const write = world.steps.writeSteps, prove = world.steps.proveSteps;
    world.steps.writeSteps = (context, attempt) => write(context, attempt).map(step => step.id !== 'plan' || operation !== 'plan' ? step
      : { ...step, run: async () => { await context.tools.crew.planUndo(planInput); return null; } });
    world.steps.proveSteps = (context, attempt, prior) => prove(context, attempt, prior).map(step => step.id !== 'inspect' || operation !== 'inspect' ? step
      : { ...step, run: async () => { await context.tools.crew.inspectUndo(inspectionInput); return null; } });
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('gave_up');
    expect(result.decision?.sentence).toContain('One question to the crew would have cost more than its cap of $0.10');
    expect(result.facts.attempts.every(attempt => attempt.why === 'One question to the crew would have cost more than its cap of $0.10')).toBe(true);
    expect(call).toHaveBeenCalledTimes(2);
    expect(await attemptState(world.durable.journal, item.key, 2)).toMatchObject({ next: 3, left: 0 });
    expect(world.durable.ledger.reservations(item.key, '').reduce((sum, slot) => sum + (slot.settled ?? 0), 0)).toBe(2);
  });
});
