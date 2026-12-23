import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { loadConfig } from '../../src/config.js';
import { acquireInstanceLock, openDurable, ShiftLog, Verdict, type Json, type Step } from '../../src/durable/index.js';
import type { Hub } from '../../src/git/hub.js';
import type { Change } from '../../src/changes/history.js';
import type { PipelineContext, Tools } from '../../src/pipeline/tools.js';
import { evidenceName, json, value } from '../../src/pipeline/state.js';
import { branchName, keptName } from '../../src/pipeline/names.js';
import type { Steps } from '../../src/pipeline/steps.js';
import { createRedactor } from '../../src/redact.js';
import { target } from './repo.js';
import { baseCommit, finalCommit, readyFacts, rewriteResult } from './pipeline-data.js';

export type Scenario = 'ready' | 'unwitnessed' | 'tangled' | 'brings_back' | 'gave_up' | 'not_checked';
export interface WorldOptions {
  scenarios?: Scenario[]; controls?: number[]; durationHours?: number; canary?: 'OK' | 'ERROR'; retrySleepMs?: number;
  onStep?(name: string, step: string, attempt: number): void | Promise<void>;
}
export async function optional(path: string): Promise<Json | undefined> {
  try { return value<Json>(JSON.parse(await readFile(path, 'utf8'))); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}
export async function nightWorld(root: string, options: WorldOptions = {}) {
  await mkdir(root, { recursive: true });
  const lock = acquireInstanceLock(join(root, 'lock.db'));
  let time = Date.parse('2030-01-01T00:00:00Z');
  const clock: Tools['clock'] = { now: () => new Date(time), sleep: (ms, signal) => {
    signal?.throwIfAborted(); time += ms; return Promise.resolve();
  } };
  const durable = await openDurable({ lock, file: join(root, 'state.db'), clock: () => clock.now(),
    outcomes: ['ready', 'unwitnessed', 'tangled', 'brings_back', 'gave_up', 'not_checked'],
    sleep: (ms, signal) => clock.sleep(options.retrySleepMs ?? ms, signal) });
  const scenarios = options.scenarios ?? ['ready'];
  const changes: Change[] = scenarios.map((scenario, index) => ({ ...readyFacts().change,
    commit: (index + 1).toString(16).padStart(40, '0').split('').reverse().join(''),
    name: 'c-' + (index + 1).toString(16).padEnd(10, '0'), pr: 100 + index,
    title: scenario, packages: scenario === 'not_checked',
    date: new Date(time - index * 1000).toISOString(),
  }));
  const config = { ...loadConfig({}, root), targetRepoPath: join(root, 'workspace'),
    shiftDurationHours: options.durationHours ?? 0.1, workers: 1, maxAttemptsPerChange: 2 };
  const refs = join(root, 'refs'); await mkdir(refs, { recursive: true });
  const hub = value<Hub>({ path: join(root, 'hub.git'),
    git: { run: (args: string[]) => Promise.resolve(args.includes('rev-parse') ? baseCommit : '') },
    fetch: () => Promise.resolve(), fetchTags: () => Promise.resolve(), recover: () => Promise.resolve(['Recovered the hub']),
    kept: async (name: string) => value<string | undefined>(await optional(join(refs, name))),
    keep: async (name: string, commit: string) => { await writeFile(join(refs, name), JSON.stringify(commit)); },
    folder: async (commit: string, input: { root: string; label: string }) => {
      const path = join(input.root, input.label + '-folder'); await mkdir(path, { recursive: true }); return { path, commit };
    },
    snapshot: () => Promise.resolve({ commit: finalCommit, tree: finalCommit, changed: ['src/lib/ripcord-canary.js'], ignored: [], ignoredComplete: true }),
    close: async (folder: { path: string }) => { await rm(folder.path, { recursive: true, force: true }); return { removed: true }; },
  });
  const baseline = { files: [], checks: [], redChecks: [], knownRed: [], unstable: [], excluded: [] };
  const pullsFile = join(root, 'pulls.json');
  const pulls = async () => value<ReturnType<typeof readyFacts>['pull'][]>(await optional(pullsFile) ?? []);
  const sequenceFile = join(root, 'pull-number.json');
  let pendingPull: Promise<unknown> = Promise.resolve();
  const exclusivePull = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = pendingPull.then(operation);
    pendingPull = result.catch(() => undefined);
    return result;
  };
  const tools: Tools = {
    config, target, durable, clock, hub, redact: createRedactor([]), randomId: randomUUID,
    workspace: { hub, prepare: () => Promise.resolve({ hash: 'deps', root: join(root, 'folders'), nodeModules: join(root, 'deps') }), sweep: () => Promise.resolve([]) },
    log: new ShiftLog(join(root, 'shift.log')), evidence: {
      write: async (path, content) => {
        const file = join(root, 'evidence', path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, JSON.stringify(content)); return path;
      },
      read: async path => json(JSON.parse(await readFile(join(root, 'evidence', path), 'utf8'))),
    },
    endProcessesUnder: () => Promise.resolve({ ended: [], survived: [], foreign: [] }),
    files: { mkdir, readFile, writeFile }, tirion: () => Promise.reject(new Error('Use scripted steps')),
    suite: { runSuite: () => Promise.resolve({ files: [] }), runWitness: () => Promise.reject(new Error('Use scripted witness')),
      measureBaseline: () => Promise.resolve(baseline) },
    gitUndo: () => Promise.reject(new Error('Use scripted probe')), undoTests: () => Promise.reject(new Error('Use scripted tests')),
    checkTests: () => Promise.reject(new Error('Use scripted tests')), traceOf: () => Promise.reject(new Error('Use scripted trace')),
    changes: { listChanges: () => Promise.resolve({ changes, excluded: {} }), commitInfo: () => Promise.reject(new Error('No commit lookup')),
      blame: () => Promise.resolve([]), readVersion: () => Promise.resolve(null) },
    crew: { matchAdvisory: () => Promise.resolve({ matches: [], unchecked: [] }), spent: () => ({ microDollars: 0, unknownCalls: 0 }), spentMicros: () => 0, rankChanges: inputs => Promise.resolve({ order: inputs.map(input => ({ name: input.name, why: 'script' })), source: 'crew', repaired: [] }),
      planUndo: () => Promise.reject(new Error('Use scripted plan')), inspectUndo: () => Promise.resolve({ verdict: 'no_objection', sawWholeDiff: true, traceId: 'trace' }),
      writeHeadline: () => Promise.resolve({ headline: 'Night', sentence: 'Checks finished.', source: 'template' }) },
    lessons: { recall: () => Promise.resolve([]), remember: input => Promise.resolve({ id: input.key, text: input.text, files: [...input.files] }), close: () => Promise.resolve() },
    github: {
      securityAdvisories: () => Promise.resolve([]),
      reopenPullRequest: (number, head) => exclusivePull(async () => {
        const pull = (await pulls()).find(pull => pull?.number === number);
        if (!pull || pull.headRefOid !== head) throw new Error('Pull request head does not match');
        return pull;
      }),
      reanalyse: (number, head) => tools.github.reopenPullRequest(number, head),
      mergePullRequest: () => Promise.reject(new Error('Never merge overnight')), branchHead: () => Promise.resolve(''), pushBranch: () => Promise.resolve(),
      ensurePullRequest: input => exclusivePull(async () => {
        const original = readyFacts().pull;
        if (!original) throw new Error('Missing fixture pull request');
        const saved = (await pulls()).filter(pull => pull !== null);
        const existing = saved.find(pull => pull.headRefName === input.branch);
        const previous = value<number>(await optional(sequenceFile) ?? Math.max(0, ...saved.map(pull => pull.number)));
        const number = existing?.number ?? previous + 1;
        await writeFile(sequenceFile, JSON.stringify(Math.max(number, previous)));
        const pull = { ...original, number, headRefOid: input.head, headRefName: input.branch, baseRefName: input.base, isDraft: input.draft };
        await writeFile(pullsFile, JSON.stringify([...saved.filter(pull => pull.number !== number), pull])); return pull;
      }), openPullRequests: () => exclusivePull(async () => (await pulls()).filter(pull => pull !== null)),
      closePullRequest: number => exclusivePull(async () => { await writeFile(pullsFile, JSON.stringify((await pulls()).filter(pull => pull?.number !== number))); return 'CLOSED' as const; }) },
    sonar: { assertProject: () => Promise.resolve(), waitForPullRequest: () => Promise.resolve(),
      gate: () => Promise.resolve({ status: options.canary ?? 'ERROR', conditions: [], newLines: 7 }), issues: () => Promise.resolve([]) },
  };
  const actions = join(root, 'actions'); await mkdir(actions, { recursive: true });
  const step = (context: PipelineContext, id: string, attempt: number, run: () => unknown): Step => {
    const file = join(actions, `${context.change.name}-${String(attempt)}-${id}.json`);
    return { id, reconcile: () => optional(file), run: async () => {
      await options.onStep?.(context.change.name, id, attempt);
      const result = json(await run()); await writeFile(file, JSON.stringify(result), { flag: 'wx' }); return result;
    } };
  };
  const steps = scriptedSteps(tools, step, options.controls ?? []);
  return { tools, steps, changes, clock, durable, advance: (ms: number) => { time += ms; },
    addItem: async (shift = 'night', index = 0) => {
      const change = changes[index]; if (!change) throw new Error('Missing fixture change');
      if (!durable.ledger.openShift('live')) durable.ledger.startShift({ id: shift, mode: 'live', baseCommit, plannedEnd: new Date(time + 3_600_000) });
      const path = await tools.evidence.write(evidenceName(shift, 'survey', 'baseline'), baseline);
      return durable.ledger.addItem({ shift, name: change.name, title: change.title, payload: json({ change, base: baseCommit, baseline: path }) });
    },
    close: async () => { await durable.close(); lock.release(); },
  };
}

