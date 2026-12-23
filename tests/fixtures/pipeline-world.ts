import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, vi } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { acquireInstanceLock, openDurable, Verdict, type Json, type Results, type Step } from '../../src/durable/index.js';
import { assertJson } from '../../src/durable/json.js';
import { createTools, type AttemptContext, type Tools } from '../../src/pipeline/tools.js';
import { branchName, commitAuthor, keptName } from '../../src/pipeline/names.js';
import type { TirionOptions, TirionResult } from '../../src/tirion/runner.js';
import type { SonarGate, SonarIssue } from '../../src/sonar/client.js';
import type { Inspection } from '../../src/crew/types.js';
import type { PullRequest } from '../../src/github/github.js';
import { source, oldTest, target, withRepo, writeUpdates, type Repo } from './repo.js';

export const testBase = `import { value } from '../src/a.mjs';\n${oldTest.replace('assert.equal(1, 1)', "assert.equal(typeof value, 'number')")}`;
export const noticingTest = "test('notices feature', () => { assert.equal(value, 2); });\n";
export interface World {
  repo: Repo; context: AttemptContext; tools: Tools;
  state: {
    kind: TirionResult['kind']; micros: number | null; inspection: Inspection; gate: SonarGate; issues: SonarIssue[];
    pulls: PullRequest[]; head: string; task: string[]; edits: string[][]; calls: number;
    edit: (options: TirionOptions) => Promise<void>;
  };
}

export async function execute(steps: readonly Step[], initial: Results = {}): Promise<Record<string, Json>> {
  const results = { ...initial };
  for (const step of steps) results[step.id] = await step.run(results);
  return results;
}

export function step(steps: readonly Step[], name: string): Step {
  const found = steps.find(entry => entry.id === name);
  if (!found) throw new Error(`Missing step ${name}`);
  return found;
}

export async function noFolders(world: World): Promise<void> {
  const entries = await readdir(world.context.prepared.root);
  expect(entries).toEqual(['.ripcord-folders']);
}

type PrepareBase = (repo: Repo) => Promise<string>;

async function worldOf(repo: Repo, prepareBase?: PrepareBase): Promise<{ world: World; close(): Promise<void> }> {
  await repo.commit('fixture test imports', { 'test/a.mjs': testBase });
  const sha = await repo.commit('Feature (#7381)', { 'src/a.mjs': source(2), 'test/a.mjs': testBase + noticingTest });
  const change = { ...await repo.change(sha), pr: 7381 };
  const base = prepareBase ? await prepareBase(repo) : sha;
  const root = join(repo.root, 'folders');
  await mkdir(root, { recursive: true });
  const prepared = { hash: 'fixture', root, nodeModules: join(repo.root, 'node_modules') };
  const lock = acquireInstanceLock(join(repo.root, 'lock.db'));
  const durable = await openDurable({ lock, file: join(repo.root, 'state.db'), outcomes: ['ready', 'not_checked'], sleep: () => Promise.resolve() });
  try {
    const state: World['state'] = { kind: 'finished', micros: 17, inspection: { verdict: 'no_objection', sawWholeDiff: true, traceId: 'trace' },
      gate: { status: 'OK', conditions: [], newLines: 1 }, issues: [], pulls: [], head: '', task: [], edits: [], calls: 0,
      edit: async options => { await writeUpdates(options.folder, { 'src/a.mjs': source(1) }); } };
    const tools = await makeTools(repo, prepared, durable, state);
    const shift = durable.ledger.startShift({ id: 'shift-1', mode: 'drill', baseCommit: base, plannedEnd: new Date(Date.now() + 3600_000) });
    const item = durable.ledger.addItem({ shift: shift.id, name: change.name, title: change.title, payload: null });
    const baseline = await tools.suite.measureBaseline({ hub: repo.hub, base, root, target, nodeModules: prepared.nodeModules });
    const context: AttemptContext = { item, shift, change, base, baseline, prepared, tools, attempt: 1, feedback: undefined };
    return { world: { repo, context, tools, state }, close: async () => { await durable.close(); lock.release(); } };
  } catch (error) { await durable.close(); lock.release(); throw error; }
}

