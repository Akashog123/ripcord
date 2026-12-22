import { expect, it, vi } from 'vitest';
import { MissingAnalysis } from '../src/sonar/client.js';
import { prove } from '../src/pipeline/prove.js';
import { undoChange } from '../src/pipeline/change.js';
import { branchName } from '../src/pipeline/names.js';
import { waitForAnalysis } from '../src/pipeline/sonar-analysis.js';
import { evidenceName, json } from '../src/pipeline/state.js';
import { publishingItem, publishingSteps, testedCommit } from './fixtures/publishing-corrections.js';
import type { ChangeResult } from '../src/pipeline/change.js';
import type { World } from './fixtures/pipeline-world.js';
import { step, withWorld, written } from './fixtures/pipeline-world.js';

function expectStoppedAttempt(world: World, result: ChangeResult, final: string): void {
  expect(result.status).toBe('closed');
  expect(result.decision?.outcome).toBe('not_checked');
  expect(result.facts.undo).toEqual({ state: 'conflict', commit: null, documents: [],
    conflicts: { source: world.context.change.files.source, tests: [], other: [] } });
  expect(result.facts.final).toBe(final);
  expect(result.facts.attempts).toMatchObject([{ number: 1, result: 'stopped', final, rewrite: { words: 'Undo.' } }]);
  expect(result.facts.attempts).toHaveLength(1);
  expect(result.facts.witness).toMatchObject({ verdict: 'exact', noticedCount: 2 });
  const reservations = world.tools.durable.ledger.reservations(world.context.item.key, '');
  expect(reservations).toHaveLength(5);
  expect(reservations.map(reservation => reservation.settled)).toEqual([0, 0, 0, 0, 0]);
}

it.each(['MERGED', 'CLOSED'] as const)('does not push or create another request after a person left it %s', async state => {
  await withWorld(async world => {
    const input = await written(world);
    const pull = { number: 42, state, headRefOid: world.context.base,
      headRefName: branchName(world.context.change.commit), baseRefName: 'main', isCrossRepository: false,
      isDraft: false, url: 'https://github.com/test/repository/pull/42', closedAt: new Date().toISOString(), comments: [] };
    world.tools.github.pullRequests = vi.fn().mockResolvedValue([pull]);
    const item = await publishingItem(world.context);
    const result = await undoChange({ tools: world.tools, item, canary: 'rejected',
      steps: publishingSteps(input, (context, attempt, saved) => [step(prove({ ...context, attempt, feedback: undefined }, saved), 'publish')]),
    });
    expectStoppedAttempt(world, result, testedCommit(input));
    expect(await world.tools.evidence.read(evidenceName(item.shift, item.name, 'facts'))).toMatchObject({ final: testedCommit(input) });
    expect(result.decision?.sentence).toBe(`Not checked: a person ${state === 'MERGED' ? 'merged' : 'closed'} pull request #42 during the night.`);
    expect(world.tools.github.pushBranch).not.toHaveBeenCalled();
    expect(world.tools.github.ensurePullRequest).not.toHaveBeenCalled();
    expect(world.tools.durable.ledger.events(0, { kind: 'crashed' })).toEqual([]);
  });
}, 90_000);

it.each(['contained', 'not contained', 'missing'] as const)('describes an earlier merge whose commit is %s in the base', async containment => {
  await withWorld(async world => {
    const input = await written(world);
    const outside = containment === 'not contained'
      ? await world.repo.commit('Merge after the pinned base', { 'later.txt': 'Later work' }) : 'f'.repeat(40);
    const merge = containment === 'contained' ? world.context.base : outside;
    const pull = { number: 42, state: 'MERGED', headRefOid: world.context.base,
      headRefName: branchName(world.context.change.commit), baseRefName: 'main', isCrossRepository: false,
      isDraft: false, url: 'https://github.com/test/repository/pull/42', mergeCommit: { oid: merge },
      closedAt: new Date(Date.parse(world.context.shift.started) - 1000).toISOString(), comments: [] };
    world.tools.github.pullRequests = vi.fn().mockResolvedValue([pull]);
    const item = await publishingItem(world.context);
    const result = await undoChange({ tools: world.tools, item, canary: 'rejected',
      steps: publishingSteps(input, (context, attempt, saved) => [step(prove({ ...context, attempt, feedback: undefined }, saved), 'publish')]),
    });
    expectStoppedAttempt(world, result, testedCommit(input));
    expect(result.status).toBe('closed');
    expect(result.decision?.sentence).toBe(containment === 'contained'
      ? 'Not checked: a person merged pull request #42 earlier, so this change is already rolled back.'
      : 'Not checked: a person merged pull request #42 during the night.');
    expect(world.tools.github.pushBranch).not.toHaveBeenCalled();
    expect(world.tools.github.ensurePullRequest).not.toHaveBeenCalled();
    expect(world.tools.durable.ledger.events(0, { kind: 'crashed' })).toEqual([]);
    expect(await world.tools.durable.journal.list({ taskId: item.key, status: 'failed' })).toEqual([]);
  });
}, 90_000);

