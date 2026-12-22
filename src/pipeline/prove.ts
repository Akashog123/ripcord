import { createHash } from 'node:crypto';
import { Unavailable, Verdict, type Results, type Step } from '../durable/index.js';
import type { PullRequest } from '../github/github.js';
import type { AttemptContext, GateResult, ProbeResult, RewriteResult, TestsResult, WitnessResult } from './tools.js';
import { branchName, commitAuthor, keptName } from './names.js';
import { changeLabel, pullRequestBody, pullRequestTitle } from './texts.js';
import { checkedAnalysis, checkPublishingPull, reopenChecked, waitForAnalysis } from './sonar-analysis.js';
import { evidence, json, prior, witness } from './step-support.js';

async function trace(context: AttemptContext, final: string, undo?: ProbeResult) {
  const { tools, base, change } = context;
  const gitCommit = undo?.commit ?? await tools.hub.kept(keptName(context.shift.id, change.commit, 'git-undo'));
  const result = await tools.traceOf({ hub: tools.hub, base, candidate: final, change,
    ...(gitCommit ? { gitCommit } : {}) });
  const path = await evidence(context, `trace-${String(context.attempt)}`, result);
  const leftHash = createHash('sha256').update(JSON.stringify(result.left.map(({ file, text }) => [file, text]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))))).digest('hex').slice(0, 16);
  const small = { ...result, leftCount: result.left.length, leftHash, left: result.left.slice(0, 20), addedCount: result.added.length, added: result.added.slice(0, 20),
    diff: null, gitDiff: result.gitDiff.slice(0, 20), evidence: path };
  if (result.left.length || result.untraceable.length) throw new Verdict(json(context,
    { reason: result.untraceable.length ? 'Some source could not be traced' : 'Lines of the change remain', trace: small, evidence: path }));
  return small;
}

async function suite(context: AttemptContext, candidate: string, final: string, signal?: AbortSignal) {
  const result = await witness(context, candidate, final, `suite-${String(context.attempt)}`, signal);
  if (['damaged', 'tangled', 'unclear'].includes(result.verdict)) {
    throw new Verdict(json(context, { reason: result.checks.length ? `Failed checks: ${result.checks.map(check => check.name).join(', ')}` : `Witness is ${result.verdict}`, witness: result, evidence: result.evidence }));
  }
  return result;
}

async function inspect(context: AttemptContext, final: string, results: Results, signal?: AbortSignal) {
  const { tools, base, change } = context;
  const inspection = await tools.crew.inspectUndo({ change, base, candidate: final,
    changeDiff: await tools.hub.git.run(['diff', '--no-ext-diff', change.parent, change.commit, '--']),
    rollbackDiff: await tools.hub.git.run(['diff', '--no-ext-diff', base, final, '--']),
    evidence: JSON.stringify({ trace: results.trace, suite: results.suite, recounted: prior<TestsResult>(results, 'tests').recounted ?? [] }) }, signal === undefined ? {} : { signal });
  const path = await evidence(context, `inspect-${String(context.attempt)}`, inspection);
  if (inspection.verdict === 'objection') throw new Verdict(json(context, { reason: 'Inspector objection', inspection, evidence: path }));
  if (!['no_objection', 'unproven_objection', 'ignored'].includes(inspection.verdict)) throw new Error('Inspector returned an unknown verdict');
  return { ...inspection, evidence: path };
}

async function checkBranch(context: AttemptContext, branch: string, head: string): Promise<void> {
  if (!head) return;
  const { tools, change } = context;
  let message: string;
  let committer: { name: string; email: string };
  try {
    const output = await tools.hub.git.run(['show', '-s', '--format=%cn%n%ce%n%B', head, '--']);
    const [name = '', email = '', ...body] = output.split(/\r?\n/u);
    message = body.join('\n'); committer = { name, email };
  }
  catch (error) {
    if (!tools.github.commitMessage || !tools.github.commitCommitter) throw error;
    message = await tools.github.commitMessage(head);
    committer = await tools.github.commitCommitter(head);
  }
  if (committer.name !== commitAuthor.name || committer.email !== commitAuthor.email
    || !message.split(/\r?\n/u).includes(`Ripcord-Change: ${change.commit}`)) {
    throw new Verdict({ reason: `Not checked: a person pushed to ${branch}.`, personPushed: branch });
  }
}

