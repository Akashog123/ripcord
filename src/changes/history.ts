import type { Hub } from '../git/hub.js';
import { GitError, requireCommit } from '../git/git.js';
import { Unavailable } from '../durable/errors.js';
import { fileRoles, matches, type FileRoles, type Target } from '../target/target.js';
import { readAdvisory } from './advisories.js';

export interface Change {
  name: string; pr: number | null; title: string; commit: string; parent: string; merge: boolean;
  date: string; author: string; files: FileRoles; flaw: string | null; flawFrom: 'message' | 'code' | 'crew' | 'date' | null;
  releasedIn: string | null; packages: boolean;
}
interface HistoryOptions { hub: Hub; base: string; target: Target; now?: Date }
interface CommitInfo { commit: string; parents: string[]; date: string; author: string; title: string; message: string }
interface HistoryEntry { info: CommitInfo; files: string[]; tooLarge?: boolean }

// Leave Windows command-line space for Git options, quoting and repository paths.
const maxChangedPathChars = 16_000;

export function changeTitle(title: string, message: string, flaw: string | null): string {
  if (!/^Merge (?:commit from fork|pull request #\d+\b)/iu.test(title)) return title;
  const lines = message.trimEnd().split('\n').slice(1);
  while (lines.length && /^(?:[A-Za-z]+-)+[A-Za-z]+:\s/u.test(lines.at(-1)?.trim() ?? '')) lines.pop();
  const paragraph: string[] = [];
  for (const line of lines.map(line => line.trim())) {
    if (paragraph.length && (!line || /^[*-]\s+/u.test(line))) break;
    if (line) paragraph.push(line.replace(/^[*-]\s+/u, ''));
  }
  const body = paragraph.join(' ').split(/\.(?:\s|$)/u)[0];
  if (!body) return flaw ?? title;
  if (body.length <= 100) return body;
  const cut = body.slice(0, 101).lastIndexOf(' ');
  return body.slice(0, cut > 0 ? cut : 100) + ' ...';
}

function oversized(error: unknown): boolean {
  // The foundation reports a capped successful Git command as exit 0.
  return error instanceof GitError && error.exitCode === 0;
}

async function historyPage(hub: Hub, revisions: string[], skip: number, count: number): Promise<HistoryEntry[]> {
  const format = '%x00RIPCORD%x00%H%x00%P%x00%cI%x00%an%x00%s%x00%B%x00';
  try {
    const output = await hub.git.run(['log', '--first-parent', `--skip=${String(skip)}`, `--max-count=${String(count)}`, '-z', `--format=${format}`,
      '--name-only', '--no-renames', '--diff-merges=first-parent', ...revisions, '--']);
    return output.split(/\0RIPCORD\0(?=[a-f\d]{40,64}\0)/u).slice(1).map(record => {
      const [commit = '', parents = '', date = '', author = '', title = '', message = '', ...names] = record.split('\0');
      const files = names.join('\0').replace(/^\0*\n/u, '').split('\0').filter(Boolean);
      return { info: { commit, parents: parents.split(' ').filter(Boolean), date, author, title, message }, files };
    });
  } catch (error) {
    if (!oversized(error)) throw error;
    if (count > 1) {
      const half = Math.floor(count / 2);
      return [...await historyPage(hub, revisions, skip, half), ...await historyPage(hub, revisions, skip + half, count - half)];
    }
    const commit = (await hub.git.run(['log', '--first-parent', `--skip=${String(skip)}`, '-1', '--format=%H', ...revisions, '--'])).trim();
    const parts = (await hub.git.run(['show', '-s', '--format=%H%x00%P%x00%cI%x00%an', commit])).trimEnd().split('\0');
    return [{ info: { commit, parents: (parts[1] ?? '').split(' ').filter(Boolean), date: parts[2] ?? '', author: parts[3] ?? '', title: '', message: '' }, files: [], tooLarge: true }];
  }
}

async function history(hub: Hub, revisions: string[], cutoff: number): Promise<HistoryEntry[]> {
  const result: HistoryEntry[] = [];
  let old = 0;
  for (let skip = 0; ; skip += 50) {
    const page = await historyPage(hub, revisions, skip, 50);
    for (const entry of page) {
      result.push(entry);
      old = Date.parse(entry.info.date) < cutoff ? old + 1 : 0;
      if (old > 50) return result;
    }
    if (page.length < 50) return result;
  }
}

export async function commitInfo(hub: Hub, commit: string): Promise<CommitInfo> {
  requireCommit(commit);
  const parts = (await hub.git.run(['show', '-s', '--format=%H%x00%P%x00%cI%x00%an%x00%s%x00%B', commit])).split('\0');
  const [id = '', parents = '', date = '', author = '', title = '', message = ''] = parts;
  return { commit: id, parents: parents.split(' ').filter(Boolean), date, author, title, message };
}

export function pullRequest(subject: string): number | null {
  const match = /\(#(\d+)\)\s*$/u.exec(subject) ?? /^Merge pull request #(\d+) from\b/iu.exec(subject);
  return match?.[1] ? Number(match[1]) : null;
}

const dependencyKeys = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides', 'workspaces'];
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry: unknown) => ordered(entry));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]: [string, unknown]) => [key, ordered(entry)]));
}

