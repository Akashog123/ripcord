import { setTimeout } from 'node:timers/promises';
import {
  planOmegaDurableTaskRecovery, runOmegaDurableTaskEpoch,
  type OmegaDurableTaskJournalStore,
} from '@future-agi/omega-core';
import { serviceOf } from './service.js';
import { BudgetExceeded, CrewCallBudgetRefused, Verdict, Unavailable } from './errors.js';
import type { InstanceLock } from './instance-lock.js';
import { parseJson, positiveInteger, redactJson, type Json, type Results } from './json.js';
import type { Ledger } from './ledger.js';

export interface Step {
  id: string;
  run(prior: Results, signal?: AbortSignal): Json | Promise<Json>;
  reconcile?(prior: Results): Json | undefined | Promise<Json | undefined>;
}
export type StepsResult =
  | { status: 'succeeded'; results: Record<string, Json>; replayed: boolean }
  | { status: 'failed'; step: string; evidence: Json; replayed: boolean }
  | { status: 'poisoned'; step: string; evidence: string }
  | { status: 'unavailable'; step: string; evidence: string; retryAfterMs?: number };
export interface StepServices { journal: OmegaDurableTaskJournalStore; ledger: Ledger; lock: InstanceLock }
export type Sleep = (milliseconds: number, signal?: AbortSignal) => Promise<void>;
export const sleep: Sleep = async (milliseconds, signal) => { await setTimeout(milliseconds, undefined, { signal }); };
export interface RunStepsOptions extends StepServices {
  item: string; epoch: string; steps: readonly Step[]; signal?: AbortSignal | undefined; maxStarts?: number;
  sleep?: Sleep;
}
class Poisoned extends Error {}
interface ExecutionState { last?: Error; step: string; startsBefore: number }

function lastReason(options: RunStepsOptions, step: string): string {
  for (const event of options.ledger.events(0, { item: options.item }).reverse()) {
    const data = event.data;
    if (event.item === options.item && data && typeof data === 'object' && !Array.isArray(data)
      && data.epoch === options.epoch && data.step === step && typeof data.reason === 'string') return data.reason;
  }
  return `No starts left for ${step}`;
}

function poisoned(options: RunStepsOptions, step: string, reason: string): StepsResult {
  const { ledger, item, epoch } = options;
  const existing = ledger.events(0, { item, kind: 'poisoned' }).some(event => event.item === item && event.kind === 'poisoned'
    && event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
    && event.data.epoch === epoch && event.data.step === step);
  if (!existing) ledger.appendEvent({ shift: ledger.requireItem(item).shift, item, level: 'WARN', kind: 'poisoned',
    message: `${epoch}/${step} given up after ${String(ledger.startsOf(item, epoch, step))} starts: ${reason}`,
    data: { epoch, step, starts: ledger.startsOf(item, epoch, step), reason } });
  return { status: 'poisoned', step, evidence: ledger.redact(reason) };
}

function emit(options: RunStepsOptions, step: string, kind: string, detail?: string, reason?: string): void {
  const { ledger, item, epoch } = options;
  const count = ledger.startsOf(item, epoch, step);
  const suffix = count > 1 ? ` (start ${String(count)} of ${String(options.maxStarts ?? 5)})` : '';
  const explanation = detail === undefined ? '' : ': ' + detail;
  ledger.appendEvent({ shift: ledger.requireItem(item).shift, item, level: 'INFO', kind,
    message: kind === 'crashed' ? `${epoch}/${step} crashed${explanation}` : `${epoch}/${step}: ${kind}${suffix}${explanation}`,
    data: { epoch, step, start: count, ...(reason === undefined ? {} : { reason }),
      ...(kind === 'unavailable' ? { service: serviceOf(step, detail ?? '') } : {}) } });
}

