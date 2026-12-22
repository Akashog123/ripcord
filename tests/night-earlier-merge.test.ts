import { expect, it, vi } from 'vitest';
import { Verdict } from '../src/durable/index.js';
import { closeChange } from '../src/pipeline/change.js';
import { closeAtEnd, closingWindow } from '../src/pipeline/finalize.js';
import { contextFor, factsFor, json } from '../src/pipeline/state.js';
import { nightWorld } from './fixtures/night-world.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { withDirectory } from './fixtures/repo.js';

it.each([false, true])('finds a merged request from an earlier published attempt, wrapped result: %s', async wrapped => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const pull = readyFacts().pull;
      if (!pull) throw new Error('Missing fixture pull');
      for (const attempt of [1, 10]) {
        const published = { ...pull, number: attempt === 10 ? 42 : 41 };
        await world.durable.runSteps({ item: item.key, epoch: `prove-${String(attempt)}`, steps: [
          { id: 'publish', run: () => json(wrapped ? { pull: published } : published) },
          { id: 'sonar', run: () => { throw new Verdict({ reason: 'SonarQube gate rejected the attempt' }); } },
        ] });
      }
      await world.durable.runSteps({ item: item.key, epoch: 'write-11', steps: [
        { id: 'rewrite', run: () => { throw new Verdict({ reason: 'Rewrite failed before publishing' }); } },
      ] });
      const facts = await factsFor(context, 'rejected');
      expect(facts.pull).toBeNull();
      expect(facts.final).toBeNull();
      world.tools.github.openPullRequests = vi.fn().mockResolvedValue([]);
      world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...pull, number: 42, state: 'MERGED' });
      const close = vi.spyOn(world.tools.github, 'closePullRequest');
      const result = await closeChange(context, facts, { outcome: 'gave_up', sentence: 'Gave up.', blockedBy: [] });
      expect(result.decision).toEqual({ outcome: 'gave_up', sentence: 'Gave up. A person merged pull request #42 during the night.', blockedBy: [] });
      expect(world.tools.github.pullRequest).toHaveBeenCalledExactlyOnceWith(42);
      expect(close).not.toHaveBeenCalled();
      expect(world.durable.ledger.requireItem(item.key)).toMatchObject({ outcome: 'gave_up', reason: result.decision?.sentence });
      expect(world.durable.ledger.events(0, { item: item.key, kind: 'outcome' })).toHaveLength(1);
    } finally { await world.close(); }
  });
});

it.each([
  ['normal', 'gave_up'], ['end', 'gave_up'], ['normal', 'unwitnessed'], ['end', 'unwitnessed'],
] as const)('does not claim a merged request may be open when evidence writing fails: %s, %s', async (path, outcome) => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const facts = { ...readyFacts(), change: context.change };
      if (!facts.pull) throw new Error('Missing fixture pull');
      world.tools.github.openPullRequests = vi.fn().mockResolvedValue([]);
      world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...facts.pull, state: 'MERGED' });
      vi.spyOn(world.tools.evidence, 'write').mockRejectedValue(new Error('disk full'));
      const decision = { outcome, sentence: 'Original outcome.', blockedBy: [] };
      if (path === 'normal') await closeChange(context, facts, decision);
      else await closeAtEnd(context, facts, decision, closingWindow(world.tools));
      const closed = world.durable.ledger.requireItem(item.key);
      expect(closed.outcome).toBe(outcome === 'unwitnessed' ? 'not_checked' : outcome);
      expect(closed.reason).toMatch(/a person merged pull request #42/iu);
      expect(closed.reason).toContain('disk full');
      expect(closed.reason).not.toContain('may still be open');
      const warnings = world.durable.ledger.events(0, { item: item.key, kind: 'closure-failed' });
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.message).toContain('disk full');
      expect(warnings[0]?.message).not.toContain('may still be open');
      const outcomes = world.durable.ledger.events(0, { item: item.key, kind: 'outcome' });
      expect(outcomes).toHaveLength(1);
      expect(outcomes[0]?.message).not.toContain('may still be open');
    } finally { await world.close(); }
  });
});
