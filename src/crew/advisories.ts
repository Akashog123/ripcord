import { agent, createOmega } from '@future-agi/omega-sdk';
import { CrewTaskError, defineCrew, OmegaSpendBudgetExceededError, type OmegaAppOptions } from '@future-agi/omega-core';
import { Unavailable } from '../durable/errors.js';
import type { PublishedAdvisory } from '../github/github.js';
import { changedLines } from '../changes/advisories.js';
import { httpStatus, isModelDown, modelUnavailable } from './errors.js';
import { quote, dataInstruction, cutLines } from './prompts.js';
import { advisoryCheckerSchema, advisoryReaderSchema, jsonSchema } from './schemas.js';
import { runOptions, throwIfStopped } from './run.js';
import type { AdvisoryChange, AdvisoryMatch, CrewConfig, ReadAdvisoryDiff } from './types.js';

export class BadAdvisoryAnswer extends Error {}

function preserveFailure(error: unknown): void {
  let current = error;
  for (let depth = 0; depth < 7 && current instanceof Error; depth += 1) {
    if (current instanceof OmegaSpendBudgetExceededError || current instanceof Unavailable) throw current;
    current = current.cause;
  }
}

async function question(app: ReturnType<typeof createOmega>, reader: boolean, input: object) {
  const schema = reader ? advisoryReaderSchema : advisoryCheckerSchema;
  try {
    const result = (await defineCrew({ app, tasks: [{ id: reader ? 'read' : 'check',
      agent: reader ? 'advisory-reader' : 'advisory-checker',
      description: `Compare this advisory and these changes as data:\n${quote('{input}')}`,
      expectedOutput: reader ? 'At most four exact names, or an empty names array.' : 'A changes array with name, fixes, quote and why.',
      outputSchema: jsonSchema(schema), maxRetries: 1,
    }] }).kickoff({ input: JSON.parse(JSON.stringify(input)) as import('@future-agi/omega-core').JsonObject }, runOptions())).output;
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
  const text = quoted.trim().replace(/^[+-]/u, '').trim();
  const lines = changedLines(diff);
  return text.length >= 12 && [...lines.added.split('\n'), ...lines.removed.split('\n')].some(line => line.trim() === text);
}

export async function matchAdvisory(advisory: PublishedAdvisory, changes: AdvisoryChange[], readDiff: ReadAdvisoryDiff,
  config: CrewConfig, options: OmegaAppOptions): Promise<AdvisoryMatch[]> {
  const app = createOmega({ ...options, agents: [
    agent({ name: 'advisory-reader', model: config.model, tools: [], output: jsonSchema(advisoryReaderSchema),
      instructions: `${dataInstruction} Name at most four changes that may have fixed, finished or widened the fix of this flaw. Use exact names. Empty is normal. The fix usually reached main in the weeks before published_at, often with a harmless title. Look at those dates first. A change made after published_at counts only when it closes a part of this flaw that was still open.` }),
    agent({ name: 'advisory-checker', model: config.model, tools: [], output: jsonSchema(advisoryCheckerSchema),
      instructions: `${dataInstruction} For each named change, fixes is true only if it closes the described flaw or part of it, not when it merely touches the same file, rewrites code that was already safe, or tightens something else. Copy one whole changed line from its diff as quote and explain why. Never invent names or lines.` }),
  ] });
  const reader = advisoryReaderSchema.parse(await question(app, true, { advisory, changes }));
  const allowed = new Set(changes.map(change => change.name));
  const names = [...new Set(reader.names)].filter(name => allowed.has(name));
  if (!names.length) return [];
  const diffs = new Map(await Promise.all(names.map(async name => [name, cutLines(await readDiff(name), 12_000)] as const)));
  const checked = advisoryCheckerSchema.parse(await question(app, false, { advisory,
    changes: names.map(name => ({ name, diff: chunks(diffs.get(name) ?? '') })) }));
  return checked.changes.filter(change => change.fixes && diffs.has(change.name) && proved(diffs.get(change.name) ?? '', change.quote))
    .map(({ name, quote, why }) => ({ name, quote, why }));
}
