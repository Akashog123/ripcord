import { expect, it, vi } from 'vitest';
import { identifiedSteps } from '../src/cli/night-steps.js';
import { Unavailable, BudgetExceeded } from '../src/durable/index.js';
import type { Steps } from '../src/pipeline/steps.js';
import { withWorld } from './fixtures/pipeline-world.js';

it('records the service actually called, not one inferred from the step name or error sentence', async () => {
  await withWorld(async ({ tools, context }) => {
    const error = new Unavailable('GitHub and Models words are not service evidence');
    vi.spyOn(tools.sonar, 'gate').mockRejectedValue(error);
    const source: Steps = { probeSteps: input => [{ id: 'rewrite', run: async () => {
      await input.tools.sonar.gate({ number: 7, commit: 'a'.repeat(40) }); return null;
    } }], writeSteps: () => [], proveSteps: () => [] };
    const step = identifiedSteps(source).probeSteps(context)[0];
    if (!step) throw new Error('Missing annotated step');
    await expect(step.run({})).rejects.toBe(error);
    expect(tools.durable.ledger.events().filter(event => event.kind === 'unavailable')).toMatchObject([
      { item: context.item.key, data: { epoch: 'probe', step: 'rewrite', service: 'SonarQube' } },
    ]);
  });
}, 90_000);
it.each([new Error('Unexpected failure'), new BudgetExceeded()])('preserves non-outage failures without recording unavailability: %s', async error => {
  await withWorld(async ({ tools, context }) => {
    const source: Steps = { probeSteps: () => [{ id: 'revert', run: () => { throw error; } }], writeSteps: () => [], proveSteps: () => [] };
    const step = identifiedSteps(source).probeSteps(context)[0];
    if (!step) throw new Error('Missing annotated step');
    await expect(step.run({})).rejects.toBe(error);
    expect(tools.durable.ledger.events().filter(event => event.kind === 'unavailable')).toEqual([]);
  });
}, 90_000);
