import { expect, it, vi } from 'vitest';
import { runShift } from '../src/pipeline/shift.js';
import { nightWorld } from './fixtures/night-world.js';
import { withDirectory } from './fixtures/repo.js';

it.each(['expired', 'closed'] as const)('finishes only the requested %s shift and retains the caller-owned lock', async state => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      await world.addItem('pinned');
      if (state === 'expired') world.advance(2 * 3_600_000);
      else world.durable.ledger.endShift('pinned');
      const onShift = vi.fn(), onProgress = vi.fn();
      const fetch = vi.spyOn(world.tools.workspace.hub, 'fetch');
      const sweep = vi.spyOn(world.tools.workspace, 'sweep');
      const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps,
        resumeShiftId: 'pinned', releaseLock: false, onShift, onProgress });
      expect(result.shift.id).toBe('pinned');
      expect(result.shift.ended).not.toBeNull();
      expect(onShift).toHaveBeenCalledWith(expect.objectContaining({ id: 'pinned' }), false);
      expect(onProgress).toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(sweep).toHaveBeenCalledTimes(state === 'expired' ? 1 : 0);
      expect(world.durable.ledger.database.prepare('SELECT COUNT(*) AS n FROM shift').get()?.n).toBe(1);
      world.durable.lock.assertHeld();
      if (state === 'expired') expect(result.items.every(item => item.closed !== null && item.outcome === 'not_checked')).toBe(true);
    } finally { await world.close(); }
  });
}, 90_000);
it('keeps the supplied planned end even when workspace cleanup takes time', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root, { scenarios: [] });
    try {
      const plannedEnd = new Date(world.clock.now().getTime() + 60_000).toISOString();
      world.tools.workspace.sweep = () => { world.advance(10_000); return Promise.resolve([]); };
      const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, plannedEnd });
      expect(result.shift.plannedEnd).toBe(plannedEnd);
      expect(world.clock.now().toISOString()).toBe(plannedEnd);
    } finally { await world.close(); }
  });
}, 90_000);

it('never falls back to a new shift when a pinned shift is missing', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      await expect(runShift({ ...world.tools, tools: world.tools, resumeShiftId: 'missing', releaseLock: false })).rejects.toThrow('Unknown shift');
      expect(world.durable.ledger.openShift('live')).toBeUndefined();
      world.durable.lock.assertHeld();
    } finally { await world.close(); }
  });
});
