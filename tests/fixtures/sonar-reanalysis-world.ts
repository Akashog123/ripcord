import assert from 'node:assert/strict';
import { GitHub, type PullRequest } from '../../src/github/github.js';
import type { ProcessResult } from '../../src/process/run-process.js';
import { SonarClient } from '../../src/sonar/client.js';
import { prove } from '../../src/pipeline/prove.js';
import { json } from '../../src/pipeline/state.js';
import type { AttemptContext, Tools } from '../../src/pipeline/tools.js';
import { withRecoveryNight } from './pipeline-recovery.js';
import { baseCommit, finalCommit, readyFacts, rewriteResult } from './pipeline-data.js';

type Viewed = Omit<PullRequest, 'state'> & { state: 'OPEN' | 'CLOSED' | 'MERGED' };
function output(data: unknown): ProcessResult {
  return { exitCode: 0, signal: null, stdout: JSON.stringify(data), stderr: '', timedOut: false,
    aborted: false, truncated: false, lingering: false, durationMs: 1 };
}
export function reanalysisGitHub() {
  const original = readyFacts().pull;
  assert.ok(original);
  const state: { pull: Viewed; mutations: string[]; killed: boolean; late: number; lag: number; afterReopen?: () => void } = {
    pull: { ...original }, mutations: [], killed: false, late: 0, lag: 0,
  };
  const waits: number[] = [];
  const github = new GitHub({ fork: 'test/repository', command: process.execPath, redact: text => text,
    sleep: ms => { waits.push(ms); return Promise.resolve(); }, runner: options => {
      const action = options.args[1];
      if (action === 'view') {
        if (state.killed && state.pull.state === 'CLOSED') { state.killed = false; throw new Error('Killed after close'); }
        const stale = state.lag-- > 0;
        return Promise.resolve(output(stale ? { ...state.pull, state: 'CLOSED' } : state.pull));
      }
      if (action === 'list') return Promise.resolve(output(state.pull.state === 'OPEN' ? [state.pull] : []));
      if (action === 'close' || action === 'reopen') {
        state.mutations.push(action);
        state.pull.state = action === 'close' ? 'CLOSED' : 'OPEN';
        if (action === 'reopen') { state.lag = state.late; state.afterReopen?.(); }
        return Promise.resolve(output({}));
      }
      throw new Error(`Unexpected GitHub command ${String(action)}`);
    } });
  return { github, state, waits };
}
export type ReanalysisWorld = {
  tools: Tools; context: AttemptContext; github: ReturnType<typeof reanalysisGitHub>;
  timeouts: number[]; analysed: { commit: string | null; gate: 'OK' | 'ERROR' | 'NONE'; measures: number };
  run(): Promise<unknown>;
};
export async function withReanalysisWorld(action: (world: ReanalysisWorld) => Promise<void>): Promise<void> {
  await withRecoveryNight(async night => {
    const { tools } = night;
    const shift = tools.durable.ledger.startShift({ id: 'analysis', mode: 'live', baseCommit,
      plannedEnd: new Date(tools.clock.now().getTime() + 7_200_000) });
    const change = readyFacts().change;
    const item = tools.durable.ledger.addItem({ shift: shift.id, name: change.name, title: change.title,
      payload: json({ change, base: baseCommit, baseline: 'analysis/change/baseline' }) });
    const context: AttemptContext = { tools, shift, item, change, base: baseCommit, attempt: 1, feedback: undefined,
      baseline: { files: [], checks: [], redChecks: [], knownRed: [], unstable: [], excluded: [] },
      prepared: await tools.workspace.prepare(baseCommit) };
    const github = reanalysisGitHub();
    tools.github = { ...tools.github, reanalyse: github.github.reanalyse.bind(github.github),
      reopenPullRequest: github.github.reopenPullRequest.bind(github.github),
      openPullRequests: github.github.openPullRequests.bind(github.github),
      closePullRequest: github.github.closePullRequest.bind(github.github) };
    const analysed: ReanalysisWorld['analysed'] = { commit: null, gate: 'OK', measures: 0 };
    const sonar = new SonarClient({ project: 'fixture', now: () => tools.clock.now().getTime(), sleep: tools.clock.sleep,
      fetch: input => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.pathname.endsWith('/search')) return Promise.resolve(Response.json({ analyses: [] }));
        if (url.pathname.endsWith('/list')) return Promise.resolve(Response.json({ pullRequests: analysed.commit === null ? [] : [
          { key: String(github.state.pull.number), commit: { sha: analysed.commit } },
        ] }));
        analysed.measures++;
        return Promise.resolve(Response.json({ component: { measures: [
          { metric: 'alert_status', value: analysed.gate },
          { metric: 'quality_gate_details', value: JSON.stringify({ level: analysed.gate, conditions: [] }) },
        ] } }));
      } });
    const timeouts: number[] = [];
    tools.sonar = { assertProject: sonar.assertProject.bind(sonar), gate: sonar.gate.bind(sonar), issues: () => Promise.resolve([]),
      waitForPullRequest: options => { timeouts.push(options.timeoutMs ?? 0); return sonar.waitForPullRequest(options); } };
    const run = async () => {
      const step = prove(context, { rewrite: json(rewriteResult()), tests: { commit: finalCommit } }).find(step => step.id === 'sonar');
      assert.ok(step);
      return step.run({ publish: json(github.state.pull) });
    };
    await action({ tools, context, github, timeouts, analysed, run });
  });
}
