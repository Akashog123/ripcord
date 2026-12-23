import assert from 'node:assert/strict';
import { Unavailable } from '../../src/durable/index.js';
import { decideOutcome } from '../../src/pipeline/outcome.js';
import { readyFacts, finalCommit } from './pipeline-data.js';
import { withReanalysisWorld } from './sonar-reanalysis-world.js';

async function updatingIsNotSkipped(): Promise<void> {
  await withReanalysisWorld(async world => {
    world.analysed.commit = finalCommit;
    world.tools.sonar.gate = () => Promise.reject(new Unavailable('SonarQube is still updating this analysis'));
    await assert.rejects(world.run(), /still updating/u);
    assert.deepEqual(world.github.state.mutations, []);
    assert.deepEqual(world.timeouts, [180_000]);
  });
}
async function outageIsNotSkipped(): Promise<void> {
  await withReanalysisWorld(async world => {
    world.tools.sonar.waitForPullRequest = () => Promise.reject(new Unavailable('SonarQube is unavailable'));
    await assert.rejects(world.run(), /unavailable/u);
    assert.deepEqual(world.github.state.mutations, []);
  });
}
async function readyNeedsOpenRequest(): Promise<void> {
  const facts = readyFacts();
  assert.equal(decideOutcome(facts).outcome, 'ready');
  assert.ok(facts.pull);
  Reflect.set(facts.pull, 'state', 'CLOSED');
  assert.notEqual(decideOutcome(facts).outcome, 'ready');
  await withReanalysisWorld(async world => {
    world.github.state.pull.state = 'CLOSED';
    world.github.state.afterReopen = () => { world.analysed.commit = finalCommit; };
    const result = await world.run() as { pull: { state: string; headRefOid: string } };
    assert.equal(result.pull.state, 'OPEN');
    assert.equal(result.pull.headRefOid, finalCommit);
    assert.deepEqual(world.github.state.mutations, ['reopen']);
  });
}
export const reanalysisBoundaryCases: [string, () => Promise<void>][] = [
  ['does not reanalyse an exact commit whose gate is still updating', updatingIsNotSkipped],
  ['does not treat a SonarQube service outage as a skipped analysis', outageIsNotSkipped],
  ['requires an open pull request for ready and repairs a closed one first', readyNeedsOpenRequest],
];
