import { expect, it, vi } from 'vitest';
import { Unavailable, Verdict } from '../src/durable/index.js';
import { closeChange, mergeWasSeen } from '../src/pipeline/change.js';
import { branchName, keptName } from '../src/pipeline/names.js';
import { contextFor, factsFor, json } from '../src/pipeline/state.js';
import { nightWorld } from './fixtures/night-world.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { withDirectory } from './fixtures/repo.js';

const flawDecision = { outcome: 'brings_back' as const, sentence: 'Do not undo: a known flaw comes back.', blockedBy: [] };

const cases = (['CLOSED', 'MERGED'] as const).flatMap(state =>
  [false, true].flatMap(earlier => [false, true].flatMap(race =>
    (['brings_back', 'unwitnessed'] as const).map(outcome => ({ state, earlier, race, outcome })))));

async function storeClosure(root: string, input: typeof cases[number]) {
  const { state, earlier, race, outcome } = input;
  const world = await nightWorld(root);
  try {
    const item = await world.addItem();
    const context = await contextFor(item, world.tools);
    const original = readyFacts();
    if (!original.pull) throw new Error('Missing fixture pull');
    const pull = { ...original.pull, headRefName: branchName(context.change.commit) };
    if (earlier) {
      await world.durable.runSteps({ item: item.key, epoch: 'prove-1', steps: [
        { id: 'publish', run: () => json(pull) },
        { id: 'sonar', run: () => { throw new Verdict({ reason: 'Known flaw found' }); } },
      ] });
      await world.durable.runSteps({ item: item.key, epoch: 'write-2', steps: [
        { id: 'rewrite', run: () => { throw new Verdict({ reason: 'Rewrite failed' }); } },
      ] });
    }
    const facts = earlier ? await factsFor(context, 'rejected') : { ...original, pull, change: context.change };
    if (earlier) {
      expect(facts.pull).toBeNull();
      expect(facts.final).toBeNull();
      await world.tools.hub.keep(keptName(item.shift, context.change.commit, 'final', 1), pull.headRefOid);
    }
    world.tools.github.openPullRequests = vi.fn().mockResolvedValue(race ? [pull] : []);
    world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...pull, state });
    const close = vi.spyOn(world.tools.github, 'closePullRequest');
    const reopen = vi.spyOn(world.tools.github, 'reopenPullRequest');
    const create = vi.fn();
    world.tools.github.ensurePullRequest = vi.fn<typeof world.tools.github.ensurePullRequest>(async options => {
      await options.beforeCreate?.();
      create();
      return pull;
    });
    const decision = { outcome, sentence: outcome === 'brings_back' ? 'Do not undo: a known flaw comes back.' : 'No test notices.',
      blockedBy: [{ commit: 'e'.repeat(40), title: 'Known flaw', pr: 7 }] };
    const action = state === 'MERGED' ? 'merged' : 'closed';
    const sentence = outcome === 'brings_back' ? `${decision.sentence} A person ${action} pull request #42 during the night.`
      : `Not checked: a person ${action} pull request #42 during the night.`;
    const expected = outcome === 'brings_back' ? { ...decision, sentence }
      : { outcome: 'not_checked' as const, sentence, blockedBy: [] };
    const result = await closeChange(context, facts, decision);
    expect(result.decision).toEqual(expected);
    if (!result.decision) throw new Error('Missing closing decision');
    expect(mergeWasSeen(result.decision)).toBe(state === 'MERGED');
    expect(world.tools.github.pullRequest).toHaveBeenCalledExactlyOnceWith(42);
    expect(world.tools.github.ensurePullRequest).toHaveBeenCalledTimes(race ? 1 : 0);
    expect(close).not.toHaveBeenCalled();
    expect(reopen).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(world.durable.ledger.requireItem(item.key)).toMatchObject({ outcome: expected.outcome, reason: sentence });
    expect(world.durable.ledger.events(0, { item: item.key, kind: 'outcome' })).toHaveLength(1);
    return { key: item.key, facts, expected };
  } finally { await world.close(); }
}

it.each(cases)('retains the checked flaw warning only for brings_back: $outcome, $state, earlier=$earlier, beforeCreate=$race', async input => {
  await withDirectory(async root => {
    const { key, facts, expected } = await storeClosure(root, input);
    const restarted = await nightWorld(root);
    try {
      const item = restarted.durable.ledger.requireItem(key);
      const context = await contextFor(item, restarted.tools);
      const open = vi.spyOn(restarted.tools.github, 'openPullRequests');
      const ensure = vi.spyOn(restarted.tools.github, 'ensurePullRequest');
      const close = vi.spyOn(restarted.tools.github, 'closePullRequest');
      const write = vi.spyOn(restarted.tools.evidence, 'write');
      const result = await closeChange(context, facts, expected);
      expect(result.decision).toEqual(expected);
      expect(restarted.durable.ledger.requireItem(key)).toMatchObject({ outcome: expected.outcome, reason: expected.sentence });
      expect(restarted.durable.ledger.events(0, { item: key, kind: 'outcome' })).toHaveLength(1);
      expect(open).not.toHaveBeenCalled();
      expect(ensure).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    } finally { await restarted.close(); }
  });
});

it.each(['CLOSED', 'MERGED'] as const)('replays the stored flaw decision after a restart before item closure: %s', async state => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    const item = await world.addItem();
    const facts = { ...readyFacts() };
    const sentence = `${flawDecision.sentence} A person ${state === 'MERGED' ? 'merged' : 'closed'} pull request #42 during the night.`;
    try {
      const context = await contextFor(item, world.tools);
      facts.change = context.change;
      if (!facts.pull) throw new Error('Missing fixture pull');
      world.tools.github.openPullRequests = vi.fn().mockResolvedValue([]);
      world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...facts.pull, state });
      vi.spyOn(world.durable.ledger, 'closeItem').mockImplementationOnce(() => { throw new Unavailable('Interrupted before item closure'); });
      const result = await closeChange(context, facts, flawDecision);
      expect(result.status).toBe('postponed');
      expect(world.durable.ledger.requireItem(item.key).closed).toBeNull();
      const records = await world.durable.journal.list({ taskId: item.key });
      expect(records.find(row => row.stepId === 'pull')).toMatchObject({ status: 'succeeded', result: { ...flawDecision, sentence } });
      expect(world.durable.ledger.events(0, { item: item.key, kind: 'outcome' })).toHaveLength(0);
    } finally { await world.close(); }
    const restarted = await nightWorld(root);
    try {
      restarted.advance(3_600_000);
      const context = await contextFor(restarted.durable.ledger.requireItem(item.key), restarted.tools);
      const open = vi.spyOn(restarted.tools.github, 'openPullRequests');
      const ensure = vi.spyOn(restarted.tools.github, 'ensurePullRequest');
      const write = vi.spyOn(restarted.tools.evidence, 'write');
      const result = await closeChange(context, facts, flawDecision);
      expect(result.decision).toEqual({ ...flawDecision, sentence });
      expect(restarted.durable.ledger.requireItem(item.key)).toMatchObject({ outcome: 'brings_back', reason: sentence });
      expect(restarted.durable.ledger.events(0, { item: item.key, kind: 'outcome' })).toHaveLength(1);
      expect(open).not.toHaveBeenCalled();
      expect(ensure).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
    } finally { await restarted.close(); }
  });
});
