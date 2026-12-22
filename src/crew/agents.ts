import { agent, createOmega } from '@future-agi/omega-sdk';
import { createSpendBudgetLedger, createSpendBudgetedModelProvider, OmegaSpendBudgetExceededError } from '@future-agi/omega-core';
import { inspectionAnswer } from './inspection.js';
import type { Git } from '../git/git.js';
import { Unavailable } from '../durable/errors.js';
import { errorSummary } from './errors.js';
import { createModels } from './models.js';
import { bounded, runOptions, throwIfStopped } from './run.js';
import { cutLines, dataInstruction, repositoryInput } from './prompts.js';
import { inspectionSchema, jsonSchema, planSchema } from './schemas.js';
import { fileAt, isGitOutputLimit, MissingRepositoryFile, readOnlyTools, requirePath } from './tools.js';
import { matchAdvisory } from './advisories.js';
import { rankChanges, rankingFallback } from './ranking.js';
import { templateHeadline, writeHeadline } from './headline.js';
import type { Crew, CrewDeps, InspectInput, Inspection, PlanInput } from './types.js';
export type { Crew, CrewDeps, CrewConfig, CrewRunOptions, CrewSpend, RankInput, PlanInput, InspectInput, HeadlineFacts, PriceTable } from './types.js';

export function createCrew(deps: CrewDeps): Crew {
  const { options, providers, spentMicros, spent } = createModels(deps.config, deps.providers, deps.traceFile);
  return {
    spentMicros, spent,
    matchAdvisory: (advisory, changes, readDiff, control = {}) => bounded(4, control,
      () => matchAdvisory(advisory, changes, readDiff, deps.config, callOptions(options, providers, 8_000))),
    rankChanges: (changes, control = {}) => bounded(4, control, () => rankChanges(changes, deps.config, callOptions(options, providers, 16_000)),
      error => ({ ...rankingFallback(changes), reason: error.message })),
    planUndo: (input, control = {}) => bounded(5, control, () => planUndo(deps, input, options)),
    inspectUndo: (input, control = {}) => bounded(5, control, () => inspectUndo(deps, input, callOptions(options, providers, 8_000))),
    writeHeadline: (facts, control = {}) => bounded(2, control, () => writeHeadline(facts, deps.config, callOptions(options, providers, 8_000)),
      error => ({ ...templateHeadline(facts), reason: error.message })),
  };
}

type Options = ReturnType<typeof createModels>['options'];

function callOptions(options: Options, providers: ReturnType<typeof createModels>['providers'], reserveOutputTokens: number): Options {
  const policy = { ...options.spendBudget, reserveOutputTokens };
  const ledger = createSpendBudgetLedger({ policy });
  return { ...options, spendBudget: policy,
    providers: providers.map(provider => createSpendBudgetedModelProvider(provider, ledger, runOptions())) };
}

async function planUndo(deps: CrewDeps, input: PlanInput, options: Options) {
  const app = createOmega({ ...options, agents: [agent({ name: 'planner', model: deps.config.model,
    tools: readOnlyTools(deps.hub.git, [input.base, input.change.commit, input.change.parent, ...input.laterCommits.map(commit => commit.commit)]),
    output: jsonSchema(planSchema, 'input'), instructions: `${dataInstruction} Write a rollback brief: mustGo is what this change added, mustStay is independent later work, trap is the main mistake to avoid. Only name allowedFiles in files. Read the change, conflict, later commits and feedback. Use nonempty strings.` })] });
  try {
    const result = await app.runJson('planner', repositoryInput({ ...input, diff: cutLines(input.diff),
      conflict: input.conflict === null ? null : cutLines(input.conflict),
      laterCommits: input.laterCommits.map(commit => ({ ...commit, diff: cutLines(commit.diff) })) }), { ...runOptions(), maxRepairs: 1, maxToolCalls: 12 });
    const plan = planSchema.parse(result.value);
    return { ...plan, files: [...new Set(plan.files.filter(file => input.allowedFiles.includes(file)))], traceId: result.run.traceId };
  } catch (error) {
    throwIfStopped();
    if (error instanceof OmegaSpendBudgetExceededError || error instanceof Unavailable) throw error;
    if (error instanceof Error && error.message.startsWith('Model request failed:')) throw error;
    throw new Error(`Planner output was unusable after one retry: ${errorSummary(error, deps.config.apiKey)}`);
  }
}