async function publish(context: AttemptContext, final: string, rewritten: RewriteResult, results: Results): Promise<PullRequest> {
  const { tools, change, base } = context;
  const branch = branchName(change.commit);
  await checkPublishingPull(context, branch);
  const expected = await tools.github.branchHead(branch);
  await checkBranch(context, branch, expected);
  await tools.github.pushBranch({ hub: tools.hub, commit: final, branch, expected });
  const measured = prior<WitnessResult>(results, 'suite');
  const pull = await tools.github.ensurePullRequest({ branch, base: tools.target.baseBranch, head: final,
    title: pullRequestTitle(change), body: pullRequestBody({ change, base, noticed: measured.noticed,
      noticedCount: measured.noticedCount, attempt: context.attempt, sessionId: rewritten.sessionId, flaw: change.flaw,
      recounted: prior<TestsResult>(results, 'tests').recounted ?? [] }),
    draft: change.flaw !== null, beforeCreate: () => checkPublishingPull(context, branch) });
  if (pull.headRefOid !== final) throw new Unavailable('Published pull request does not match our commit');
  return pull;
}

async function sonar(context: AttemptContext, final: string, pull: PullRequest, signal?: AbortSignal): Promise<GateResult> {
  const { tools } = context;
  const options = { number: pull.number, commit: final, ...(signal === undefined ? {} : { signal }) };
  const reanalyses = await waitForAnalysis({ ...options, tools, shift: context.shift.id, item: context.item.key,
    scope: `prove-${String(context.attempt)}:${final}`, label: `${changeLabel(context.change)} attempt ${String(context.attempt)}` });
  const { gate, issues } = await checkedAnalysis(tools, pull.number, final, async () => {
    const gate = await tools.sonar.gate(options);
    const issues = await tools.sonar.issues(options);
    const current = await tools.sonar.gate(options);
    if (JSON.stringify(current) !== JSON.stringify(gate)) throw new Unavailable('SonarQube analysis changed while reading issues');
    return { gate, issues };
  });
  const path = await evidence(context, `sonar-${String(context.attempt)}`, { commit: final, gate, issues });
  const open = await reopenChecked(tools, pull.number, final);
  const result = { commit: final, gate, issues, evidence: path, pull: open, reanalyses };
  if (gate.status === 'NONE') throw new Unavailable('SonarQube has no computed quality gate for this commit');
  if (gate.status !== 'OK') throw new Verdict(json(context, { reason: `SonarQube gate is ${gate.status}`, gate: result, evidence: path }));
  return result;
}

export function prove(context: AttemptContext, written: Results, undo?: ProbeResult): Step[] {
  const final = prior<TestsResult>(written, 'tests').commit;
  const rewritten = prior<RewriteResult>(written, 'rewrite');
  return [
    { id: 'trace', run: async () => json(context, await trace(context, final, undo)) },
    { id: 'suite', run: async (_results, signal) => json(context, await suite(context, rewritten.commit, final, signal ?? context.signal)) },
    { id: 'inspect', run: async (results, signal) => json(context, await inspect(context, final, { ...written, ...results }, signal ?? context.signal)) },
    { id: 'publish', run: async results => json(context, await publish(context, final, rewritten, { ...written, ...results })) },
    { id: 'sonar', run: async (results, signal) => json(context, await sonar(context, final, prior<PullRequest>(results, 'publish'), signal ?? context.signal)) },
  ];
}