async function executeStep(options: RunStepsOptions, step: Step, prior: Results): Promise<Json> {
  const { ledger, item, epoch, signal } = options;
  signal?.throwIfAborted();
  options.lock.assertHeld();
  if (ledger.hasStarted(item, epoch, step.id) && step.reconcile) {
    const adopted = await reconcile(options, step.reconcile.bind(step), step.id, prior);
    if (adopted !== undefined) {
      emit(options, step.id, 'adopted');
      return adopted;
    }
  }
  if (ledger.startsOf(item, epoch, step.id) >= (options.maxStarts ?? 5)) throw new Poisoned(lastReason(options, step.id));
  const start = ledger.recordStart(item, epoch, step.id);
  try {
    emit(options, step.id, 'started');
    const result = redactJson(await step.run(prior, signal), ledger.redact);
    signal?.throwIfAborted();
    return result;
  } catch (error) {
    if (signal?.aborted || error instanceof Unavailable || error instanceof CrewCallBudgetRefused) ledger.discountStart(start);
    if (error instanceof CrewCallBudgetRefused) emit(options, step.id, 'crew-call-refused', error.message);
    signal?.throwIfAborted();
    throw error;
  }
}

async function reconcile(options: RunStepsOptions, operation: NonNullable<Step['reconcile']>, step: string, prior: Results): Promise<Json | undefined> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await operation(prior);
      options.signal?.throwIfAborted();
      return result === undefined ? undefined : redactJson(result, options.ledger.redact);
    } catch (error) {
      rethrowReconcileFailure(options, step, error);
      await retryCrash(options, step, error, attempt < 3 ? attempt : 0);
      if (attempt === 3) throw new Poisoned(error instanceof Error ? error.message : String(error));
    }
  }
}

function rethrowReconcileFailure(options: RunStepsOptions, step: string, error: unknown): void {
  options.signal?.throwIfAborted();
  if (error instanceof Unavailable || error instanceof Verdict || error instanceof BudgetExceeded || error instanceof CrewCallBudgetRefused) throw error;
  if (options.ledger.startsOf(options.item, options.epoch, step) < (options.maxStarts ?? 5)) {
    options.ledger.recordStart(options.item, options.epoch, step);
    throw error;
  }
}

function guardedJournal(options: RunStepsOptions, state: ExecutionState): OmegaDurableTaskJournalStore {
  const { journal, ledger, lock } = options;
  return {
    get: key => journal.get(key), list: filter => journal.list(filter),
    save: async record => {
      options.signal?.throwIfAborted();
      lock.assertHeld();
      ledger.assertOutsideTransaction();
      state.step = record.stepId;
      if (record.status === 'started') state.startsBefore = ledger.startsOf(options.item, options.epoch, record.stepId);
      if (record.status === 'failed' && !(state.last instanceof Verdict)) throw state.last ?? new Error('Refused non-verdict failure');
      try {
        const saved = await journal.save(record.status === 'failed' && state.last instanceof Verdict
          ? { ...record, error: JSON.stringify(redactJson(state.last.evidence, ledger.redact)) } : record);
        if (record.status === 'succeeded') emit(options, record.stepId, 'finished');
        return saved;
      } catch (error) {
        options.signal?.throwIfAborted();
        state.last = new Error(error instanceof Error ? error.message : String(error), { cause: error });
        if (ledger.startsOf(options.item, options.epoch, record.stepId) === state.startsBefore) {
          ledger.recordStart(options.item, options.epoch, record.stepId);
        }
        throw state.last;
      }
    },
  };
}

function validateSteps(options: RunStepsOptions): string[] {
  positiveInteger(options.maxStarts ?? 5, 'maxStarts');
  if (options.steps.length === 0) throw new Error('Empty steps are not allowed');
  const ids = options.steps.map(step => step.id);
  if (new Set(ids).size !== ids.length || ids.some(id => id.trim() === '')) throw new Error('Invalid step ids');
  return ids;
}

function exhaustedRetry(options: RunStepsOptions, step: string, rescuePasses: Set<string>): StepsResult | undefined {
  if (rescuePasses.has(step)) return poisoned(options, step, lastReason(options, step));
  if (options.ledger.startsOf(options.item, options.epoch, step) >= (options.maxStarts ?? 5)) rescuePasses.add(step);
  return undefined;
}