function dependencyBlocks(text: string): string | null {
  const parsed: unknown = JSON.parse(text);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  return JSON.stringify(ordered(dependencyKeys.map(key => value[key] ?? null)));
}

async function packagesChanged(hub: Hub, info: CommitInfo, files: readonly string[]): Promise<boolean> {
  if (!files.includes('package.json')) return false;
  const parent = info.parents[0];
  if (!parent) return true;
  const beforeFiles = (await hub.git.run(['ls-tree', '--name-only', parent, '--', 'package.json'])).trim();
  const afterFiles = (await hub.git.run(['ls-tree', '--name-only', info.commit, '--', 'package.json'])).trim();
  if (!beforeFiles || !afterFiles) return true;
  const before = await hub.git.run(['show', `${parent}:package.json`]);
  const after = await hub.git.run(['show', `${info.commit}:package.json`]);
  try {
    const left = dependencyBlocks(before);
    const right = dependencyBlocks(after);
    return left === null || right === null || left !== right;
  }
  catch (error) {
    if (error instanceof SyntaxError) return true;
    throw error;
  }
}

async function describe(hub: Hub, info: CommitInfo, target: Target, files: string[], pr: number | null): Promise<Change> {
  const parent = info.parents[0] ?? '';
  const roles = fileRoles(files, target);
  const { flaw, flawFrom } = await readAdvisory({ hub, parent, commit: info.commit, message: info.message,
    files: roles, patterns: target.flaw, merge: info.parents.length > 1 });
  const tags = await hub.git.run(['for-each-ref', `--contains=${info.commit}`, '--sort=creatordate', '--format=%(refname:strip=2)', 'refs/tags', 'refs/ripcord-releases']);
  return { name: `c-${info.commit.slice(0, 10)}`, pr, title: changeTitle(info.title, info.message, flaw), commit: info.commit, parent,
    merge: info.parents.length > 1, date: info.date, author: info.author, files: roles, flaw, flawFrom,
    releasedIn: tags.split('\n').find(Boolean) ?? null, packages: await packagesChanged(hub, info, files) };
}

async function boundedDescription(hub: Hub, info: CommitInfo, target: Target, files: string[], pr: number | null): Promise<Change | null> {
  try { return await describe(hub, info, target, files, pr); }
  catch (error) {
    if (oversized(error)) return null;
    throw error;
  }
}

function exclusion(info: CommitInfo, files: string[], target: Target, cutoff: number): string | undefined {
  if (!info.parents.length) return 'root';
  if (Date.parse(info.date) < cutoff) return 'old';
  if (target.skipTitles.some(pattern => new RegExp(pattern, 'iu').test(info.title))) return 'title';
  if (files.some(file => matches(file, target.skipFiles))) return 'files';
  const roles = fileRoles(files, target);
  if (!roles.source.length) return 'no-source';
  if (!roles.tests.length) return 'no-tests';
  return undefined;
}

async function readReleaseTags(hub: Hub, url: string | undefined): Promise<void> {
  if (!url) return;
  try { await hub.git.run(['fetch', '--no-tags', '--', url, '+refs/tags/*:refs/ripcord-releases/*']); }
  catch (error) {
    if (!(error instanceof GitError)) throw error;
    throw new Unavailable('Release tags could not be read');
  }
}

function branchMerge(info: CommitInfo, pr: number | null, target: Target): boolean {
  return info.parents.length > 1 && pr === null
    && !target.flaw.some(pattern => new RegExp(pattern, 'iu').test(info.message));
}

export async function listChanges({ hub, base, target, now = new Date() }: HistoryOptions): Promise<{
  changes: Change[]; excluded: Record<string, number>;
}> {
  requireCommit(base);
  await readReleaseTags(hub, target.releasesFrom);
  const cutoff = now.getTime() - target.days * 86_400_000;
  const pending = await history(hub, [base], cutoff);
  const seen = new Set<string>();
  const changes: Change[] = [];
  const excluded: Record<string, number> = {};
  const count = (reason: string): void => { excluded[reason] = (excluded[reason] ?? 0) + 1; };
  for (let index = 0; index < pending.length; index++) {
    const entry = pending[index];
    if (!entry || seen.has(entry.info.commit)) continue;
    seen.add(entry.info.commit);
    if (entry.tooLarge) { count('too-large'); continue; }
    const { info, files } = entry;
    const pr = pullRequest(info.title);
    if (branchMerge(info, pr, target)) {
      count('branch-merge');
      const side = await history(hub, [...info.parents.slice(1), `^${info.parents[0] ?? ''}`], cutoff);
      pending.splice(index + 1, 0, ...side);
      continue;
    }
    const reason = exclusion(info, files, target, cutoff);
    if (reason) { count(reason); continue; }
    if (changes.length >= target.limit) { count('limit'); continue; }
    if (files.reduce((size, file) => size + file.length + 1, 0) > maxChangedPathChars) { count('too-large'); continue; }
    const change = await boundedDescription(hub, info, target, files, pr);
    if (!change) { count('too-large'); continue; }
    changes.push(change);
  }
  return { changes, excluded };
}
