import { expect, it, vi } from 'vitest';
import { GitHub, type GitHubOptions } from '../src/github/github.js';
import { closeChange } from '../src/pipeline/change.js';
import { closeAtEnd, closingWindow, guardClosure } from '../src/pipeline/finalize.js';
import { branchName } from '../src/pipeline/names.js';
import { contextFor } from '../src/pipeline/state.js';
import { probeAndRank } from '../src/pipeline/survey.js';
import { outcomeLine } from '../src/pipeline/texts.js';
import { nightWorld } from './fixtures/night-world.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { withDirectory } from './fixtures/repo.js';

it.each(['probe', 'guard'] as const)('records one atomic outcome for a failed %s closure', async path => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const change = world.changes[0];
      if (!change) throw new Error('Missing fixture change');
      const shift = world.durable.ledger.requireShift(item.shift);
      const run = async () => {
        if (path === 'probe') {
          vi.spyOn(world.tools.evidence, 'read').mockRejectedValue(new Error('Baseline unreadable'));
          await probeAndRank(world.tools, shift, 'survey', world.steps);
        } else await guardClosure(world.tools, item, () => Promise.reject(new Error('Closing step failed')));
      };
      await run();
      await run();
      const closed = world.durable.ledger.requireItem(item.key);
      expect(closed).toMatchObject({ outcome: 'not_checked' });
      expect(closed.reason).toContain(path === 'probe' ? 'Baseline unreadable' : 'Closing step failed');
      const events = world.durable.ledger.events(0, { item: item.key, kind: 'outcome' });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ level: 'INFO', data: { word: 'SKIPPED' },
        message: outcomeLine(change, { outcome: 'not_checked', sentence: closed.reason ?? '', blockedBy: [] }, false) });
    } finally { await world.close(); }
  });
});

it('does not give an internal item a target-change outcome when its closing step throws', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const change = await world.addItem();
      const item = world.durable.ledger.addItem({ shift: change.shift, name: 'rank-survey', title: 'Ranking', payload: null });
      await guardClosure(world.tools, item, () => Promise.reject(new Error('Closing step failed')));
      expect(world.durable.ledger.requireItem(item.key).outcome).toBe('not_checked');
      expect(world.durable.ledger.events(0, { item: item.key, kind: 'outcome' })).toEqual([]);
    } finally { await world.close(); }
  });
});

it.each([
  ['gave_up', 'MERGED'], ['tangled', 'MERGED'], ['not_checked', 'MERGED'],
  ['gave_up', 'CLOSED'], ['tangled', 'CLOSED'], ['not_checked', 'CLOSED'],
] as const)('keeps %s and mentions only a person merge when the stored request is %s', async (outcome, state) => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const facts = { ...readyFacts(), change: context.change };
      if (!facts.pull) throw new Error('Missing fixture pull');
      world.tools.github.openPullRequests = vi.fn().mockResolvedValue([]);
      world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...facts.pull, state });
      const close = vi.spyOn(world.tools.github, 'closePullRequest');
      const decision = { outcome, sentence: 'Original outcome.', blockedBy: [] };
      const sentence = decision.sentence + (state === 'MERGED' ? ` A person merged pull request #${String(facts.pull.number)} during the night.` : '');
      for (let replay = 0; replay < 2; replay++) {
        const result = await closeChange(context, facts, decision);
        expect(result.decision).toEqual({ ...decision, sentence });
      }
      const changed = await closeChange(context, facts, { outcome: 'ready', sentence: 'A different decision.', blockedBy: [] });
      expect(changed.decision).toEqual({ ...decision, sentence });
      expect(world.tools.github.pullRequest).toHaveBeenCalledExactlyOnceWith(facts.pull.number);
      expect(world.durable.ledger.requireItem(item.key)).toMatchObject({ outcome, reason: sentence });
      expect(world.durable.ledger.events(0, { item: item.key, kind: 'outcome' })).toHaveLength(1);
      expect(close).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
});

it.each(['MERGED', 'CLOSED'] as const)('reports the %s state seen inside the GitHub close operation', async state => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const facts = { ...readyFacts(), change: context.change };
      if (!facts.pull || !facts.final) throw new Error('Missing fixture pull');
      const pull = { ...facts.pull, headRefName: branchName(context.change.commit), headRefOid: facts.final };
      const runner = vi.fn<NonNullable<GitHubOptions['runner']>>(() => Promise.resolve({ exitCode: 0, signal: null,
        stdout: JSON.stringify({ ...pull, state }), stderr: '', timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 1 }));
      const github = new GitHub({ fork: world.tools.target.repo, redact: world.tools.redact, command: process.execPath, runner });
      world.tools.github.openPullRequests = vi.fn().mockResolvedValue([pull]);
      world.tools.github.closePullRequest = github.closePullRequest.bind(github);
      const decision = { outcome: 'not_checked' as const, sentence: 'Original outcome.', blockedBy: [] };
      await closeAtEnd(context, facts, decision, closingWindow(world.tools));
      expect(world.durable.ledger.requireItem(item.key)).toMatchObject({ outcome: decision.outcome,
        reason: decision.sentence + (state === 'MERGED' ? ` A person merged pull request #${String(pull.number)} during the night.` : '') });
      expect(runner).toHaveBeenCalledOnce();
      expect(runner.mock.calls[0]?.[0].args.slice(0, 3)).toEqual(['pr', 'view', String(pull.number)]);
    } finally { await world.close(); }
  });
});
