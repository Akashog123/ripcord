import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Config } from '../config.js';
import { priceTableFor } from '../model-prices.js';
import { listChanges, commitInfo, type Change } from '../changes/history.js';
import { createCrew } from '../crew/agents.js';
import type { Crew, Inspection, Plan, PriceTable } from '../crew/types.js';
import { Lessons, ShiftLog, sleep, type Json, type openDurable, type Shift, type WorkItem } from '../durable/index.js';
import { parseJson, redactJson } from '../durable/json.js';
import type { Hub } from '../git/hub.js';
import { createGitHub, type GitHub, type PullRequest } from '../github/github.js';
import { endProcessesUnder } from '../process/leftovers.js';
import { createRedactor, type Redactor } from '../redact.js';
import type { Baseline } from '../rehearse/baseline.js';
import { measureBaseline } from '../rehearse/baseline.js';
import { blame, readVersion } from '../rehearse/git-data.js';
import { checkTests, type Recounted } from '../rehearse/own-tests.js';
import { gitUndo, type UndoResult } from '../rehearse/revert.js';
import { runSuite } from '../rehearse/suite.js';
import { traceOf, type Trace } from '../rehearse/trace.js';
import { undoTests } from '../rehearse/undo-tests.js';
import { runWitness, type SuiteNumbers, type Witness } from '../rehearse/witness.js';
import { createSonarClient, type SonarClient, type SonarGate, type SonarIssue } from '../sonar/client.js';
import { resolveSonarHost } from '../sonar/host.js';
import { type Target } from '../target/target.js';
import { Workspace, type Prepared } from '../target/workspace.js';
import { runTirion } from '../tirion/runner.js';
import { crewReservation } from './meter.js';

export type Durable = Awaited<ReturnType<typeof openDurable>>;
export type Clock = { now(): Date; sleep: typeof sleep };
export interface Evidence {
  write(path: string, value: unknown): Promise<string>;
  read(path: string): Promise<Json>;
}
export interface ProbeResult {
  state: UndoResult['state']; conflicts: UndoResult['conflicts']; documents?: string[]; commit: string | null; disputed?: string[];
}
export interface WitnessResult {
  verdict: Witness['verdict']; same: number; noticedCount: number; noticed: { file: string; name: string }[];
  damage: Witness['damage']; checks: Witness['checks']; suite: SuiteNumbers; evidence: string; checkMinutes?: number;
}
export interface RewriteResult {
  commit: string; words: string; sessionId: string; toolCalls: number; refused: number;
  minutes: number; micros: number; evidence: string; files?: number; kind?: string; costKnown?: boolean;
}
export interface TestsResult { commit: string; evidence: string; tirion: RewriteResult | null; recounted?: Recounted[] }
export interface GateResult { commit: string; gate: SonarGate; issues: SonarIssue[]; evidence: string; pull?: PullRequest; reanalyses?: number }
export interface AttemptFacts {
  number: number; result: 'passed' | 'failed' | 'stopped'; step: string | null;
  why: string | null; evidence: Json; minutes: number; rewrite: RewriteResult | null; final: string | null;
}
export interface ItemFacts {
  recounted?: Recounted[];
  sonarReanalyses?: number;
  base?: string; change: Change; undo: ProbeResult | null; witness: WitnessResult | null; attempts: AttemptFacts[];
  lastEvidence: Json; lastStep: string | null; flaw: string | null; pull: PullRequest | null;
  gate: GateResult | null; trace: Trace | null; inspection: Inspection | null;
  final: string | null; writtenByTirion: boolean;
  status: 'pending' | 'verified' | 'exhausted' | 'poisoned' | 'unavailable';
  unavailable: string | null; ended: boolean; budgetExceeded: boolean; started?: boolean;
  canary: 'rejected' | 'not_rejected' | 'unknown';
  micros: number; minutes: number; lessonsUsed: string[]; testedAt: string | null; checkMinutes: number | null;
}
export interface Tools {
  config: Config; target: Target; workspace: Pick<Workspace, 'hub' | 'prepare' | 'sweep'>; hub: Hub;
  durable: Durable; tirion: typeof runTirion;
  github: Pick<GitHub, 'securityAdvisories' | 'branchHead' | 'pushBranch' | 'ensurePullRequest' | 'openPullRequests' | 'closePullRequest' | 'mergePullRequest' | 'reopenPullRequest' | 'reanalyse'> & Partial<Pick<GitHub, 'pullRequest' | 'pullRequests' | 'commitMessage' | 'commitCommitter'>>;
  sonar: Pick<SonarClient, 'assertProject' | 'waitForPullRequest' | 'gate' | 'issues'>;
  crew: Crew; lessons: Pick<Lessons, 'recall' | 'remember' | 'close'>; clock: Clock;
  log: Pick<ShiftLog, 'append' | 'appendLine' | 'resume'>; evidence: Evidence; redact: Redactor;
  randomId(): string;
  suite: { runSuite: typeof runSuite; runWitness: typeof runWitness; measureBaseline: typeof measureBaseline };
  gitUndo: typeof gitUndo; undoTests: typeof undoTests; checkTests: typeof checkTests; traceOf: typeof traceOf;
  changes: { listChanges: typeof listChanges; commitInfo: typeof commitInfo; blame: typeof blame; readVersion: typeof readVersion };
  files: { readFile: typeof readFile; writeFile: typeof writeFile; mkdir: typeof mkdir };
  endProcessesUnder: typeof endProcessesUnder;
}
export interface CreateToolsOptions {
  durable: Durable; stateRoot?: string; traceFile?: string; priceTable?: PriceTable;
  workspace?: Tools['workspace']; tirion?: Tools['tirion']; github?: Tools['github']; sonar?: Tools['sonar'];
  crew?: Crew; lessons?: Tools['lessons']; clock?: Clock; log?: Tools['log']; evidence?: Evidence;
  suite?: Tools['suite']; randomId?: Tools['randomId'];
}
export interface PipelineContext {
  item: WorkItem; shift: Shift; change: Change; base: string; baseline: Baseline; prepared: Prepared;
  tools: Tools; signal?: AbortSignal;
}
export interface AttemptContext extends PipelineContext { attempt: number; feedback: Json | undefined }
export type { Change, Baseline, Prepared, Plan, Inspection, Json, Shift, WorkItem };

