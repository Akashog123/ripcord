import { expect, it, vi } from 'vitest';
import { Unavailable } from '../src/durable/errors.js';
import { MissingAnalysis } from '../src/sonar/client.js';
import { undoChange } from '../src/pipeline/change.js';
import { prove } from '../src/pipeline/prove.js';
import { branchName } from '../src/pipeline/names.js';
import { json } from '../src/pipeline/state.js';
import type { Tools } from '../src/pipeline/tools.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { publishingItem, publishingSteps, testedCommit } from './fixtures/publishing-corrections.js';
import { step, withWorld, written, type World } from './fixtures/pipeline-world.js';

function pullFor(world: World, final: string) {
  return { number: 42, state: 'OPEN' as const, headRefOid: final, headRefName: branchName(world.context.change.commit),
    baseRefName: 'main', isCrossRepository: false, isDraft: false, url: 'https://github.com/test/repository/pull/42' };
}
async function sonarRun(world: World, input: Awaited<ReturnType<typeof written>>) {
  const pull = pullFor(world, testedCommit(input));
  const item = await publishingItem(world.context);
  return undoChange({ tools: world.tools, item, canary: 'rejected',
    steps: publishingSteps(input, (context, attempt, saved) => [
      { id: 'trace', run: () => json(readyFacts().trace) },
      { id: 'inspect', run: () => json(readyFacts().inspection) },
      { id: 'publish', run: () => json(pull) }, step(prove({ ...context, attempt, feedback: undefined }, saved), 'sonar'),
    ]) });
}

it.each(['permanent', 'temporary', 'reopened'] as const)('handles a closed request during the SonarQube wait: %s', async kind => {
  await withWorld(async world => {
    const input = await written(world), final = testedCommit(input), pull = pullFor(world, final);
    world.state.pulls = [pull];
    world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...pull, state: 'CLOSED' });
    if (kind !== 'reopened') world.tools.github.reopenPullRequest = vi.fn().mockRejectedValue(
      kind === 'temporary' ? new Unavailable('GitHub unavailable') : new Error('Head branch was deleted'));
    const result = await sonarRun(world, input);
    expect(world.tools.durable.ledger.events(0, { kind: 'crashed' })).toEqual([]);
    if (kind === 'temporary') {
      expect(result.status).toBe('postponed');
      expect(result.facts.unavailable).toBe('GitHub unavailable');
    } else {
      expect(result.decision?.outcome).toBe(kind === 'reopened' ? 'ready' : 'not_checked');
      if (kind === 'permanent') {
        expect(result.decision?.sentence).toBe('The pull request was closed and GitHub did not open it again.');
        expect(world.tools.github.reopenPullRequest).toHaveBeenCalledOnce();
        expect(world.tools.sonar.waitForPullRequest).not.toHaveBeenCalled();
      }
    }
  });
}, 90_000);

it.each(['gate', 'issues', 'last wait', 'real outage'] as const)('rechecks the pull before passing on a SonarQube failure: %s', async where => {
  await withWorld(async world => {
    const input = await written(world), final = testedCommit(input), pull = pullFor(world, final);
    let moved = false;
    world.tools.github.pullRequest = vi.fn().mockImplementation(() => Promise.resolve({ ...pull,
      headRefOid: moved ? world.context.base : final }));
    const fail = () => { moved = where !== 'real outage'; return Promise.reject(new Unavailable('SonarQube unavailable')); };
    if (where === 'last wait') {
      for (let index = 0; index < 2; index++) world.tools.durable.ledger.appendEvent({ shift: world.context.shift.id,
        item: world.context.item.key, kind: 'sonar-reanalysis-start', level: 'INFO', message: 'Requested',
        data: { scope: `prove-1:${final}` } });
      world.tools.sonar.waitForPullRequest = vi.fn().mockImplementation(() => { moved = true; return Promise.reject(new MissingAnalysis()); });
    } else if (where === 'issues') world.tools.sonar.issues = vi.fn().mockImplementation(fail);
    else world.tools.sonar.gate = vi.fn().mockImplementation(fail);
    const result = await sonarRun(world, input);
    if (where === 'real outage') {
      expect(result.status).toBe('postponed');
      expect(result.facts.unavailable).toBe('SonarQube unavailable');
    } else {
      expect(result.decision?.outcome).toBe('not_checked');
      expect(result.decision?.sentence).toBe('Not checked: a person changed the branch of pull request #42 during the night.');
    }
    expect(world.tools.durable.ledger.events(0, { kind: 'crashed' })).toEqual([]);
  });
}, 90_000);

it.each(['MERGED', 'CLOSED'] as const)('does not create a second request after a person leaves it %s during push', async state => {
  await withWorld(async world => {
    const input = await written(world), pull = pullFor(world, testedCommit(input));
    let pushed = false;
    world.tools.github.pullRequests = vi.fn().mockImplementation(() => Promise.resolve(pushed
      ? [{ ...pull, state, closedAt: new Date().toISOString(), comments: [] }] : []));
    world.tools.github.pushBranch = vi.fn().mockImplementation(() => { pushed = true; return Promise.resolve(); });
    const create = vi.fn();
    world.tools.github.ensurePullRequest = vi.fn<Tools['github']['ensurePullRequest']>(async options => {
      expect(options.beforeCreate).toBeTypeOf('function');
      await options.beforeCreate?.();
      create();
      return pull;
    });
    const item = await publishingItem(world.context);
    const result = await undoChange({ tools: world.tools, item, canary: 'rejected',
      steps: publishingSteps(input, (context, attempt, saved) => [step(prove({ ...context, attempt, feedback: undefined }, saved), 'publish')]) });
    expect(result.decision?.outcome).toBe('not_checked');
    expect(world.tools.github.pushBranch).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
  });
}, 90_000);
