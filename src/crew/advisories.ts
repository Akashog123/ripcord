import { agent, createOmega } from '@future-agi/omega-sdk';
import { CREW_TASK_LIMITS, CrewTaskError, defineCrew, OmegaSpendBudgetExceededError, type JsonObject, type JsonValue, type OmegaAppOptions } from '@future-agi/omega-core';
import { Unavailable } from '../durable/errors.js';
import type { PublishedAdvisory } from '../github/github.js';
import { changedLines } from '../changes/advisories.js';
import { BadAdvisoryAnswer, httpStatus, isModelDown, modelUnavailable } from './errors.js';
import { quote, dataInstruction, cutLines, crewInputLimit } from './prompts.js';
import { advisoryCheckerSchema, advisoryReaderSchema, jsonSchema } from './schemas.js';
import { runOptions, throwIfStopped } from './run.js';
import type { AdvisoryChange, AdvisoryComparison, AdvisoryMatch, CrewConfig, ReadAdvisoryDiff } from './types.js';

function preserveFailure(error: unknown): void {
  let current = error;
  for (let depth = 0; depth < 7 && current instanceof Error; depth += 1) {
    if (current instanceof OmegaSpendBudgetExceededError || current instanceof Unavailable) throw current;
    current = current.cause;
  }
}

function crewValue(value: JsonValue): JsonValue {
  let result = value;
  if (typeof value === 'string') result = value.length > CREW_TASK_LIMITS.inputString ? chunks(value) : value;
  else if (Array.isArray(value)) result = value.map(crewValue);
  else if (value !== null && typeof value === 'object') {
    result = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, crewValue(entry)]));
  }
  return result;
}

function crewInput(input: object): JsonObject {
  const data = JSON.parse(JSON.stringify(input)) as JsonObject;
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, crewValue(value)]));
}

function inputFits(input: object): boolean {
  const data = { input: crewInput(input) };
  if (JSON.stringify(data).length >= Math.min(crewInputLimit, CREW_TASK_LIMITS.inputs)) return false;
  let nodes = 0;
  function fits(value: JsonValue): boolean {
    if (++nodes > CREW_TASK_LIMITS.nodes) return false;
    if (value === null || typeof value !== 'object') return true;
    const entries = Object.values(value);
    return entries.length <= CREW_TASK_LIMITS.entries && entries.every(fits);
  }
  return fits(data);
}

async function question(app: ReturnType<typeof createOmega>, reader: boolean, input: object) {
  const schema = reader ? advisoryReaderSchema : advisoryCheckerSchema;
  try {
    const result = (await defineCrew({ app, tasks: [{ id: reader ? 'read' : 'check',
      agent: reader ? 'advisory-reader' : 'advisory-checker',
      description: `Compare this advisory and these changes as data:\n${quote('{input}')}`,
      expectedOutput: reader ? 'At most four exact names, or an empty names array.' : 'A changes array with name, fixes, quote and why.',
      outputSchema: jsonSchema(schema), maxRetries: 1,
    }] }).kickoff({ input: crewInput(input) }, runOptions())).output;
    return schema.parse(result);
  } catch (error) {
    throwIfStopped();
    preserveFailure(error);
    if (isModelDown(error)) throw modelUnavailable(error, 'Model service unavailable');
    const status = httpStatus(error);
    if (status === 400 || status === 422 || error instanceof CrewTaskError && error.code === 'validation_failed') {
      throw new BadAdvisoryAnswer('The advisory crew returned an unusable answer', { cause: error });
    }
    throw error;
  }
}

function chunks(text: string): string[] {
  return Array.from({ length: Math.ceil(text.length / 6000) }, (_, index) => text.slice(index * 6000, (index + 1) * 6000));
}

function proved(diff: string, quoted: string): boolean {
  const text = quoted.trim().replace(/^`([\s\S]*)`$/u, '$1');
  const quotes = text.split('\n').map(line => line.trim().replace(/^[+-]/u, '').trim()).filter(Boolean);
  const lines = changedLines(diff);
  const changed = new Set([...lines.added.split('\n'), ...lines.removed.split('\n')].map(line => line.trim()));
  return quotes.join('').length >= 12 && quotes.every(line => changed.has(line));
}

type Checked = ReturnType<typeof advisoryCheckerSchema.parse>['changes'];
function assess(names: string[], answers: Checked, diffs: Map<string, string>): AdvisoryComparison {
  const matches: AdvisoryMatch[] = [], unchecked: string[] = [];
  for (const name of names) {
    const answer = answers.find(answer => answer.name === name);
    if (answer === undefined) unchecked.push(`the checker gave no answer about ${name}`);
    else if (answer.fixes) {
      if (proved(diffs.get(name) ?? '', answer.quote)) matches.push({ name, quote: answer.quote, why: answer.why });
      else unchecked.push(`it may have been fixed by ${name}, but the quoted line is not in its diff`);
    }
  }
  return { matches, unchecked };
}

