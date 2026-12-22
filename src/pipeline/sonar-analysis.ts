import { MissingAnalysis } from '../sonar/client.js';
import type { HistoricalPullRequest } from '../github/github.js';
import type { AttemptContext, Tools } from './tools.js';

export class PullChanged extends Error {}

function personAction(number: number, action: string): PullChanged {
  return new PullChanged(`Not checked: a person ${action} pull request #${String(number)} during the night.`);
}

function closedByRipcord(context: AttemptContext, pull: HistoricalPullRequest): boolean {
  const closed = Date.parse(pull.closedAt ?? '');
  if (pull.comments.some(comment => comment.body.startsWith('Ripcord closed this:')
    && Math.abs(Date.parse(comment.createdAt) - closed) < 60_000)) return true;
  return context.tools.durable.ledger.events(0, { item: context.item.key, kind: 'sonar-reanalysis-start' }).some(event => {
    const data = event.data;
    return data !== null && typeof data === 'object' && !Array.isArray(data) && data.number === pull.number
      && Date.parse(event.time) <= closed && closed - Date.parse(event.time) < 60_000;
  });
}

export async function checkPublishingPull(context: AttemptContext, branch: string): Promise<void> {
  const pull = (await context.tools.github.pullRequests?.(branch))?.[0];
  if (!pull) return;
  if (pull.state === 'MERGED') {
    const merge = pull.mergeCommit?.oid;
    if (merge && Date.parse(pull.closedAt ?? '') < Date.parse(context.shift.started)
      && (await context.tools.hub.git.run(['merge-base', merge, context.base], { allowExitCodes: [1, 128] })).trim() === merge) {
      throw new PullChanged(`Not checked: a person merged pull request #${String(pull.number)} earlier, so this change is already rolled back.`);
    }
    throw personAction(pull.number, 'merged');
  }
  if (pull.state === 'CLOSED' && Date.parse(pull.closedAt ?? '') >= Date.parse(context.shift.started)
    && !closedByRipcord(context, pull)) throw personAction(pull.number, 'closed');
}

async function checkCurrent(tools: Tools, number: number, head: string): Promise<void> {
  const pull = await tools.github.pullRequest?.(number);
  if (!pull) return;
  if (pull.state === 'MERGED') throw personAction(number, 'merged');
  if (pull.headRefOid !== head || pull.baseRefName !== tools.target.baseBranch || pull.isCrossRepository) {
    throw personAction(number, 'changed the branch of');
  }
}

async function checkedOperation(tools: Tools, number: number, head: string, operation: () => ReturnType<Tools['github']['reopenPullRequest']>) {
  await checkCurrent(tools, number, head);
  try { return await operation(); }
  catch (error) { await checkCurrent(tools, number, head); throw error; }
}

export function reopenChecked(tools: Tools, number: number, head: string) {
  return checkedOperation(tools, number, head, () => tools.github.reopenPullRequest(number, head));
}

interface AnalysisOptions {
  tools: Tools; shift: string; item: string; scope: string;
  number: number; commit: string; label: string; signal?: AbortSignal;
}

export function reanalysisCount(tools: Tools, item: string, scope?: string): number {
  return tools.durable.ledger.events(0, { item, kind: 'sonar-reanalysis-start' }).filter(event => {
    if (scope === undefined) return true;
    const data = event.data;
    return data !== null && typeof data === 'object' && !Array.isArray(data) && data.scope === scope;
  }).length;
}

export async function waitForAnalysis(options: AnalysisOptions): Promise<number> {
  const { tools, number, commit, signal, item, shift, scope } = options;
  signal?.throwIfAborted();
  await reopenChecked(tools, number, commit);
  let repeats = reanalysisCount(tools, item, scope);
  for (;;) {
    signal?.throwIfAborted();
    try {
      await tools.sonar.waitForPullRequest({ number, commit, timeoutMs: repeats === 0 ? 180_000 : 300_000,
        ...(signal === undefined ? {} : { signal }) });
      return repeats;
    } catch (error) {
      signal?.throwIfAborted();
      if (!(error instanceof MissingAnalysis) || repeats >= 2) throw error;
    }
    tools.durable.ledger.appendEvent({ shift, item, kind: 'sonar-reanalysis-start', level: 'INFO',
      message: 'Requesting another analysis of the same commit.', data: { scope, commit, number } });
    repeats++;
    await checkedOperation(tools, number, commit, () => tools.github.reanalyse(number, commit));
    tools.durable.ledger.appendEvent({ shift, item, kind: 'sonar-reanalysis', level: 'INFO',
      message: `${options.label}: SonarQube has no result for this commit, so the pull request was closed and reopened to ask again.`,
      data: { word: 'WAIT', scope, commit, number } });
  }
}
