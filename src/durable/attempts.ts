import { runVerifiedTaskTree, type OmegaDurableTaskJournalStore, type TreeEvent, type CertifyResult } from '@future-agi/omega-core';
import { parseJson, positiveInteger, type Json, type Results } from './json.js';
import { runSteps, type Step, type StepServices, type StepsResult, type Sleep } from './steps.js';

export interface AttemptsOptions extends StepServices {
  item: string; max: number; signal?: AbortSignal; maxStarts?: number; sleep?: Sleep;
  write(attempt: number, feedback: Json | undefined): readonly Step[];
  prove(attempt: number, results: Results): readonly Step[];
  onTreeEvent?(event: TreeEvent): void;
}
export interface AttemptsResult {
  status: 'verified' | 'exhausted' | 'poisoned' | 'unavailable';
  attempts: number; evidence: Json; results: Results; retryAfterMs?: number;
}
export async function attemptState(journal: OmegaDurableTaskJournalStore, item: string, max: number): Promise<{
  next: number; left: number; feedback: Json | undefined;
}> {
  positiveInteger(max, 'max', 0);
  const failed = await journal.list({ taskId: item, status: 'failed' });
  let next = 1;
  let feedback: Json | undefined;
  for (; next <= max; next += 1) {
    const record = failed.find(row => row.epochId === `write-${String(next)}` || row.epochId === `prove-${String(next)}`);
    if (!record) break;
    feedback = parseJson(record.error ?? 'null');
  }
  return { next, left: max - next + 1, feedback };
}

function certificate(result: StepsResult): CertifyResult {
  if (result.status === 'succeeded') return { verdict: 'pass', evidence: 'All checks passed', certificateKind: 'execute' };
  return { verdict: result.status === 'failed' ? 'fail' : 'insufficient',
    evidence: JSON.stringify(result.evidence), certificateKind: 'execute' };
}

export async function runAttempts(options: AttemptsOptions): Promise<AttemptsResult> {
  options.lock.assertHeld();
  options.ledger.assertOutsideTransaction();
  options.signal?.throwIfAborted();
  const state = await attemptState(options.journal, options.item, options.max);
  if (state.left <= 0) return { status: 'exhausted', attempts: options.max, evidence: state.feedback ?? null, results: {} };
  const running = new Set<Promise<StepsResult>>();
  let written: StepsResult | undefined;
  let latest: StepsResult | undefined;
  let results: Results = {};
  let feedback = state.feedback;
  let inputError: Error | undefined;
  const run = (epoch: string, steps: readonly Step[], signal: AbortSignal | undefined): Promise<StepsResult> => {
    if (steps.length === 0) {
      inputError = new Error(`Empty steps are not allowed for ${epoch}`);
      throw inputError;
    }
    const promise = runSteps({ ...options, epoch, steps, signal });
    running.add(promise);
    void promise.then(() => running.delete(promise), () => running.delete(promise));
    return promise;
  };
  const remember = (result: StepsResult): StepsResult => {
    latest = result;
    if (result.status === 'failed') feedback = result.evidence;
    if (result.status === 'succeeded') results = { ...results, ...result.results };
    return result;
  };
  try {
    const tree = await runVerifiedTaskTree(`Verify ${options.item}`, {
      maxAttemptsPerNode: state.left, deadRouteThreshold: state.left, maxDepth: 0, concurrency: 1,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.onTreeEvent === undefined ? {} : { onEvent: (event: TreeEvent) => options.onTreeEvent?.(event) }),
      decompose: () => Promise.resolve({ subgoals: [] }),
      solve: async (node, context) => {
        if (inputError) throw inputError;
        results = {};
        const attempt = state.next + node.attempts - 1;
        written = remember(await run(`write-${String(attempt)}`, options.write(attempt, feedback), context.signal));
        return { output: null };
      },
      certify: async (node, context) => {
        if (written?.status !== 'succeeded') return certificate(written ?? { status: 'poisoned', step: 'write', evidence: 'Write did not finish' });
        const attempt = state.next + node.attempts - 1;
        return certificate(remember(await run(`prove-${String(attempt)}`, options.prove(attempt, written.results), context?.signal)));
      },
    });
    if (inputError) throw inputError;
    const finalState = await attemptState(options.journal, options.item, options.max);
    const status = finalStatus(tree.verified, latest);
    return { status, attempts: tree.verified ? state.next + tree.root.attempts - 1 : finalState.next - 1,
      evidence: latestEvidence(latest, feedback), results: tree.verified ? results : {},
      ...(latest?.status === 'unavailable' && latest.retryAfterMs !== undefined ? { retryAfterMs: latest.retryAfterMs } : {}) };
  } finally {
    // The tree aborts before an in-flight port finishes. Keep ownership until its effects have stopped.
    await Promise.allSettled([...running]);
  }
}

function finalStatus(verified: boolean, latest: StepsResult | undefined): AttemptsResult['status'] {
  if (verified) return 'verified';
  if (latest?.status === 'poisoned' || latest?.status === 'unavailable') return latest.status;
  return 'exhausted';
}
const latestEvidence = (latest: StepsResult | undefined, feedback: Json | undefined): Json => {
  let evidence: Json = feedback ?? null;
  if (latest?.status === 'succeeded') evidence = 'All checks passed';
  else if (latest) evidence = latest.evidence;
  return evidence;
}