type Script = (context: PipelineContext, id: string, attempt: number, run: () => unknown) => Step;
function scriptedSteps(tools: Tools, step: Script, controls: number[]): Steps {
  return {
    probeSteps: context => [step(context, 'revert', 0, () => ({ state: controls.includes((context.change.pr ?? 100) - 100) ? 'clean' : 'conflict',
      conflicts: { source: [], tests: [], other: [] }, commit: finalCommit })), step(context, 'witness', 0, () => controls.includes((context.change.pr ?? 100) - 100) ? readyFacts().witness : null)],
    writeSteps: (context, attempt) => [step(context, 'plan', attempt, () => ({ files: context.change.files.source })),
      step(context, 'rewrite', attempt, () => rewriteResult()), step(context, 'tests', attempt, async () => {
        await tools.hub.keep(keptName(context.shift.id, context.change.commit, 'final', attempt), finalCommit);
        return { commit: finalCommit, evidence: 'night/change/tests.json', tirion: null };
      })],
    proveSteps: (context, attempt) => proofSteps(context, attempt, step),
  };
}
function proofSteps(context: PipelineContext, attempt: number, step: Script): Step[] {
  const scenario = context.change.title;
  return [step(context, 'trace', attempt, () => {
    if (scenario === 'gave_up') throw new Verdict({ reason: 'A line of the change remains',
      trace: { left: [{ file: 'src/a.mjs', line: 7, text: 'const feature = true;' }], untraceable: [] } });
    return readyFacts().trace;
  }), step(context, 'suite', attempt, () => {
    const witness = readyFacts().witness;
    if (scenario === 'unwitnessed' && witness) return { ...witness, noticed: [], noticedCount: 0, verdict: 'silent' };
    if (scenario === 'tangled' && witness) throw new Verdict({ witness: { ...witness, verdict: 'tangled',
      damage: [{ age: 'later', commit: 'e'.repeat(40), title: 'Normalize a body content key mapped to a false schema (#7388)',
        file: 'test/body.test.js', key: 'test/body.test.js: false schema', test: { name: 'Normalize a body content key mapped to a false schema' } }], checks: [] } });
    return witness;
  }), step(context, 'inspect', attempt, () => readyFacts().inspection), step(context, 'publish', attempt, () => context.tools.github.ensurePullRequest({
    branch: branchName(context.change.commit), base: context.tools.target.baseBranch, head: finalCommit,
    title: 'Scripted rollback', body: 'Scripted evidence', draft: context.change.flaw !== null,
  })),
  step(context, 'sonar', attempt, () => {
    const gate = readyFacts().gate;
    if (scenario === 'brings_back' && gate) throw new Verdict({ gate: { ...gate, gate: { ...gate.gate, status: 'ERROR' },
      issues: [{ type: 'BUG', rule: 'bug', message: 'A bug returns', file: 'src/a.mjs', line: 1 }] } });
    return gate;
  })];
}