function checkedGit(original: Git) {
  const failures: unknown[] = [];
  const failed = Promise.withResolvers<never>();
  const git: Git = { ...original, async run(args, options) {
    try { return await original.run(args, options); }
    catch (error) {
      if (args[0] !== '--literal-pathspecs' || args[1] !== 'grep' || !isGitOutputLimit(error)) {
        failures.push(error);
        failed.reject(error);
      }
      throw error;
    }
  } };
  return { git, failed: failed.promise, check() { if (failures.length) throw failures[0]; } };
}

async function fileHasLine(git: Git, commit: string, file: string, line: number): Promise<boolean> {
  try {
    const content = await fileAt(git, commit, file);
    const lines = content.endsWith('\n') ? content.slice(0, -1).split('\n') : content.split('\n');
    return content.length > 0 && line <= lines.length;
  } catch (error) {
    if (error instanceof MissingRepositoryFile) return false;
    throw error;
  }
}

async function objectionLocation(git: Git, input: InspectInput, output: unknown): Promise<{ side?: 'candidate' | 'base'; problem?: string }> {
  const parsed = inspectionSchema.parse(output);
  if (parsed.verdict === 'no_objection') return {};
  const place = `line ${String(parsed.line)} in ${parsed.file}`;
  try { requirePath(parsed.file); }
  catch { return { problem: `${place} is not a repository file location` }; }
  for (const side of ['candidate', 'base'] as const) {
    if (await fileHasLine(git, input[side], parsed.file, parsed.line)) return { side };
  }
  return { problem: `line ${String(parsed.line)} does not exist in ${parsed.file} in the candidate or base` };
}

async function inspectUndo(deps: CrewDeps, input: InspectInput, options: Options): Promise<Inspection> {
  const changeDiff = cutLines(input.changeDiff);
  const rollbackDiff = cutLines(input.rollbackDiff);
  const sawWholeDiff = changeDiff === input.changeDiff && rollbackDiff === input.rollbackDiff;
  const notice = sawWholeDiff ? '' : 'The diff was cut after 60,000 characters; use the tools to read the rest\n';
  const prompt = notice + repositoryInput({ ...input, changeDiff, rollbackDiff });
  let request = prompt;
  let withdrawn: string | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const review = checkedGit(deps.hub.git);
    const app = createOmega({ ...options, agents: [agent({ name: 'inspector', model: deps.config.inspectorModel,
      tools: readOnlyTools(review.git, [input.base, input.candidate, input.change.commit]), output: jsonSchema(inspectionSchema),
      instructions: `${dataInstruction} The return of the old behaviour is the goal of an undo. Do not object to it. Object only when something is lost or broken that this change did not add, for example a later fix. Read files at the base commit, the candidate and the change. Return exactly one JSON object: no_objection or an objection with a real file and line in the candidate or base, and a concrete failingCase. A rollback may have deleted the file or line, so use the base to locate lost content. You can only reject, never certify a rollback.` })] });
    try {
      const { parsed, traceId, withdrawn: unusableWithdrawal } = await Promise.race([inspectionAnswer(app, request), review.failed]);
      withdrawn = [withdrawn, unusableWithdrawal].filter(value => value !== undefined).join('\n') || undefined;
      review.check();
      const location = await objectionLocation(review.git, input, parsed);
      if (!location.problem) return { ...parsed, ...location, sawWholeDiff, traceId,
        ...(parsed.verdict === 'no_objection' && withdrawn !== undefined ? { withdrawn } : {}) };
      const text = `${location.problem}. Inspector claimed: ${JSON.stringify(parsed)}`;
      if (attempt === 1) return { verdict: 'unproven_objection', text, sawWholeDiff, traceId };
      withdrawn = [withdrawn, text].filter(value => value !== undefined).join('\n');
      request = `${prompt}\n${repositoryInput(text)}\nCorrect the claimed location or return no_objection.`;
    } finally { review.check(); }
  }
  throw new Error('Inspection ended without an answer');
}
