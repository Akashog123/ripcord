import { z } from 'zod';
import { Unavailable } from '../durable/errors.js';
import { requireCommit } from '../git/git.js';
import { sleep } from '../github/retry.js';
import { SonarHttp, type SonarOptions } from './http.js';
import { analyses, gateDetails, gateStatus, issuePage, measures, normalizeIssue, pullRequests, type SonarIssue as BaseSonarIssue } from './schemas.js';
export type { SonarOptions };
export interface SonarIssue extends BaseSonarIssue {
  impacts?: { softwareQuality: string; severity: string }[];
}

function issueWithImpacts(entry: z.infer<typeof issuePage>['issues'][number], project: string): SonarIssue {
  const normalized = normalizeIssue(entry, project);
  const impact = entry.impacts?.find(value => ['SECURITY', 'RELIABILITY'].includes(value.softwareQuality));
  return { ...normalized,
    ...(entry.impacts === undefined ? {} : { impacts: entry.impacts }),
    ...(impact === undefined ? {} : { quality: impact.softwareQuality, severity: entry.severity ?? impact.severity }) };
}

export interface SonarGate {
  status: z.infer<typeof gateStatus>;
  conditions: z.infer<typeof gateDetails>['conditions'];
  newLines: number | null;
}
function pr(number: number): string {
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('Invalid pull request number');
  return String(number);
}

export class MissingAnalysis extends Unavailable {
  constructor() { super('SonarQube has not analysed the requested commit'); }
}

export class SonarClient {
  private readonly http: SonarHttp;
  private readonly options: SonarOptions;
  constructor(options: SonarOptions) {
    this.options = options;
    this.http = new SonarHttp(options);
  }

  async assertProject(signal?: AbortSignal): Promise<void> {
    await this.http.get('project_analyses/search', { project: this.options.project, ps: '1' }, analyses, signal);
  }

  private async analysis(number: number, signal?: AbortSignal): Promise<z.infer<typeof pullRequests>['pullRequests'][number] | undefined> {
    const result = await this.http.get('project_pull_requests/list', { project: this.options.project }, pullRequests, signal);
    return result.pullRequests.find(item => item.key === pr(number));
  }

  async waitForPullRequest(options: { number: number; commit: string; timeoutMs?: number; signal?: AbortSignal }): Promise<void> {
    requireCommit(options.commit);
    pr(options.number);
    const timeout = options.timeoutMs ?? 600_000;
    if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2_147_483_647) throw new Error('timeoutMs must be a positive timer interval');
    const deadline = AbortSignal.timeout(timeout);
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
    try {
      await this.assertProject(signal);
      await this.poll({ number: options.number, commit: options.commit, signal }, timeout);
    } catch (error) {
      options.signal?.throwIfAborted();
      if (deadline.aborted && !(error instanceof MissingAnalysis)) throw new Unavailable('SonarQube has not analysed the requested commit');
      throw error;
    }
  }

  private async poll(options: { number: number; commit: string; signal: AbortSignal }, timeout: number): Promise<void> {
    const now = this.options.now ?? Date.now;
    const started = now();
    let waited = 0;
    while (Math.max(now() - started, waited) < timeout) {
      options.signal.throwIfAborted();
      if ((await this.analysis(options.number, options.signal))?.commit?.sha === options.commit) return;
      const wait = Math.min(5000, timeout - Math.max(now() - started, waited));
      if (wait <= 0) break;
      try { await (this.options.sleep ?? sleep)(wait, options.signal); }
      catch (error) {
        if (options.signal.aborted) throw new MissingAnalysis();
        throw error;
      }
      waited += wait;
    }
    throw new MissingAnalysis();
  }

  async gate(options: { number: number; commit: string; signal?: AbortSignal }): Promise<SonarGate> {
    requireCommit(options.commit);
    await this.assertProject(options.signal);
    const before = await this.analysis(options.number, options.signal);
    if (before?.commit?.sha !== options.commit) throw new Unavailable('SonarQube analysis does not match the requested commit');
    const result = await this.http.get('measures/component', { component: this.options.project, pullRequest: pr(options.number), metricKeys: 'alert_status,quality_gate_details,new_lines' }, measures, options.signal);
    const values = new Map(result.component.measures.map(value => [value.metric, value]));
    const alert = values.get('alert_status')?.value;
    const status = gateStatus.parse(alert ?? 'NONE');
    const raw = values.get('quality_gate_details')?.value;
    const after = await this.analysis(options.number, options.signal);
    if (after?.commit?.sha !== options.commit) throw new Unavailable('SonarQube is still updating this analysis');
    if (before.analysisDate !== after.analysisDate || before.status?.qualityGateStatus !== after.status?.qualityGateStatus ||
      [before, after].some(value => value.status !== undefined && value.status.qualityGateStatus !== status)) {
      throw new Unavailable('SonarQube is still updating this analysis');
    }
    const details = alert === undefined ? { conditions: [] } : parseDetails(raw, status);
    return { status, conditions: details.conditions, newLines: lines(values.get('new_lines')) };
  }

  async issues(options: { number: number; signal?: AbortSignal }): Promise<SonarIssue[]> {
    await this.assertProject(options.signal);
    const result: SonarIssue[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= 101; page++) {
      const data = await this.http.get('issues/search', { componentKeys: this.options.project, pullRequest: pr(options.number), issueStatuses: 'OPEN,CONFIRMED', ps: '100', p: String(page) }, issuePage, options.signal);
      if (data.total > 10_000) throw new Error('SonarQube returned more than 10000 issues');
      for (const entry of data.issues) {
        if (seen.has(entry.key)) throw new Unavailable('SonarQube issues changed while paging');
        seen.add(entry.key);
        result.push(issueWithImpacts(entry, this.options.project));
      }
      if (result.length > 10_000 || result.length > data.total) throw new Error('SonarQube issue count is inconsistent');
      if (result.length === data.total) return result;
      if (data.issues.length === 0) throw new Error('SonarQube returned an incomplete issue page');
    }
    throw new Error('SonarQube issue pagination exceeded its limit');
  }
}

function parseDetails(raw: string | undefined, status: z.infer<typeof gateStatus>): z.infer<typeof gateDetails> {
  if (raw === undefined && status === 'NONE') return { level: 'NONE', conditions: [] };
  if (raw === undefined) throw new Error('SonarQube omitted quality gate details');
  let data: unknown;
  try { data = JSON.parse(raw); }
  catch { throw new Error('SonarQube returned invalid quality gate details'); }
  const details = gateDetails.safeParse(data);
  if (!details.success || details.data.level !== status) throw new Error('SonarQube returned inconsistent quality gate details');
  if (status === 'OK' && details.data.conditions.some(value => value.level === 'ERROR')) {
    throw new Unavailable('SonarQube quality gate contradicts its conditions');
  }
  return details.data;
}
function lines(value: z.infer<typeof measures>['component']['measures'][number] | undefined): number | null {
  const raw = value?.periods?.[0]?.value ?? value?.period?.value ?? value?.value;
  if (raw === undefined) return null;
  const number = Number(raw);
  if (!raw.trim() || !Number.isSafeInteger(number) || number < 0) throw new Error('SonarQube returned invalid new lines');
  return number;
}
export function createSonarClient(options: SonarOptions): SonarClient { return new SonarClient(options); }
