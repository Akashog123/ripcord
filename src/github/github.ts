import { z } from 'zod';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { Hub } from '../git/hub.js';
import { GitError, requireCommit } from '../git/git.js';
import { baseEnv, runProcess } from '../process/run-process.js';
import { findProgram } from '../process/programs.js';
import type { Redactor } from '../redact.js';
import { Retryable, sleep, withRetry, type RetryOptions } from './retry.js';
import { Unavailable } from '../durable/errors.js';

export interface GitHubOptions extends RetryOptions {
  fork: string;
  hub?: Pick<Hub, 'git'>;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  command?: string;
  commandArgs?: readonly string[];
  runner?: typeof runProcess;
  redact: Redactor;
}
export const publishedAdvisory = z.object({
  ghsa_id: z.string().regex(/^GHSA-[a-z\d]{4}-[a-z\d]{4}-[a-z\d]{4}$/u),
  cve_id: z.string().nullable(), summary: z.string(), description: z.string().max(12_000),
  published_at: z.iso.datetime({ offset: true }), withdrawn_at: z.iso.datetime({ offset: true }).nullable(),
});
export type PublishedAdvisory = z.infer<typeof publishedAdvisory>;
export function securityAdvisoryArgs(repo: string): string[] {
  if (!/^[\w.-]+\/[\w.-]+$/u.test(repo)) throw new Error('Expected an explicit advisory owner/name');
  return ['api', `repos/${repo}/security-advisories?state=published&per_page=100`, '--paginate', '--jq',
    '.[] | {ghsa_id, cve_id, summary, description: ((.description // "")[0:6000]), published_at, withdrawn_at} | @json'];
}
export function parsePublishedAdvisories(output: string): PublishedAdvisory[] {
  const entries = output.split(/\r?\n/u).filter(line => line.trim()).map(line => publishedAdvisory.parse(JSON.parse(line)));
  return [...new Map(entries.filter(entry => entry.withdrawn_at === null).map(entry => [entry.ghsa_id, entry])).values()];
}

export interface PushOptions { hub: Pick<Hub, 'git'>; commit: string; branch: string; expected: string }
export interface PullRequestOptions { branch: string; base: string; head: string; title: string; body: string; draft: boolean; beforeCreate?: () => Promise<void> }
const viewedRequest = z.object({ number: z.number().int().positive(), state: z.enum(['OPEN', 'CLOSED', 'MERGED']), headRefOid: z.string(), headRefName: z.string(), url: z.url(), isDraft: z.boolean(), baseRefName: z.string(), isCrossRepository: z.boolean(), body: z.string().optional(), mergeCommit: z.object({ oid: z.string() }).nullable().optional() });
const pullRequest = viewedRequest.extend({ state: z.literal('OPEN') });
export type PullRequest = z.infer<typeof pullRequest>;
const historicalRequest = viewedRequest.extend({ closedAt: z.iso.datetime().nullable(),
  comments: z.array(z.object({ body: z.string(), createdAt: z.iso.datetime() })) });
export type HistoricalPullRequest = z.infer<typeof historicalRequest>;
const fields = 'number,state,headRefOid,headRefName,url,isDraft,baseRefName,isCrossRepository,body,mergeCommit';
const unconfirmedMerge = 'GitHub could not confirm the merge. Repeat the undo checks and ask for approval again.';

function requestAnswer<T>(schema: z.ZodType<T>, output: string): T {
  try { return schema.parse(JSON.parse(output)); }
  catch { throw new Unavailable('GitHub returned an incomplete pull request'); }
}

function confirmedMerge(current: z.infer<typeof viewedRequest>, head: string): string {
  const commit = current.mergeCommit?.oid;
  if (current.state !== 'MERGED' || current.headRefOid !== head || !commit) throw new Unavailable(unconfirmedMerge);
  try { requireCommit(commit); }
  catch { throw new Unavailable(unconfirmedMerge); }
  return commit;
}
export function transient(message: string): boolean {
  return /fetch failed|ENOTFOUND|EAI_AGAIN|socket|timed? ?out|timeout|time limit|unavailable|\b429\b/iu.test(message) || /rate limit|was submitted too quickly/iu.test(message) ||
    /\b(?:HTTP|status|answered|returned):?[ \t]+(?:429|5\d\d)\b/iu.test(message) || /\berror:[ \t]*(?:429|5\d\d)\b/iu.test(message) ||
    /network|ECONN|ETIMEDOUT|connection|TLS handshake|temporary failure|no such host|could not resolve|failed to connect|could not connect to server|remote end hung up unexpectedly|\bEOF\b|context deadline exceeded|Client\.Timeout|stream error|Something went wrong while executing your query|i\/o timeout|timed out|time limit/iu.test(message);
}
const credentials = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', '-c', 'credential.useHttpPath=true'];