export async function runSteps(options: RunStepsOptions): Promise<StepsResult> {
  const ids = validateSteps(options);
  const rescuePasses = new Set<string>();
  for (;;) {
    options.signal?.throwIfAborted();
    options.lock.assertHeld();
    options.ledger.assertOutsideTransaction();
    const plan = await planOmegaDurableTaskRecovery({ taskId: options.item, epochId: options.epoch,
      journal: options.journal, expectedStepIds: ids, staleAfterMs: 0 });
    if (plan.failedStepIds.length > 0) return storedFailure(options);
    for (const step of plan.replayableStepIds) emit(options, step, 'skipped');
    const state: ExecutionState = { step: '', startsBefore: 0 };
    try {
      const receipt = await runOmegaDurableTaskEpoch({ taskId: options.item, epochId: options.epoch,
        journal: guardedJournal(options, state), claimLeaseMs: 86_400_000, takeOverStepIds: plan.startedStepIds,
        steps: options.steps.map(step => ({ stepId: step.id, stepKind: 'activity', handler: async context => {
          state.step = step.id;
          try { return { result: await executeStep(options, step, context.priorResults) }; }
          catch (error) {
            state.last = normalizeError(error, options);
            throw state.last;
          }
        } })),
      });
      if (state.last && !(state.last instanceof Verdict)) throw state.last;
      return await fromReceipt(options, receipt);
    } catch (error) {
      const result = await handleError(options, state.step, error, state.last) ?? exhaustedRetry(options, state.step, rescuePasses);
      if (result) return result;
    }
  }
}

function normalizeError(error: unknown, options: RunStepsOptions): Error {
  if (error instanceof Verdict) {
    try { return new Verdict(redactJson(error.evidence, options.ledger.redact)); }
    catch (invalid) { return invalid instanceof Error ? invalid : new TypeError('Invalid verdict evidence'); }
  }
  return error instanceof Error ? error : new Error(String(error));
}

async function fromReceipt(options: RunStepsOptions, receipt: Awaited<ReturnType<typeof runOmegaDurableTaskEpoch>>): Promise<StepsResult> {
  const bad = receipt.steps.find(step => step.status === 'failed');
  if (bad) {
    const records = await options.journal.list({ taskId: options.item, epochId: options.epoch, status: 'failed' });
    const saved = records.find(record => record.stepId === bad.stepId);
    if (!saved) throw new Error(bad.error ?? 'Step claim was refused');
    emit(options, bad.stepId, 'verdict');
    return { status: 'failed', step: bad.stepId, evidence: parseJson(saved.error ?? 'null'), replayed: bad.replayed };
  }
  return { status: 'succeeded', results: Object.fromEntries(receipt.steps.map(step => [step.stepId, step.result ?? null])),
    replayed: receipt.steps.every(step => step.replayed) };
}

async function handleError(options: RunStepsOptions, step: string, error: unknown, last: unknown): Promise<StepsResult | undefined> {
  options.signal?.throwIfAborted();
  if (error !== last || error instanceof CrewCallBudgetRefused) throw error;
  if (error instanceof Poisoned || error instanceof BudgetExceeded) return poisoned(options, step, error.message);
  if (error instanceof Unavailable) {
    emit(options, step, 'unavailable', error.message, error.message);
    return { status: 'unavailable', step, evidence: options.ledger.redact(error.message),
      ...(error.retryAfterMs === undefined ? {} : { retryAfterMs: error.retryAfterMs }) };
  }
  await retryCrash(options, step, error);
  return undefined;
}

async function retryCrash(options: RunStepsOptions, step: string, error: unknown, reconcileTry?: number): Promise<void> {
  const count = options.ledger.startsOf(options.item, options.epoch, step);
  const max = options.maxStarts ?? 5;
  const retry = reconcileTry ?? (count < max ? Math.max(count, 1) : 0);
  const milliseconds = retry > 0 ? [1000, 5000, 15000, 30000][Math.min(retry - 1, 3)] ?? 30000 : 0;
  const progress = `(${String(count)} of ${String(max)}).`;
  const next = milliseconds > 0 ? `Next try in ${String(milliseconds / 1000)} s ${progress}` : `No starts left ${progress}`;
  const reason = error instanceof Error ? error.message : String(error);
  emit(options, step, 'crashed', `${reason}. ${next}`, reason);
  if (milliseconds > 0) await (options.sleep ?? sleep)(milliseconds, options.signal);
  options.signal?.throwIfAborted();
}

async function storedFailure(options: RunStepsOptions): Promise<StepsResult> {
  const records = await options.journal.list({ taskId: options.item, epochId: options.epoch, status: 'failed' });
  const record = records[0];
  if (!record) throw new Error('Recovery plan has no failed record');
  emit(options, record.stepId, 'verdict');
  return { status: 'failed', step: record.stepId, evidence: parseJson(record.error ?? 'null'), replayed: true };
}