function evidencePath(path: string): string[] {
  const parts = path.split('/');
  if (parts.length < 3 || parts.some(part => !/^[a-z\d][a-z\d._-]*$/iu.test(part) || part.endsWith('.'))
    || parts.some(part => /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/iu.test(part))) {
    throw new Error('Evidence needs a relative shift/change/file path');
  }
  return parts;
}

async function evidenceDirectory(base: string, parts: readonly string[], create: boolean): Promise<void> {
  let directory = base;
  for (const part of ['', ...parts.slice(0, -1)]) {
    directory = join(directory, part);
    if (create) await mkdir(directory, { recursive: true });
    const entry = await lstat(directory);
    if (entry.isSymbolicLink() || !entry.isDirectory()) throw new Error('Evidence directories must not be links');
  }
}

async function refuseEvidenceLink(path: string): Promise<void> {
  try {
    if ((await lstat(path)).isSymbolicLink()) throw new Error('Evidence files must not be links');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
}

export function createEvidence(root: string, redact: Redactor = createRedactor([])): Evidence {
  const base = resolve(root);
  return {
    async write(path, value) {
      const parts = evidencePath(path);
      const text = JSON.stringify(redactJson(value, redact));
      const destination = join(base, ...parts);
      await evidenceDirectory(base, parts, true);
      await refuseEvidenceLink(destination);
      const temporary = `${destination}.${randomUUID()}.tmp`;
      try {
        const file = await open(temporary, 'wx', 0o600);
        try { await file.writeFile(text); await file.sync(); }
        finally { await file.close(); }
        await rename(temporary, destination);
      } finally { await rm(temporary, { force: true }); }
      return parts.join('/');
    },
    async read(path) {
      const parts = evidencePath(path);
      await evidenceDirectory(base, parts, false);
      const source = join(base, ...parts);
      await refuseEvidenceLink(source);
      return parseJson(await readFile(source, 'utf8'));
    },
  };
}

export async function createTools(config: Config, target: Target, options: CreateToolsOptions): Promise<Tools> {
  const root = resolve(options.stateRoot ?? '.ripcord');
  const redact = createRedactor(config.secrets);
  const workspace = options.workspace ?? await Workspace.open({ path: config.targetRepoPath, target, redact });
  const crew = options.crew ?? realCrew(config, workspace.hub, options);
  const lessons = options.lessons ?? await Lessons.open(join(root, 'lessons.sqlite'), target.repo, redact);
  return {
    config, target, workspace, hub: workspace.hub, durable: options.durable, tirion: options.tirion ?? runTirion,
    github: options.github ?? createGitHub({ fork: target.repo, hub: workspace.hub, redact }),
    sonar: options.sonar ?? createSonarClient({ project: target.sonarProject, hostUrl: resolveSonarHost(config.sonarHostUrl, target.sonarHost),
      ...(config.sonarToken === undefined ? {} : { token: config.sonarToken }) }),
    crew, lessons, clock: options.clock ?? { now: () => new Date(), sleep },
    log: options.log ?? new ShiftLog(join('runs', 'night-shift.log'), redact),
    evidence: options.evidence ?? createEvidence(join(root, 'evidence'), redact), redact,
    randomId: options.randomId ?? randomUUID,
    suite: options.suite ?? { runSuite, runWitness, measureBaseline },
    gitUndo, undoTests, checkTests, traceOf, changes: { listChanges, commitInfo, blame, readVersion },
    files: { readFile, writeFile, mkdir }, endProcessesUnder,
  };
}

function realCrew(config: Config, hub: Hub, options: CreateToolsOptions): Crew {
  if (!options.priceTable) throw new Error('Real crew requires an explicit model price table');
  return createCrew({ hub, ...(options.traceFile === undefined ? {} : { traceFile: options.traceFile }), config: {
    model: config.omegaModel, inspectorModel: config.omegaInspectorModel, maxRunUsd: crewReservation({ config }) / 1_000_000,
    priceTable: priceTableFor([config.omegaModel, config.omegaInspectorModel], options.priceTable), ...(config.omegaBaseUrl === undefined ? {} : { baseUrl: config.omegaBaseUrl }),
    ...(config.omegaApiKey === undefined ? {} : { apiKey: config.omegaApiKey }),
  } });
}