function branchName(branch: string): void {
  if (!/^ripcord\/[a-zA-Z\d][a-zA-Z\d/_.-]*$/u.test(branch) || /(?:\.\.|\/\/|\/\.|\.lock(?:\/|$)|[/.]$)/u.test(branch)) throw new Error('Only valid lowercase ripcord/ branches may be published');
}
function validBranch(branch: string): boolean {
  try { branchName(branch); return true; }
  catch { return false; }
}
function refName(ref: string): void {
  if (!ref || ref.startsWith('-') || ref === '@' || /[\x00-\x20\x7f~^:?*\[\\]/u.test(ref) || /(?:\.\.|\/\/|(?:^|\/)\.|\.lock(?:\/|$)|[/.]$|@\{)/u.test(ref)) throw new Error('Invalid branch name');
}

export class GitHub {
  private readonly env: NodeJS.ProcessEnv;
  private readonly redact: Redactor;
  private readonly options: GitHubOptions;
  constructor(options: GitHubOptions) {
    this.options = options;
    if (!/^[a-z\d](?:[a-z\d-]*[a-z\d])?\/[a-z\d_.-]+$/iu.test(options.fork)) throw new Error('Expected an explicit fork owner/name');
    this.env = { ...baseEnv(options.env ?? process.env), GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' };
    this.redact = options.redact;
  }

  private async gh(args: readonly string[], retry = true): Promise<string> {
    const operation = async (): Promise<string> => {
      const result = await (this.options.runner ?? runProcess)({ command: findProgram(this.options.command ?? 'gh', this.env),
        args: [...this.options.commandArgs ?? [], ...args, ...(args[0] === 'api' ? [] : ['--repo', this.options.fork])], cwd: this.options.cwd ?? process.cwd(),
        env: this.env, redact: this.redact, timeoutMs: 30_000 });
      const error = this.redact(`${result.stderr}\n${result.spawnError?.message ?? ''}`);
      if (result.timedOut || result.exitCode !== 0 && transient(error)) throw new Retryable('GitHub is unavailable');
      if (result.exitCode !== 0 || result.spawnError || result.aborted || result.truncated || result.lingering) throw new Error(`GitHub command failed: ${error}`);
      return result.stdout;
    };
    return retry ? withRetry(operation, this.options) : operation();
  }

  private async forkGit(hub: Pick<Hub, 'git'>, args: readonly string[]): Promise<string> {
    return withRetry(async () => {
      const now = this.options.now ?? Date.now;
      const started = now();
      try { return await hub.git.run([...credentials, ...args], { timeoutMs: 30_000 }); }
      catch (error) {
        const message = this.redact(error instanceof Error ? error.message : String(error));
        if (transient(error instanceof GitError ? error.stderr : message) || error instanceof GitError && (error.exitCode === null || now() - started >= 30_000)) throw new Retryable('GitHub git is unavailable');
        if (error instanceof GitError) throw error;
        throw new Error(message);
      }
    }, this.options);
  }

  async securityAdvisories(repo: string): Promise<PublishedAdvisory[]> {
    if (!/^[\w.-]+\/[\w.-]+$/u.test(repo)) throw new Error('Expected an explicit advisory owner/name');
    try {
      return parsePublishedAdvisories(await this.gh(securityAdvisoryArgs(repo)));
    } catch (error) {
      if (error instanceof Unavailable) throw error;
      throw new Error(`The security advisories of ${repo} could not be read`, { cause: error });
    }
  }

  async commitMessage(commit: string): Promise<string> {
    requireCommit(commit);
    return this.gh(['api', `repos/${this.options.fork}/commits/${commit}`, '--jq', '.commit.message']);
  }

  async commitCommitter(commit: string): Promise<{ name: string; email: string }> {
    requireCommit(commit);
    return requestAnswer(z.object({ name: z.string(), email: z.string() }),
      await this.gh(['api', `repos/${this.options.fork}/commits/${commit}`, '--jq', '.commit.committer']));
  }

  async pullRequests(branch: string): Promise<HistoricalPullRequest[]> {
    branchName(branch);
    const values = requestAnswer(z.array(historicalRequest), await this.gh(['pr', 'list', '--state', 'all', '--head', branch,
      '--limit', '300', '--json', `${fields},closedAt,comments`]));
    return values.filter(value => !value.isCrossRepository && value.headRefName === branch).sort((a, b) => b.number - a.number);
  }

  async branchHead(branch: string): Promise<string> {
    branchName(branch);
    return this.baseHead(branch);
  }

  async baseHead(branch: string): Promise<string> {
    refName(branch);
    const hub = this.options.hub;
    if (!hub) throw new Error('GitHub.branchHead requires a hub');
    const ref = `refs/heads/${branch}`;
    const output = await this.forkGit(hub, ['ls-remote', '--heads', `https://github.com/${this.options.fork}.git`, ref]);
    const lines = output.trim().split(/\r?\n/u).filter(Boolean);
    if (lines.length === 0) return '';
    const [head, returnedRef] = (lines[0] ?? '').split('\t');
    if (lines.length !== 1 || returnedRef !== ref || !head) throw new Error('GitHub returned an unexpected branch head');
    requireCommit(head);
    return head;
  }

  async pushBranch(options: PushOptions): Promise<void> {
    branchName(options.branch);
    requireCommit(options.commit);
    if (options.expected !== '') requireCommit(options.expected);
    if (options.expected === options.commit) return;
    await this.forkGit(options.hub, ['push', '--porcelain',
      `--force-with-lease=refs/heads/${options.branch}:${options.expected}`, `https://github.com/${this.options.fork}.git`,
      `${options.commit}:refs/heads/${options.branch}`]);
  }

  async openPullRequests(): Promise<PullRequest[]> {
    const values = requestAnswer(z.array(pullRequest).max(300), await this.gh(['pr', 'list', '--state', 'open', '--limit', '300', '--json', fields]));
    return values.filter(value => !value.isCrossRepository && validBranch(value.headRefName));
  }

  private async find(branch: string): Promise<PullRequest | undefined> {
    const values = requestAnswer(z.array(pullRequest), await this.gh(['pr', 'list', '--state', 'open', '--head', branch, '--json', fields]))
      .filter(value => !value.isCrossRepository && value.headRefName === branch);
    if (values.length > 1) throw new Error('More than one open pull request for branch');
    return values[0];
  }

  async ensurePullRequest(options: PullRequestOptions): Promise<PullRequest> {
    branchName(options.branch);
    refName(options.base);
    requireCommit(options.head);
    const root = resolve(this.options.cwd ?? process.cwd());
    const rel = relative(root, tmpdir());
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) throw new Error('Pull request body files must be outside the repository');
    const folder = await mkdtemp(join(tmpdir(), 'ripcord-pr-'));
    try {
      const body = join(folder, 'body.md');
      await writeFile(body, options.body, { mode: 0o600 });
      return await this.publish(options, body);
    } finally { await rm(folder, { recursive: true, force: true }); }
  }

  private async view(number: number, retry = true): Promise<z.infer<typeof viewedRequest>> {
    const result = requestAnswer(viewedRequest, await this.gh(['pr', 'view', requestNumber(number), '--json', fields], retry));
    if (result.isCrossRepository || !validBranch(result.headRefName)) throw new Error('Pull request is not from a ripcord/ branch on the fork');
    return result;
  }

  private async verified(number: number, options: PullRequestOptions): Promise<PullRequest> {
    for (const wait of [0, 2000, 4000, 8000, 16_000]) {
      if (wait) await (this.options.sleep ?? sleep)(wait);
      const result = pullRequest.parse(await this.view(number));
      if (result.headRefName !== options.branch) throw new Error('Pull request head does not match the verified commit');
      if (result.headRefOid === options.head) return result;
      if (!this.options.hub || await this.branchHead(options.branch) !== options.head) throw new Error('Pull request head does not match the verified commit');
    }
    throw new Unavailable('GitHub still shows the previous pull request head');
  }

  private async publish(options: PullRequestOptions, body: string): Promise<PullRequest> {
    const existing = await this.find(options.branch);
    if (existing) {
      await this.verified(existing.number, options);
      await this.gh(['pr', 'edit', String(existing.number), '--title', options.title, '--body-file', body, '--base', options.base]);
      const current = await this.verified(existing.number, options);
      if (current.isDraft !== options.draft) await this.gh(['pr', 'ready', String(current.number), ...(options.draft ? ['--undo'] : [])]);
    } else {
      // Reconcile before retrying a create whose response may have been lost.
      await withRetry(async () => {
        const found = await this.find(options.branch);
        if (found) { await this.verified(found.number, options); return; }
        await options.beforeCreate?.();
        await this.gh(['pr', 'create', '--head', options.branch, '--base', options.base, '--title', options.title, '--body-file', body, ...(options.draft ? ['--draft'] : [])], false);
      }, this.options);
    }
    const found = await this.find(options.branch);
    if (!found) throw new Error('Pull request is not open after publication');
    const result = await this.verified(found.number, options);
    if (result.baseRefName !== options.base || result.isDraft !== options.draft) throw new Error('Pull request base or draft does not match the requested publication');
    return result;
  }

  async pullRequest(number: number) { return this.view(number); }

  async readyPullRequest(number: number, head: string): Promise<void> {
    requireCommit(head);
    const current = await this.view(number);
    if (current.state !== 'OPEN' || current.headRefOid !== head) throw new Error('Pull request closed or head moved before leaving draft');
    if (current.isDraft) await this.gh(['pr', 'ready', requestNumber(number)]);
  }

  async mergeCommit(number: number): Promise<string | null> {
    const value = requestAnswer(z.object({ state: z.string(), mergeCommit: z.object({ oid: z.string() }).nullable() }),
      await this.gh(['pr', 'view', requestNumber(number), '--json', 'state,mergeCommit']));
    if (value.state !== 'MERGED' || !value.mergeCommit) return null;
    requireCommit(value.mergeCommit.oid);
    return value.mergeCommit.oid;
  }

  private async matchingRequest(number: number, head: string) {
    const current = await this.view(number);
    if (current.state === 'MERGED') throw new Error('Cannot reanalyse a merged pull request');
    if (current.headRefOid !== head) throw new Error('Pull request head does not match the verified commit');
    return current;
  }

  private async openedRequest(number: number, head: string): Promise<PullRequest> {
    for (const wait of [0, 2000, 4000, 8000, 16_000]) {
      if (wait) await (this.options.sleep ?? sleep)(wait);
      const current = await this.view(number);
      if (current.state === 'MERGED') throw new Error('Cannot reanalyse a merged pull request');
      if (current.headRefOid !== head) {
        if (!this.options.hub || await this.branchHead(current.headRefName) !== head) throw new Error('Pull request head does not match the verified commit');
      } else if (current.state === 'OPEN') return pullRequest.parse(current);
    }
    throw new Unavailable('GitHub has not confirmed the reopened pull request and its head');
  }

  async reopenPullRequest(number: number, head: string): Promise<PullRequest> {
    requireCommit(head);
    await withRetry(async () => {
      const current = await this.matchingRequest(number, head);
      if (current.state === 'CLOSED') await this.gh(['pr', 'reopen', requestNumber(number)], false);
    }, this.options);
    return this.openedRequest(number, head);
  }

  async reanalyse(number: number, head: string): Promise<PullRequest> {
    requireCommit(head);
    await withRetry(async () => {
      const current = await this.matchingRequest(number, head);
      if (current.state === 'OPEN') await this.gh(['pr', 'close', requestNumber(number)], false);
    }, this.options);
    return this.reopenPullRequest(number, head);
  }

  private async confirmMerge(number: number, head: string): Promise<string> {
    try { return confirmedMerge(await this.view(number, false), head); }
    catch { throw new Unavailable(unconfirmedMerge); }
  }

  async mergePullRequest(options: { number: number; head: string; base: string }): Promise<string> {
    requireCommit(options.head);
    refName(options.base);
    const current = await this.view(options.number);
    if (current.headRefOid !== options.head) throw new Error('Pull request head does not match the verified commit');
    if (current.baseRefName !== options.base) throw new Error('Pull request base does not match the requested branch');
    if (current.state === 'MERGED') return confirmedMerge(current, options.head);
    if (current.state === 'CLOSED') throw new Error('Pull request is closed and cannot be merged');
    try { await this.gh(['pr', 'merge', requestNumber(options.number), '--merge', '--match-head-commit', options.head], false); }
    catch (error) { if (!(error instanceof Retryable)) throw error; }
    return this.confirmMerge(options.number, options.head);
  }

  async closePullRequest(number: number, comment?: string): Promise<'CLOSED' | 'MERGED'> {
    return withRetry(async () => {
      // An answer can get lost after GitHub closed the request, so each try reads the state again.
      const state = (await this.view(number, false)).state;
      if (state !== 'OPEN') return state;
      await this.gh(['pr', 'close', requestNumber(number), ...(comment === undefined ? [] : ['--comment', this.redact(comment)])], false);
      return 'CLOSED' as const;
    }, this.options);
  }
}

function requestNumber(number: number): string {
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('Invalid pull request number');
  return String(number);
}
export function createGitHub(options: GitHubOptions): GitHub { return new GitHub(options); }
