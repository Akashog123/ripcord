import { parseJson, redactJson, type Json } from '../durable/json.js';
import { BudgetExceeded, type AttemptsResult, type Results, type WorkItem } from '../durable/index.js';
import { keptName } from './names.js';
import { account } from './accounting.js';
import { completedReanalysisCount } from './sonar-analysis.js';
import type { AttemptFacts, Baseline, Change, ItemFacts, PipelineContext, Tools } from './tools.js';

export function json(value: unknown): Json;
export function json(context: Pick<PipelineContext, 'tools'>, value: unknown): Json;
export function json(input: unknown, value?: unknown): Json {
  if (arguments.length === 1) return parseJson(JSON.stringify(input));
  const context = input as Pick<PipelineContext, 'tools'>;
  return redactJson(value, context.tools.redact);
}
export function value<T>(input: unknown, fallback?: T): T { return (input === undefined ? fallback : input) as T; }
export { evidenceName } from './names.js';
export interface ChangePayload { change: Change; base: string; baseline: string; advisoriesPending?: boolean }
export function payload(item: WorkItem): ChangePayload { return value<ChangePayload>(item.payload); }
export function emptyFacts(change: Change, canary: ItemFacts['canary']): ItemFacts {
  return { change, undo: null, witness: null, attempts: [], lastEvidence: null, lastStep: null,
    flaw: change.flaw, pull: null, gate: null, trace: null, inspection: null, final: null, writtenByTirion: false,
    status: 'pending', unavailable: null, ended: false, budgetExceeded: false, canary,
    micros: 0, minutes: 0, lessonsUsed: [], testedAt: null, checkMinutes: null };
}
export async function contextFor(item: WorkItem, tools: Tools, signal?: AbortSignal): Promise<PipelineContext> {
  const saved = payload(item);
  return { item, tools, shift: tools.durable.ledger.requireShift(item.shift), change: saved.change, base: saved.base,
    baseline: value<Baseline>(await tools.evidence.read(saved.baseline)), prepared: await tools.workspace.prepare(saved.base),
    ...(signal === undefined ? {} : { signal }) };
}
function applyResults(facts: ItemFacts, results: Results, probe: boolean): void {
  if (results.revert) facts.undo = value(results.revert);
  if (results.plan) facts.lessonsUsed = [...new Set([...facts.lessonsUsed, ...(value<{ lessonsUsed?: string[] }>(results.plan).lessonsUsed ?? [])])];
  if (results.witness && probe) facts.witness = value(results.witness);
  if (results.suite) facts.witness = value(results.suite);
  if (results.trace) facts.trace = value(results.trace);
  if (results.inspect) facts.inspection = value(results.inspect);
  if (results.publish) {
    const published = value<{ pull?: ItemFacts['pull'] }>(results.publish);
    facts.pull = published.pull ?? value(results.publish);
  }
  if (results.sonar) {
    facts.gate = value(results.sonar);
    if (facts.gate?.pull) facts.pull = facts.gate.pull;
  }
  if (results.rewrite) facts.writtenByTirion = true;
  if (results.tests) {
    const tested = value<{ commit: string; recounted?: ItemFacts['recounted'] }>(results.tests);
    facts.final = tested.commit; facts.recounted = tested.recounted ?? [];
  }
}
export async function factsFor(context: Pick<PipelineContext, 'tools' | 'item' | 'shift' | 'change'>, canary: ItemFacts['canary']): Promise<ItemFacts> {
  const { tools, item, shift, change } = context;
  const facts = emptyFacts(change, canary);
  facts.base = payload(item).base;
  facts.sonarReanalyses = completedReanalysisCount(tools, item.key);
  const records = await tools.durable.journal.list({ taskId: item.key });
  facts.started = records.some(row => !(row.epochId === 'probe' && row.stepId === 'revert') && !row.epochId.startsWith('close'));
  applyResults(facts, Object.fromEntries(records.filter(row => row.epochId === 'probe' && row.status === 'succeeded')
    .map(row => [row.stepId, row.result ?? null])), true);
  for (const attempt of recordedAttempts(records)) {
    const rows = records.filter(row => [`write-${String(attempt)}`, `prove-${String(attempt)}`].includes(row.epochId));
    if (!rows.length) continue;
    const results = Object.fromEntries(rows.filter(row => row.status === 'succeeded').map(row => [row.stepId, row.result ?? null]));
    facts.trace = null; facts.inspection = null; facts.gate = null; facts.pull = null;
    facts.status = 'pending'; facts.writtenByTirion = false; facts.recounted = [];
    const final = await tools.hub.kept(keptName(shift.id, change.commit, 'final', attempt));
    applyFinalResults(facts, results, final);
    const failed = rows.find(row => row.status === 'failed');
    const evidence = failed ? parseJson(failed.error ?? 'null') : null;
    const entry: AttemptFacts = { number: attempt, result: failed ? 'failed' : 'stopped', step: failed?.stepId ?? null,
      why: failed ? reasonOf(evidence) : null, evidence, minutes: 0,
      rewrite: results.rewrite ? value(results.rewrite) : null, final: final ?? null };
    facts.attempts.push(entry);
    if (final) facts.final = final;
    const completed = rows.find(row => row.epochId.startsWith('prove-') && row.stepId === 'sonar' && row.status === 'succeeded');
    markCompleted(facts, entry, failed !== undefined, completed?.updatedAt);
    if (failed) { facts.lastEvidence = evidence; facts.lastStep = failed.stepId; applyFailure(facts, failed.stepId, evidence); }
  }
  await account(tools, item.key, facts);
  return facts;
}
export function recordedAttempts(records: readonly { epochId: string }[]): number[] {
  return [...new Set(records.flatMap(row => {
    const number = /^(?:write|prove)-(\d+)$/u.exec(row.epochId)?.[1];
    return number ? [Number(number)] : [];
  }))].sort((a, b) => a - b);
}
function applyFinalResults(facts: ItemFacts, results: Results, final: string | undefined): void {
  if (results.tests || final) facts.witness = null;
  applyResults(facts, results, false);
}
function markCompleted(facts: ItemFacts, entry: AttemptFacts, failed: boolean, at: string | undefined): void {
  if (failed || !at) return;
  facts.status = 'verified'; entry.result = 'passed'; facts.testedAt = at;
}
function applyFailure(facts: ItemFacts, step: string, evidence: Json): void {
  if (evidence === null || typeof evidence !== 'object' || Array.isArray(evidence)) return;
  if (typeof evidence.personPushed === 'string') facts.unavailable = `a person pushed to ${evidence.personPushed}`;
  if (evidence.witness) facts.witness = value(evidence.witness);
  if (evidence.trace) facts.trace = value(evidence.trace);
  if (evidence.inspection) facts.inspection = value(evidence.inspection);
  if (evidence.gate) facts.gate = value(evidence.gate);
  if (step === 'suite' && 'verdict' in evidence) facts.witness = value(evidence);
  if (step === 'sonar' && 'commit' in evidence) facts.gate = value(evidence);
}
export function crashReason(tools: Tools, item: WorkItem): string {
  const message = tools.durable.ledger.events(0, { item: item.key, kind: 'crashed', last: true })[0]?.message;
  return message?.replace(/^.*? crashed: /u, '').replace(/\. (?:Next try|No starts) .*$/u, '') ?? 'A step crashed five times';
}
export function throwIfBudgetExceeded(result: { status: string; evidence?: unknown }): void {
  if (result.status === 'poisoned' && result.evidence === new BudgetExceeded().message) throw new BudgetExceeded();
}
export function reasonOf(evidence: unknown): string {
  if (typeof evidence === 'string') return evidence;
  if (evidence !== null && typeof evidence === 'object' && !Array.isArray(evidence)) {
    for (const key of ['reason', 'message', 'why']) {
      const text: unknown = Reflect.get(evidence, key);
      if (typeof text === 'string') return text;
    }
  }
  return 'The required check did not pass';
}
export function applyAttemptStatus(facts: ItemFacts, result: AttemptsResult): void {
  facts.status = result.status;
  facts.lastEvidence = result.evidence;
  if (result.status !== 'verified') return;
  applyResults(facts, result.results, false);
  const last = facts.attempts.at(-1);
  if (last) { last.result = 'passed'; last.step = null; last.why = null; }
  facts.lastStep = null;
}
