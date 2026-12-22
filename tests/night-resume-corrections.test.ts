import { expect, it, vi } from 'vitest';
import { BudgetExceeded, Unavailable } from '../src/durable/index.js';
import { undoChange } from '../src/pipeline/change.js';
import { FirstFetchDeadline, runShift } from '../src/pipeline/shift.js';
import { collectFacts } from '../src/report/collect.js';
import { knownFailure } from '../src/cli/night.js';
import { contextFor, factsFor } from '../src/pipeline/state.js';
import { finalCommit } from './fixtures/pipeline-data.js';
import { nightWorld } from './fixtures/night-world.js';
import { withDirectory } from './fixtures/repo.js';

it('keeps a verified rollback ready when a restart crosses the end before checking the stored canary', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const canary = world.durable.ledger.addItem({ shift: 'night', name: 'canary', title: 'Canary', payload: null });
      await world.durable.runSteps({ item: canary.key, epoch: 'canary', steps: [
        { id: 'gate', run: () => ({ result: 'rejected', gate: { status: 'ERROR', conditions: [], newLines: 1 } }) },
      ] });
      const checked = await undoChange({ tools: world.tools, item, steps: world.steps });
      expect(checked.status).toBe('postponed');
      expect(checked.facts.attempts.at(-1)?.result).toBe('passed');
      const stored = await factsFor(await contextFor(item, world.tools), 'unknown');
      expect(stored).toMatchObject({ status: 'verified', final: finalCommit, undo: { state: 'conflict' },
        witness: { verdict: 'exact', noticedCount: 2 }, pull: { number: 1, headRefOid: finalCommit } });
      expect(stored.attempts).toMatchObject([{ number: 1, result: 'passed', final: finalCommit }]);
      expect(stored.attempts).toHaveLength(1);
      const reservations = world.durable.ledger.reservations(item.key, '');
      expect(reservations).toHaveLength(5);
      expect(reservations.every(reservation => reservation.settled === 0)).toBe(true);
      const reopen = vi.spyOn(world.tools.github, 'reopenPullRequest');
      world.tools.hub.fetch = () => { world.advance(3_600_000); return Promise.reject(new Unavailable('Offline')); };
      const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
      expect(result.items[0]?.outcome).toBe('ready');
      expect(result.items[0]?.reason).not.toContain('never judged');
      expect(reopen).toHaveBeenCalledExactlyOnceWith(1, finalCommit);
    } finally { await world.close(); }
  });
});

it('replaces a postponed reservation reason when the night stops for its limit', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      world.durable.ledger.postpone(item.key, new Date(world.clock.now().getTime() + 3_600_000), 'Other work has reserved the rest of the budget');
      world.tools.hub.fetch = () => { throw new BudgetExceeded(); };
      const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
      expect(result.stopped).toBe('budget');
      expect(result.items[0]?.reason).toBe('Not checked: the money left for this night does not pay for another attempt.');
    } finally { await world.close(); }
  });
});

it('ends a first-fetch outage without creating a shift or returning a generic service failure', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      world.tools.hub.fetch = () => Promise.reject(new Unavailable('Origin is offline'));
      const operation = runShift({ ...world.tools, tools: world.tools, steps: world.steps });
      await expect(operation).rejects.toBeInstanceOf(FirstFetchDeadline);
      await expect(operation.catch((error: unknown) => knownFailure(error))).resolves.toMatchObject({ exitCode: 1,
        message: 'The night ended before GitHub could be reached. No change was checked; run npx ripcord start again.' });
      expect(world.durable.ledger.openShift('live')).toBeUndefined();
    } finally { await world.close(); }
  });
});

it.each([new SyntaxError('Empty evidence'), Object.assign(new Error('Unreadable'), { code: 'EACCES' })])(
  'keeps the other cards complete when one evidence file cannot be read: %s', async error => {
    await withDirectory(async root => {
      const world = await nightWorld(root, { scenarios: ['ready', 'ready'] });
      try {
        const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, shiftId: 'night', releaseLock: false });
        const first = result.items[0];
        if (!first) throw new Error('Missing first change');
        const read = world.tools.evidence.read.bind(world.tools.evidence);
        vi.spyOn(world.tools.evidence, 'read').mockImplementation(path => path.includes(`/${first.name}/`) ? Promise.reject(error) : read(path));
        const report = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
        expect(report.cards[0]?.sentence).toContain('Its evidence could not be read.');
        expect(report.cards[1]).toMatchObject({ outcome: 'ready', sonar: { gate: 'OK' }, noticedCount: 2 });
      } finally { await world.close(); }
    });
  },
);