it.each(['MERGED', 'moved'] as const)('reports %s during analysis without crashing five times', async state => {
  await withWorld(async world => {
    const input = await written(world);
    const final = testedCommit(input);
    const pull = { number: 42, state: 'OPEN' as const, headRefOid: final,
      headRefName: branchName(world.context.change.commit), baseRefName: 'main', isCrossRepository: false,
      isDraft: false, url: 'https://github.com/test/repository/pull/42' };
    let changed = false;
    world.tools.github.pullRequest = vi.fn().mockImplementation(() => Promise.resolve(changed
      ? { ...pull, state: state === 'MERGED' ? 'MERGED' : 'OPEN', headRefOid: state === 'moved' ? world.context.base : final } : pull));
    world.tools.sonar.waitForPullRequest = vi.fn().mockImplementation(() => { changed = true; return Promise.resolve(); });
    world.state.pulls = [pull];
    const item = await publishingItem(world.context);
    const result = await undoChange({ tools: world.tools, item, canary: 'rejected',
      steps: publishingSteps(input, (context, attempt, saved) => [
        { id: 'publish', run: () => json(pull) }, step(prove({ ...context, attempt, feedback: undefined }, saved), 'sonar'),
      ]),
    });
    expectStoppedAttempt(world, result, final);
    expect(result.facts.pull).toEqual(pull);
    expect(world.tools.github.pullRequest).toHaveBeenCalledTimes(2);
    expect(world.tools.github.pullRequest).toHaveBeenNthCalledWith(2, 42);
    expect(world.tools.sonar.waitForPullRequest).toHaveBeenCalledOnce();
    expect(world.tools.sonar.waitForPullRequest).toHaveBeenCalledWith(expect.objectContaining({ number: 42, commit: final, timeoutMs: 180_000 }));
    expect(result.decision?.sentence).toBe(`Not checked: a person ${state === 'MERGED' ? 'merged' : 'changed the branch of'} pull request #42 during the night.`);
    expect(world.tools.github.reopenPullRequest).toHaveBeenCalledTimes(1);
    expect(world.tools.durable.ledger.events(0, { kind: 'crashed' })).toEqual([]);
    expect(await world.tools.durable.journal.list({ taskId: world.context.item.key, status: 'failed' })).toEqual([]);
  });
}, 90_000);

it.each(['earlier night', 'closing comment', 'reanalysis record'] as const)('allows a request closed by Ripcord: %s', async kind => {
  await withWorld(async world => {
    const input = await written(world);
    const closedAt = kind === 'earlier night' ? new Date(Date.parse(world.context.shift.started) - 1000).toISOString()
      : new Date(Date.now() + 1000).toISOString();
    const pull = { number: 42, state: 'CLOSED', headRefOid: world.context.base, headRefName: branchName(world.context.change.commit),
      baseRefName: 'main', isCrossRepository: false, isDraft: false, url: 'https://github.com/test/repository/pull/42', closedAt,
      comments: kind === 'closing comment' ? [{ body: 'Ripcord closed this: Not checked.', createdAt: closedAt }] : [] };
    world.tools.github.pullRequests = vi.fn().mockResolvedValue([pull]);
    if (kind === 'reanalysis record') world.tools.durable.ledger.appendEvent({ shift: world.context.shift.id, item: world.context.item.key,
      kind: 'sonar-reanalysis-start', level: 'INFO', message: 'Reanalysis', data: { number: 42 } });
    await step(prove(world.context, input), 'publish').run({ suite: { noticed: [], noticedCount: 0 } });
    expect(world.tools.github.pushBranch).toHaveBeenCalledOnce();
  });
}, 90_000);

it.each(['before wait', 'reanalysis race'] as const)('recognizes a person merging at %s', async when => {
  await withWorld(async world => {
    const commit = world.context.base;
    const pull = { number: 42, state: 'OPEN', headRefOid: commit, headRefName: branchName(world.context.change.commit),
      baseRefName: 'main', isCrossRepository: false, isDraft: false, url: 'https://github.com/test/repository/pull/42' };
    let merged = when === 'before wait';
    world.tools.github.pullRequest = vi.fn().mockImplementation(() => Promise.resolve({ ...pull, state: merged ? 'MERGED' : 'OPEN' }));
    world.tools.sonar.waitForPullRequest = vi.fn().mockRejectedValue(new MissingAnalysis());
    world.tools.github.reanalyse = vi.fn().mockImplementation(() => { merged = true; throw new Error('Cannot reanalyse a merged pull request'); });
    await expect(waitForAnalysis({ tools: world.tools, shift: world.context.shift.id, item: world.context.item.key,
      scope: 'test', number: 42, commit, label: 'Test' })).rejects.toThrow('Not checked: a person merged pull request #42 during the night.');
    expect(world.tools.github.reopenPullRequest).toHaveBeenCalledTimes(when === 'before wait' ? 0 : 1);
  });
}, 90_000);