async function checkSelected(app: ReturnType<typeof createOmega>, advisory: PublishedAdvisory, names: string[], diffs: Map<string, string>) {
  const answers: Checked = [];
  const changes = names.map(name => ({ name, diff: chunks(diffs.get(name) ?? '') }));
  for (const batch of advisoryGroups(advisory, changes, 4)) {
    const allowed = new Set(batch.map(change => change.name));
    answers.push(...advisoryCheckerSchema.parse(await question(app, false, { advisory, changes: batch })).changes.filter(answer => allowed.has(answer.name)));
  }
  return answers;
}

function advisoryGroups<T>(advisory: PublishedAdvisory, changes: T[], maximum: number = CREW_TASK_LIMITS.entries): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  for (const change of changes) {
    if (!inputFits({ advisory, changes: [change] })) throw new BadAdvisoryAnswer('The advisory crew input is too large');
    if (batch.length && (batch.length >= maximum || !inputFits({ advisory, changes: [...batch, change] }))) {
      batches.push(batch);
      batch = [];
    }
    batch.push(change);
  }
  if (batch.length || !changes.length) batches.push(batch);
  return batches;
}

function readerChange(change: AdvisoryChange): AdvisoryChange & { moreFiles?: number } {
  const files: string[] = [];
  let size = 0;
  for (const file of change.files) {
    if (size + file.length > 3000 || files.length >= CREW_TASK_LIMITS.entries) break;
    files.push(file);
    size += file.length;
  }
  const moreFiles = change.files.length - files.length;
  return { ...change, title: change.title.slice(0, 300), files, ...(moreFiles ? { moreFiles } : {}) };
}

function readerBatches(advisory: PublishedAdvisory, changes: AdvisoryChange[]): AdvisoryChange[][] {
  return advisoryGroups(advisory, changes.map(readerChange));
}

async function selectedNames(app: ReturnType<typeof createOmega>, advisory: PublishedAdvisory, changes: AdvisoryChange[]): Promise<string[]> {
  const names = new Set<string>();
  for (const batch of readerBatches(advisory, changes)) {
    const allowed = new Set(batch.map(change => change.name));
    const reader = advisoryReaderSchema.parse(await question(app, true, { advisory, changes: batch }));
    for (const name of reader.names) if (allowed.has(name)) names.add(name);
  }
  return [...names];
}

async function recheck(app: ReturnType<typeof createOmega>, advisory: PublishedAdvisory, names: string[],
  diffs: Map<string, string>, first: AdvisoryComparison): Promise<AdvisoryComparison> {
  try {
    const second = assess(names, await checkSelected(app, advisory, names, diffs), diffs);
    return { matches: [...first.matches, ...second.matches], unchecked: second.unchecked };
  } catch (error) {
    if (!(error instanceof BadAdvisoryAnswer)) throw error;
    return first;
  }
}

export async function matchAdvisory(advisory: PublishedAdvisory, changes: AdvisoryChange[], readDiff: ReadAdvisoryDiff,
  config: CrewConfig, options: OmegaAppOptions): Promise<AdvisoryComparison> {
  const app = createOmega({ ...options, agents: [
    agent({ name: 'advisory-reader', model: config.model, tools: [], output: jsonSchema(advisoryReaderSchema),
      instructions: `${dataInstruction} Name at most four changes that may have fixed, finished or widened the fix of this flaw. Use exact names. Empty is normal. The fix usually reached main in the weeks before published_at, often with a harmless title. Look at those dates first. A change made after published_at counts only when it closes a part of this flaw that was still open.` }),
    agent({ name: 'advisory-checker', model: config.model, tools: [], output: jsonSchema(advisoryCheckerSchema),
      instructions: `${dataInstruction} For each named change, fixes is true only if it closes the described flaw or part of it, not when it merely touches the same file, rewrites code that was already safe, or tightens something else. Copy one whole changed line from its diff as quote and explain why. Never invent names or lines.` }),
  ] });
  const names = await selectedNames(app, advisory, changes);
  if (!names.length) return { matches: [], unchecked: [] };
  const diffs = new Map(await Promise.all(names.map(async name => [name, cutLines(await readDiff(name), 12_000)] as const)));
  const answers = await checkSelected(app, advisory, names, diffs);
  const first = assess(names, answers, diffs);
  const finished = new Set(answers.filter(answer => !answer.fixes).map(answer => answer.name));
  for (const match of first.matches) finished.add(match.name);
  const pending = names.filter(name => !finished.has(name));
  if (!pending.length) return first;
  return recheck(app, advisory, pending, diffs, first);
}