async function makeTools(repo: Repo, prepared: AttemptContext['prepared'], durable: Tools['durable'], state: World['state']): Promise<Tools> {
  const crew: Tools['crew'] = {
    matchAdvisory: () => Promise.resolve({ matches: [], unchecked: [] }),
    spentMicros: () => 0, spent: () => ({ microDollars: 0, unknownCalls: 0 }), rankChanges: vi.fn(), writeHeadline: vi.fn(),
    planUndo: vi.fn<Tools['crew']['planUndo']>(input => Promise.resolve({ mustGo: ['feature'], mustStay: ['old test'], trap: 'keep independent work', files: input.allowedFiles, traceId: 'plan' })),
    inspectUndo: vi.fn<Tools['crew']['inspectUndo']>(() => Promise.resolve(state.inspection)),
  };
  const github: Tools['github'] = {
    securityAdvisories: () => Promise.resolve([]),
    reopenPullRequest: vi.fn<Tools['github']['reopenPullRequest']>((number, head) => {
      const current = state.pulls.find(pull => pull.number === number);
      return Promise.resolve(current ?? { number, state: 'OPEN', headRefOid: head, headRefName: 'ripcord/undo-fixture',
        baseRefName: 'main', isDraft: false, isCrossRepository: false, url: `https://github.com/test/repository/pull/${String(number)}` });
    }),
    reanalyse: vi.fn<Tools['github']['reanalyse']>((number, head) => github.reopenPullRequest(number, head)),
    branchHead: vi.fn<Tools['github']['branchHead']>(() => Promise.resolve(state.head)),
    pushBranch: vi.fn<Tools['github']['pushBranch']>(input => { state.head = input.commit; return Promise.resolve(); }),
    ensurePullRequest: vi.fn<Tools['github']['ensurePullRequest']>(input => {
      const pull: PullRequest = { number: 12, state: 'OPEN', headRefOid: input.head, headRefName: input.branch, baseRefName: input.base,
        isDraft: input.draft, isCrossRepository: false, url: 'https://github.com/test/repository/pull/12' };
      state.pulls = [pull]; return Promise.resolve(pull);
    }), openPullRequests: vi.fn<Tools['github']['openPullRequests']>(() => Promise.resolve(state.pulls)), closePullRequest: vi.fn<Tools['github']['closePullRequest']>().mockResolvedValue('CLOSED'), mergePullRequest: vi.fn(),
  };
  const sonar: Tools['sonar'] = { assertProject: vi.fn(), waitForPullRequest: vi.fn(), gate: vi.fn<Tools['sonar']['gate']>(() => Promise.resolve(state.gate)), issues: vi.fn<Tools['sonar']['issues']>(() => Promise.resolve(state.issues)) };
  const tirion: Tools['tirion'] = vi.fn<Tools['tirion']>(async options => {
    state.calls++; state.task.push(options.task); state.edits.push([...options.edit]);
    await state.edit(options);
    options.onUsage?.(state.micros);
    return { kind: state.kind, sessionId: 'sess_aabbcc', finalText: 'Removed the feature. Kept the old test.', toolCalls: [{ name: 'edit' }],
      denials: [], sandboxDegraded: false, lingering: false, durationMs: 1000,
      usage: { run: { tokens: 10, microDollars: state.micros }, session: { tokens: 10, microDollars: state.micros } } };
  });
  return createTools(loadConfig({}, repo.root), target, { durable, stateRoot: join(repo.root, 'state'), crew, github, sonar, tirion,
    workspace: { hub: repo.hub, prepare: () => Promise.resolve(prepared), sweep: () => Promise.resolve([]) },
    lessons: { recall: () => Promise.resolve([]), remember: vi.fn(), close: vi.fn() } });
}

export async function withWorld(action: (world: World) => Promise<void>, prepareBase?: PrepareBase): Promise<void> {
  await withRepo(async repo => {
    const opened = await worldOf(repo, prepareBase);
    try { await action(opened.world); }
    finally { await opened.close(); }
  });
}

export async function verdictOf(operation: unknown): Promise<Record<string, Json>> {
  try { await operation; }
  catch (error) {
    if (!(error instanceof Verdict)) throw error;
    const value = error.evidence;
    assertJson(value);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected verdict object');
    return value;
  }
  throw new Error('Expected a verdict');
}

export async function written(world: World): Promise<Record<string, Json>> {
  const { tools, context } = world;
  const candidate = await tools.hub.compose({ base: context.base, take: [{ from: context.change.parent, paths: context.change.files.source }],
    message: 'candidate', author: commitAuthor });
  const final = await tools.hub.compose({ base: context.base, take: [{ from: candidate.commit, paths: context.change.files.source },
    { from: context.change.parent, paths: context.change.files.tests }], message: `Undo fixture\n\nRipcord-Change: ${context.change.commit}\n`, author: commitAuthor });
  await tools.hub.keep(keptName(context.shift.id, context.change.commit, 'git-undo'), final.commit);
  return { rewrite: { commit: candidate.commit, words: 'Undo.', sessionId: 'sess_aabbcc', toolCalls: 1, refused: 0, minutes: 1, micros: 17, evidence: 'shift/change/run.json' },
    tests: { commit: final.commit, evidence: 'shift/change/tests.json', tirion: null } };
}

export function publishedHead(world: World): string {
  return branchName(world.context.change.commit);
}
