import type { Folder } from '../git/hub.js';
import type { TirionResult } from '../tirion/runner.js';
import { Unavailable, Verdict } from '../durable/index.js';
import { unfinishedTirion } from './unfinished-runs.js';
import type { AttemptContext, RewriteResult } from './tools.js';
import { keptName } from './names.js';
import { programs } from './commands.js';
import { changeLabel } from './texts.js';
import { takeTirionReservation } from './meter.js';
import { evidence, json, reject, snapshot, validateEdits } from './step-support.js';

export function settleAbandoned(context: AttemptContext, step: string): string {
  const prefix = `${context.item.key}/write-${String(context.attempt)}/${step}/`;
  const ledger = context.tools.durable.ledger;
  for (const reservation of ledger.reservations(context.item.key, prefix)) {
    if (reservation.settled === null) ledger.settle(reservation.id, reservation.reserved);
  }
  return prefix;
}

async function execute(context: AttemptContext, folder: Folder, task: string, edit: readonly string[], step: string, signal?: AbortSignal): Promise<{ result: TirionResult; micros: number }> {
  const { tools } = context;
  const ledger = tools.durable.ledger;
  const exhausted = unfinishedTirion(tools, context.item.key);
  if (exhausted) throw exhausted;
  const prefix = settleAbandoned(context, step);
  const requested = `${prefix}${String(ledger.reservations(context.item.key, prefix).length + 1)}`;
  const { id, cap } = takeTirionReservation(tools, context.item.key, requested);
  let usage: number | null = null;
  let cutOff = false;
  let worked: boolean | undefined;
  const cost = (): number => usage ?? ((worked ?? true) || cutOff || signal?.aborted ? cap : 0);
  try {
    if (step === 'rewrite') ledger.appendEvent({ shift: context.shift.id, item: context.item.key,
      kind: 'tirion-start', level: 'INFO', data: { word: 'TIRION' },
      message: `${changeLabel(context.change)} attempt ${String(context.attempt)}: writes the rollback.` });
    const result = await tools.tirion({ folder: folder.path, task, edit, programs: programs(context), sessionId: tools.randomId(),
      maxMicros: cap, timeoutMs: tools.config.tirionTimeoutSeconds * 1000, redact: tools.redact, command: tools.config.tirionBin,
      ...(signal === undefined ? {} : { signal }), onUsage: micros => { usage = micros; }, onWork: value => { worked = value; } });
    worked = worked === true || result.toolCalls.length > 0 || result.finalText.trim().length > 0;
    usage = result.usage.run.microDollars ?? usage;
    cutOff = result.kind === 'timeout' || result.kind === 'idle';
    signal?.throwIfAborted();
    return { result, micros: cost() };
  } catch (error) {
    recordUnfinished(context, error, cost(), signal);
    throw error;
  } finally {
    if (usage === null && cost() > 0) ledger.appendEvent({ shift: context.shift.id, item: context.item.key, kind: 'cost-unknown', level: 'WARN',
      message: 'Tirion did not report the cost of this run.', data: { reservation: id, costKnown: false } });
    ledger.settle(id, cost());
  }
}

export async function editWithTirion(context: AttemptContext, folder: Folder, task: string, allowed: readonly string[], step: string, parent: string, signal?: AbortSignal): Promise<RewriteResult> {
  signal?.throwIfAborted();
  const before = await snapshot(context, folder, parent, `${step}-before`);
  const paid = await execute(context, folder, task, allowed, step, signal);
  try { return await afterRun(context, () => finishRun(context, folder, parent, step, allowed, before.tree, paid, signal), signal); }
  catch (error) {
    recordUnfinished(context, error, paid.micros, signal);
    throw error;
  }
}
function recordUnfinished(context: AttemptContext, error: unknown, micros: number, signal?: AbortSignal): void {
  if (error instanceof Verdict || signal?.aborted || context.signal?.aborted || micros <= 0) return;
  context.tools.durable.ledger.appendEvent({ shift: context.shift.id, item: context.item.key,
    kind: 'tirion-unfinished', level: 'WARN', data: { micros },
    message: context.tools.redact(error instanceof Error ? error.message : String(error)) });
}

async function finishRun(context: AttemptContext, folder: Folder, parent: string, step: string, allowed: readonly string[],
  beforeTree: string, paid: { result: TirionResult; micros: number }, signal?: AbortSignal): Promise<RewriteResult> {
  const { result, micros } = paid;
  signal?.throwIfAborted();
  if (!result.sessionId || (!result.toolCalls.length && !result.finalText.trim())) {
    throw new Unavailable(context.tools.redact(`Tirion could not work: ${result.finalText || result.kind}`));
  }
  const rawEvidence = await evidence(context, `${step}-${String(context.attempt)}-events`, result);
  if (result.lingering) await reject(context, step, 'Tirion left a program running', { evidence: rawEvidence });
  if (result.sandboxDegraded) throw new Unavailable('Tirion did not finish in its required sandbox');
  const saved = await snapshot(context, folder, parent, step);
  await validateEdits(context, saved.commit, saved.changed, allowed, step);
  if (saved.tree === beforeTree) await reject(context, step, 'Tirion changed nothing', { kind: result.kind, evidence: rawEvidence });
  return { commit: saved.commit, words: context.tools.redact(result.finalText).slice(0, 600), sessionId: result.sessionId,
    toolCalls: result.toolCalls.length, refused: result.denials.length, minutes: result.durationMs / 60_000,
    micros, evidence: rawEvidence, files: saved.changed.length, kind: result.kind, costKnown: result.usage.run.microDollars !== null };
}

async function afterRun<T>(context: AttemptContext, operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try { return await operation(); }
    catch (error) {
      signal?.throwIfAborted();
      if (error instanceof Verdict || error instanceof Unavailable || attempt >= 3) throw error;
      await context.tools.clock.sleep(1000, signal);
    }
  }
}

export async function saveReceipt(context: AttemptContext, kind: 'candidate' | 'final' | 'test-edit', commit: string, result: unknown, signal?: AbortSignal): Promise<void> {
  (signal ?? context.signal)?.throwIfAborted();
  await afterRun(context, async () => {
    await evidence(context, `${kind}-${String(context.attempt)}`, json(context, result));
    (signal ?? context.signal)?.throwIfAborted();
    await context.tools.hub.keep(keptName(context.shift.id, context.change.commit, kind, context.attempt), commit);
  }, signal ?? context.signal);
}
