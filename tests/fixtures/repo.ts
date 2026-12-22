import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { commitInfo, type Change } from '../../src/changes/history.js';
import { createGit, type Git } from '../../src/git/git.js';
import { Hub, type Folder } from '../../src/git/hub.js';
import { runProcess } from '../../src/process/run-process.js';
import { createRedactor } from '../../src/redact.js';
import { fileRoles, parseTarget } from '../../src/target/target.js';

export const targetInput = {
  repo: 'test/repository', source: ['src/**'], tests: ['test/**'], testFiles: ['test/*.mjs'],
  runTest: ['--max-old-space-size=512', '--test-reporter={reporter}', '--test-timeout=8000', '{file}'],
  sonarProject: 'rehearsal', days: 1000,
};
export const target = parseTarget(targetInput);
export const oldTest = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('old', () => { assert.equal(1, 1); });\n";
export const ownTest = "test('own', () => { assert.ok(true); });\n";
const padding = Array.from({ length: 8 }, (_, index) => `export const pad${String(index)} = 0;\n`).join('');
export const source = (value: number): string => `export const value = ${String(value)};\n${padding}`;
export type Updates = Record<string, string | null>;
export interface Repo {
  root: string; working: string; git: Git; hub: Hub; readonly head: string; initial: string;
  commit(message: string, updates?: Updates, parents?: readonly string[]): Promise<string>;
  change(commit?: string): Promise<Change>;
}

export async function temporary(): Promise<string> {
  const root = resolve('target-workspace/rehearse-test-tmp');
  await mkdir(root, { recursive: true });
  return mkdtemp(join(root, 'case-'));
}

export async function writeUpdates(root: string, updates: Updates): Promise<void> {
  for (const [file, content] of Object.entries(updates)) {
    const path = join(root, file);
    if (content === null) await rm(path, { force: true });
    else { await mkdir(dirname(path), { recursive: true }); await writeFile(path, content); }
  }
}

export async function withDirectory<T>(action: (root: string) => Promise<T>): Promise<T> {
  const root = await temporary();
  try { return await action(root); }
  finally { await rm(root, { recursive: true, force: true }); }
}

async function createRepo(root: string): Promise<Repo> {
  const working = join(root, 'working');
  await mkdir(working);
  const path = join(root, 'hub.git');
  const redact = createRedactor([]);
  let clock = Date.now() - 86_400_000;
  const git = createGit({ gitDir: path, workTree: working, redact, runner: options => runProcess({ ...options,
    env: { ...options.env, GIT_AUTHOR_DATE: new Date(clock).toISOString(), GIT_COMMITTER_DATE: new Date(clock).toISOString() } }) });
  await createGit({ gitDir: path, redact }).run(['init', '--bare', '--initial-branch=main']);
  await git.run(['remote', 'add', 'origin', working]);
  let head = '';
  const commit: Repo['commit'] = async (message, updates = {}, parents = head ? [head] : []) => {
    await writeUpdates(working, updates);
    await git.run(['add', '--all']);
    const tree = (await git.run(['write-tree'])).trim();
    clock += 1000;
    head = (await git.run(['-c', 'user.name=Tester', '-c', 'user.email=test@localhost', 'commit-tree', tree,
      ...parents.flatMap(parent => ['-p', parent]), '-m', message])).trim();
    await git.run(['update-ref', 'HEAD', head]);
    return head;
  };
  const initial = await commit('initial', { 'src/a.mjs': source(1), 'test/a.mjs': oldTest });
  const hub = await Hub.open({ path, origin: working, redact });
  const change: Repo['change'] = async (sha = head) => {
    const info = await commitInfo(hub, sha);
    const parent = info.parents[0] ?? initial;
    const files = (await git.run(['diff', '--name-only', '--no-renames', '-z', parent, sha, '--'])).split('\0').filter(Boolean);
    return { name: `c-${sha.slice(0, 10)}`, commit: sha, parent, merge: info.parents.length > 1, date: info.date,
      author: info.author, title: info.title, pr: null, files: fileRoles(files, target), flaw: null, flawFrom: null, releasedIn: null, packages: false };
  };
  return { root, working, git, hub, initial, get head() { return head; }, commit, change };
}

export async function withRepo<T>(action: (repo: Repo) => Promise<T>): Promise<T> {
  return withDirectory(async root => action(await createRepo(root)));
}

export async function withFolder<T>(repo: Repo, commit: string, action: (folder: Folder) => Promise<T>): Promise<T> {
  const folder = await repo.hub.folder(commit, { root: join(repo.root, 'folders'), label: 'case' });
  try { return await action(folder); }
  finally {
    const closed = await repo.hub.close(folder);
    if (!closed.removed) throw new Error(closed.reason);
  }
}

export async function withChange<T>(action: (repo: Repo, change: Change) => Promise<T>): Promise<T> {
  return withRepo(async repo => {
    const sha = await repo.commit('fix (#42)', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    return action(repo, await repo.change(sha));
  });
}
