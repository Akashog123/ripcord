import assert from 'node:assert/strict';
import { Unavailable } from '../../src/durable/index.js';
import { checkCanary } from '../../src/pipeline/canary.js';
import { factsFor, json } from '../../src/pipeline/state.js';
import { reanalysisCount } from '../../src/pipeline/sonar-analysis.js';
import { cardSections } from '../../src/report/card.js';
import { plainText } from '../../src/report/presentation.js';
import { renderHtml, renderMarkdown } from '../../src/report/index.js';
import { finalCommit, baseCommit } from './pipeline-data.js';
import { fullNight } from './report-night.js';
import { reanalysisGitHub, withReanalysisWorld } from './sonar-reanalysis-world.js';

async function skippedOnce(stale: boolean): Promise<void> {
  await withReanalysisWorld(async world => {
    world.analysed.commit = stale ? baseCommit : null;
    world.github.state.afterReopen = () => { world.analysed.commit = finalCommit; };
    const result = await world.run();
    assert.equal((result as { gate: { status: string } }).gate.status, 'OK');
    assert.deepEqual(world.timeouts, [180_000, 300_000]);
    assert.deepEqual(world.github.state.mutations, ['close', 'reopen']);
    assert.equal(world.analysed.measures, 2);
    const events = world.tools.durable.ledger.events(0, { item: world.context.item.key, kind: 'sonar-reanalysis' });
    assert.equal(events.length, 1);
    assert.equal(events[0]?.message, '#7381 attempt 1: SonarQube has no result for this commit, so the pull request was closed and reopened to ask again.');
    assert.deepEqual(events[0].data, { word: 'WAIT', scope: `prove-1:${finalCommit}`, commit: finalCommit, number: 42 });
    assert.equal((await factsFor(world.context, 'rejected')).sonarReanalyses, 1);
  });
}
async function skippedAlways(): Promise<void> {
  await withReanalysisWorld(async world => {
    const result = await world.tools.durable.runSteps({ item: world.context.item.key, epoch: 'prove-1',
      steps: [{ id: 'sonar', run: async () => json(await world.run()) }] });
    assert.equal(result.status, 'unavailable');
    assert.deepEqual(world.timeouts, [180_000, 300_000, 300_000]);
    assert.deepEqual(world.github.state.mutations, ['close', 'reopen', 'close', 'reopen']);
    assert.equal(world.github.state.pull.state, 'OPEN');
    const rows = await world.tools.durable.journal.list({ taskId: world.context.item.key });
    assert.ok(rows.every(row => row.stepId !== 'sonar' || row.status !== 'succeeded'));
    assert.equal((await factsFor(world.context, 'rejected')).gate, null);
    assert.equal(reanalysisCount(world.tools, world.context.item.key), 2);
    await assert.rejects(world.run(), Unavailable);
    assert.equal(world.github.state.mutations.length, 4);
  });
}
async function killedAfterClose(): Promise<void> {
  await withReanalysisWorld(async world => {
    world.github.state.killed = true;
    world.github.state.afterReopen = () => { world.analysed.commit = finalCommit; };
    await assert.rejects(world.run(), /Killed after close/u);
    assert.equal(world.github.state.pull.state, 'CLOSED');
    await world.run();
    assert.deepEqual(world.github.state.mutations, ['close', 'reopen']);
    assert.equal(world.github.state.pull.state, 'OPEN');
    assert.equal(reanalysisCount(world.tools, world.context.item.key), 1);
  });
}
async function refusesChangedRequest(): Promise<void> {
  for (const mode of ['head', 'merged'] as const) {
    const { github, state } = reanalysisGitHub();
    if (mode === 'head') state.pull.headRefOid = baseCommit;
    else state.pull.state = 'MERGED';
    await assert.rejects(github.reanalyse(42, finalCommit), /head does not match|merged/u);
    await assert.rejects(github.reopenPullRequest(42, finalCommit), /head does not match|merged/u);
    assert.deepEqual(state.mutations, []);
  }
}
async function canarySkipped(): Promise<void> {
  await withReanalysisWorld(async world => {
    world.tools.github.ensurePullRequest = input => {
      world.github.state.pull = { ...world.github.state.pull, state: 'OPEN', headRefOid: input.head, headRefName: input.branch };
      return Promise.resolve({ ...world.github.state.pull, state: 'OPEN' });
    };
    world.analysed.gate = 'ERROR';
    world.github.state.afterReopen = () => { world.analysed.commit = finalCommit; };
    assert.equal(await checkCanary(world.tools, world.context.shift, baseCommit), 'rejected');
    assert.deepEqual(world.timeouts, [180_000, 300_000]);
    assert.deepEqual(world.github.state.mutations, ['close', 'reopen', 'close']);
    const rows = await world.tools.durable.journal.list({ taskId: `${world.context.shift.id}/canary`, status: 'succeeded' });
    assert.ok(rows.some(row => row.stepId === 'gate' && (row.result as { reanalyses: number }).reanalyses === 1));
  });
}
async function pendingIsNotSkipped(): Promise<void> {
  await withReanalysisWorld(async world => {
    world.analysed.commit = finalCommit;
    world.analysed.gate = 'NONE';
    await assert.rejects(world.run(), Unavailable);
    assert.deepEqual(world.timeouts, [180_000]);
    assert.deepEqual(world.github.state.mutations, []);
  });
}
async function lateGitHubView(): Promise<void> {
  const { github, state, waits } = reanalysisGitHub();
  state.late = 4;
  const pull = await github.reanalyse(42, finalCommit);
  assert.equal(pull.state, 'OPEN');
  assert.equal(pull.headRefOid, finalCommit);
  assert.deepEqual(waits, [2000, 4000, 8000, 16_000]);
}
function technicalDetails(): Promise<void> {
  const facts = fullNight();
  const card = facts.cards[0];
  assert.ok(card);
  for (const [count, word] of [[1, 'once'], [2, 'twice']] as const) {
    card.sonarReanalyses = count;
    const sections = cardSections(card, facts);
    const sentence = `SonarQube was asked again ${word}.`;
    assert.ok(sections.technical.some(line => plainText(line) === sentence));
    assert.ok(!sections.answer.some(line => plainText(line).includes('asked again')));
    assert.ok(renderMarkdown(facts).includes(sentence));
    assert.ok(renderHtml(facts).includes(sentence));
  }
  return Promise.resolve();
}
export const reanalysisCases: [string, () => Promise<void>][] = [
  ['asks again after an absent analysis and then uses the exact commit', () => skippedOnce(false)],
  ['ignores the old green gate and asks again for the new commit', () => skippedOnce(true)],
  ['stops after two repeats without storing a gate and leaves the pull open', skippedAlways],
  ['recovers a kill between closing and reopening without closing again', killedAfterClose],
  ['refuses another head and merged requests without mutations', refusesChangedRequest],
  ['recovers a skipped canary analysis', canarySkipped],
  ['does not call an unfinished NONE gate a skipped analysis', pendingIsNotSkipped],
  ['waits for the reopened GitHub view', lateGitHubView],
  ['shows repeated questions only in technical report details', technicalDetails],
];
