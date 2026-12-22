import { MissingAnalysis } from '../sonar/client.js';
import type { Tools } from './tools.js';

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
  await tools.github.reopenPullRequest(number, commit);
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
    await tools.github.reanalyse(number, commit);
    tools.durable.ledger.appendEvent({ shift, item, kind: 'sonar-reanalysis', level: 'INFO',
      message: `${options.label}: SonarQube has no result for this commit, so the pull request was closed and reopened to ask again.`,
      data: { word: 'WAIT', scope, commit, number } });
  }
}
