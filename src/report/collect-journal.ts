import type { OmegaDurableTaskJournalRecord as Record, OmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import { closingEpoch, evidenceName } from '../pipeline/names.js';
import type { WorkItem } from '../durable/ledger.js';
import type { Evidence, ItemFacts } from '../pipeline/tools.js';
import { emptyFacts, payload, reasonOf } from '../pipeline/state.js';

export type Journal = Pick<OmegaDurableTaskJournalStore, 'list'>;
export { value as storedValue } from '../pipeline/state.js';
import { value as storedValue } from '../pipeline/state.js';
export function object(value: unknown): { [key: string]: unknown } {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as { [key: string]: unknown } : {};
}
export function failure(row: Record): unknown {
  if (!row.error) return null;
  try { return JSON.parse(row.error) as unknown; }
  catch { return row.error; }
}
function apply(facts: ItemFacts, rows: Record[]): void {
  for (const row of rows) {
    const result = row.status === 'succeeded' ? row.result : failure(row);
    if (result == null) continue;
    if (row.status === 'failed') applyFailure(facts, row.stepId, result);
    else applySuccess(facts, row.stepId, result);
  }
}
function applyFailure(facts: ItemFacts, step: string, result: unknown): void {
  const detail = object(result);
  if (detail.witness) facts.witness = storedValue(detail.witness);
  if (detail.trace) facts.trace = storedValue(detail.trace);
  if (detail.gate) facts.gate = storedValue(detail.gate);
  if (step === 'suite' && detail.verdict) facts.witness = storedValue(result);
  if (step === 'sonar' && detail.commit) facts.gate = storedValue(result);
}
function applySuccess(facts: ItemFacts, step: string, result: unknown): void {
  switch (step) {
    case 'plan': facts.lessonsUsed = [...new Set([...facts.lessonsUsed,
      ...(Array.isArray(object(result).lessonsUsed) ? storedValue<string[]>(object(result).lessonsUsed) : [])])]; break;
    case 'revert': facts.undo = storedValue(result); break;
    case 'witness': case 'suite': facts.witness = storedValue(result); break;
    case 'trace': facts.trace = storedValue(result); break;
    case 'inspect': facts.inspection = storedValue(result); break;
    case 'publish': facts.pull = storedValue(object(result).pull ?? result); break;
    case 'sonar': facts.gate = storedValue(result); break;
    case 'tests': facts.final = storedValue(object(result).commit); facts.recounted = storedValue(object(result).recounted, []); break;
  }
}
function attempts(rows: Record[], item: WorkItem): ItemFacts['attempts'] {
  const numbers = [...new Set(rows.flatMap(row => {
    const number = /^(?:write|prove)-(\d+)$/u.exec(row.epochId)?.[1];
    return number ? [Number(number)] : [];
  }))].sort((a, b) => a - b);
  return numbers.map(number => {
    const records = rows.filter(row => [`write-${String(number)}`, `prove-${String(number)}`].includes(row.epochId));
    const failed = records.findLast(row => row.status === 'failed');
    const last = failed ?? records.findLast(row => row.status === 'started') ?? records.at(-1);
    const passed = !failed && records.some(row => row.stepId === 'sonar' && row.status === 'succeeded');
    const starts = records.map(row => Date.parse(row.createdAt));
    const ends = records.map(row => Date.parse(row.updatedAt));
    const rewrite = records.find(row => row.stepId === 'rewrite' && row.status === 'succeeded');
    const final = records.find(row => row.stepId === 'tests' && row.status === 'succeeded');
    let status: ItemFacts['attempts'][number]['result'] = 'stopped';
    if (failed) status = 'failed';
    else if (passed) status = 'passed';
    let why = item.reason;
    if (failed) why = reasonOf(failure(failed));
    else if (passed) why = null;
    return { number, result: status, step: last?.stepId ?? null,
      why,
      evidence: failed ? storedValue(failure(failed)) : null, minutes: Math.max(0, (Math.max(...ends) - Math.min(...starts)) / 60_000),
      rewrite: rewrite ? storedValue(rewrite.result) : null, final: final ? storedValue(object(final.result).commit) : null };
  });
}
export async function itemEvidence(item: WorkItem, rows: Record[], evidence: Pick<Evidence, 'read'>, unreadable: () => void = () => undefined): Promise<ItemFacts> {
  const closed = rows.find(row => row.epochId === closingEpoch(item.outcome ?? 'not_checked') && row.stepId === 'facts' && row.status === 'succeeded');
  const path = object(closed?.result).path;
  let saved: ItemFacts | null = null;
  try { saved = await closingFacts(item, evidence, path, rows.length > 0); }
  catch { unreadable(); }
  const facts = saved ?? emptyFacts(payload(item).change, 'unknown');
  facts.attempts = attempts(rows, item);
  if (saved) return facts;
  apply(facts, rows.filter(row => row.epochId === 'probe'));
  for (const attempt of facts.attempts) {
    facts.gate = null; facts.trace = null; facts.inspection = null; facts.pull = null;
    apply(facts, rows.filter(row => [`write-${String(attempt.number)}`, `prove-${String(attempt.number)}`].includes(row.epochId)));
  }
  return facts;
}
async function closingFacts(item: WorkItem, evidence: Pick<Evidence, 'read'>, path: unknown, hasSteps: boolean): Promise<ItemFacts | null> {
  if (typeof path === 'string') return storedValue<ItemFacts>(await evidence.read(path));
  if (item.closed === null) return null;
  try { return storedValue<ItemFacts>(await evidence.read(evidenceName(item.shift, item.name, 'facts'))); }
  catch (error) {
    if (!hasSteps && object(error).code === 'ENOENT') return null;
    throw error;
  }
}
export function gateErrorCount(rows: Record[]): number {
  return rows.filter(row => {
    if (row.stepId !== 'sonar') return false;
    const result = object(row.status === 'failed' ? failure(row) : row.result);
    return object(result.gate).status === 'ERROR' || object(object(result.gate).gate).status === 'ERROR';
  }).length;
}
