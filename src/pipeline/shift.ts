import { countText } from '../durable/count.js';
import { basename, resolve } from 'node:path';
import { endLine, logLine, logMessage, logWord, shiftName, startLine } from './log.js';
import { budgetReason, releaseUnusedAttemptReservations } from './meter.js';
import type { Shift } from '../durable/index.js';
import { untouchedOutcome, untouchedSummary } from '../durable/untouched.js';
import { BudgetExceeded } from '../durable/index.js';
import { checkCanary, finishCanary, storedGate } from './canary.js';
import { decideOutcome } from './outcome.js';
import { closeAtEnd, closingFacts, closingWindow, guardClosure } from './finalize.js';
import { retrySurvey } from './survey-retry.js';
import { recordResume, resumeLog } from './resume.js';
import { schedule } from './scheduler.js';
import { payload } from './state.js';
import { surveyEpoch } from './epochs.js';
import { changeItems, probeAndRank, survey } from './survey.js';
import * as defaults from './steps.js';
import { emit, heartbeat, safeEmit, safeHeartbeat, probeResult, report, resultOf, type Night, type RunShiftOptions, type ShiftResult } from './shift-state.js';
import type { Tools } from './tools.js';
export type { RunShiftOptions, ShiftResult } from './shift-state.js';

export class WorkspaceBusy extends Error {}
export class FirstFetchDeadline extends Error {
  constructor() { super('The night ended before the first origin fetch succeeded'); }
}

async function cleanStart(tools: Tools, signal: AbortSignal): Promise<string[]> {
  tools.durable.lock.assertHeld();
  const folder = resolve(tools.config.targetRepoPath);
  const programs = ['node', 'git', tools.config.tirionBin, ...tools.target.checks.map(check => check.args[0] ?? '')]
    .filter(Boolean).map(name => basename(name.replaceAll('\\', '/')).replace(/\.(?:exe|cmd)$/iu, ''));
  for (let retry = 0; retry <= 3; retry++) {
    signal.throwIfAborted();
    const result = await tools.endProcessesUnder(folder, { programs });
    const foreign = result.foreign.map(process => `${process.name} (${String(process.pid)})`).join(', ');
    if (foreign) logLine(tools, '', 'WARN', `Leaving programs that only mention the workspace alone: ${foreign}.`);
    if (!result.survived.length) {
      const notes = await tools.workspace.hub.recover();
      const failures = await tools.workspace.sweep();
      return [...notes, ...failures.map(failure => `Folder retained: ${failure.path}: ${failure.reason}`)];
    }
    if (retry === 3) throw new WorkspaceBusy(`Process ${result.survived.join(', ')} is still writing in the workspace ${folder}. Stopped before hub recovery because all folders share one Git folder.`);
    await tools.clock.sleep(10_000, signal);
  }
  throw new Error('Startup process cleanup did not finish');
}
async function start(tools: Tools, options: RunShiftOptions, signal: AbortSignal): Promise<{ shift: Shift; resumed: boolean }> {
  const ledger = tools.durable.ledger;
  const previous = options.resumeShiftId ? ledger.requireShift(options.resumeShiftId) : ledger.openShift(options.mode ?? 'live');
  if (previous && Date.parse(previous.plannedEnd) > tools.clock.now().getTime()) {
    const shift = ledger.resumeShift(previous.id);
    recordResume(tools, shift);
    return { shift, resumed: true };
  }
  if (options.resumeShiftId) throw new Error('A pinned restart cannot create a new shift');
  if (previous) await retire(tools, options, previous, signal);
  const plannedEnd = options.plannedEnd ?? new Date(tools.clock.now().getTime() + options.config.shiftDurationHours * 3_600_000).toISOString();
  const fetched = await retrySurvey(tools, plannedEnd, signal, async () => { await tools.workspace.hub.fetch(); return true; },
    message => { logLine(tools, '', 'WARN', tools.redact(message)); });
  if (!fetched) throw new FirstFetchDeadline();
  const baseCommit = (await tools.hub.git.run(['rev-parse', '--verify', `refs/remotes/origin/${tools.target.baseBranch}^{commit}`])).trim();
  const shift = ledger.startShift({ id: options.shiftId && options.shiftId !== previous?.id ? options.shiftId : shiftName(tools),
    mode: options.mode ?? 'live', baseCommit, plannedEnd, settings: { repo: tools.target.repo,
      budgetMicros: Math.floor(options.config.maxUsdBudget * 1_000_000), utcOffsetMinutes: -tools.clock.now().getTimezoneOffset() } });
  logLine(tools, shift.id, 'START', startLine(tools, shift));
  return { shift, resumed: false };
}
function nightState(tools: Tools, options: RunShiftOptions, shift: Shift, signal: AbortSignal): Night {
  const idleMs = tools.durable.ledger.events().filter(event => event.shift === shift.id && event.kind === 'idle-time')
    .reduce((total, event) => total + Number(event.data && typeof event.data === 'object' && !Array.isArray(event.data) ? event.data.milliseconds : 0), 0);
  const durationsMs = tools.durable.ledger.events().filter(event => event.shift === shift.id && event.kind === 'item-finished')
    .flatMap(event => event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
      && typeof event.data.milliseconds === 'number' ? [event.data.milliseconds] : []);
  return { tools, options, shift, signal, base: shift.baseCommit, canary: 'unknown', idleMs, stopped: 'time', durationsMs, surveyed: false,
    failures: { message: '', count: 0 }, active: new Map(), lastProgress: tools.clock.now().getTime(),
    lastIdle: Math.floor(idleMs / 900_000) * 900_000, progress: Promise.resolve() };
}
async function finishItems(night: Night): Promise<void> {
  const { tools } = night;
  const closures: ((window: ReturnType<typeof closingWindow>) => Promise<void>)[] = [];
  for (const item of changeItems(tools, night.shift.id, true)) await guardClosure(tools, item, async () => {
    const context = { item, tools, shift: night.shift, change: payload(item).change };
    const facts = await closingFacts(context, night.canary);
    facts.ended = true; facts.budgetExceeded = night.stopped === 'budget' && facts.status !== 'verified';
    if (facts.status !== 'verified' && item.notBefore) {
      facts.status = 'unavailable';
      facts.unavailable = facts.budgetExceeded ? 'the money left for this night does not pay for another attempt' : item.reason;
    }
    const decision = decideOutcome(facts);
    closures.push(window => guardClosure(tools, item, () => closeAtEnd(context, facts, decision, window)));
  });
  const window = closingWindow(tools);
  for (const close of closures) await close(window);
  recordUntouched(tools, night.shift);
  try { await window.attempt(() => finishCanary(tools, night.shift)); }
  catch (error) { emit(night, 'canary-close-failed', `Canary pull request could not be closed: ${error instanceof Error ? error.message : String(error)}`, 'WARN'); }
}
function recordUntouched(tools: Tools, shift: Shift): void {
  const ledger = tools.durable.ledger;
  if (ledger.events(0, { shift: shift.id, kind: 'untouched-summary' }).length) return;
  const untouched = ledger.events(0, { shift: shift.id, kind: 'outcome' }).filter(untouchedOutcome);
  const last = untouched.at(-1);
  if (last) ledger.appendEvent(untouchedSummary(last, untouched.length));
}
async function run(night: Night): Promise<void> {
  const { tools, shift, signal, options } = night;
  const steps = options.steps ?? defaults;
  const epoch = await surveyEpoch(tools, shift.id);
  const initial = await retrySurvey(tools, shift.plannedEnd, signal, () => survey(tools, shift, epoch, signal),
    message => { emit(night, 'survey-unavailable', message, 'WARN'); heartbeat(night); });
  if (!initial) { await schedule(night, steps); return; }
  night.surveyed = true;
  night.base = initial.base;
  night.canary = await checkCanary(tools, shift, initial.base, signal);
  if (night.canary === 'unknown') night.canaryDue = tools.clock.now().getTime() + 300_000;
  await probeAndRank(tools, shift, epoch, steps, signal, error => probeResult(night, error));
  await schedule(night, steps);
}
async function finish(night: Night): Promise<ShiftResult> {
  if (night.stopped === 'interrupted') {
    await report(night);
    night.tools.durable.ledger.appendEvent({ shift: night.shift.id, kind: 'stopped-by-hand', level: 'INFO', message: 'Stopped by hand.' });
    logLine(night.tools, night.shift.id, 'END', 'Stopped by hand. The same command goes on with this shift.');
    return resultOf(night);
  }
  night.canary = await storedGate(night.tools, `${night.shift.id}/canary`);
  await finishItems(night);
  night.tools.durable.ledger.endShift(night.shift.id);
  await report(night);
  const reasons = { time: 'The planned end was reached', budget: budgetReason(night.tools, night.shift.id), errors: 'Stopped after errors' };
  emit(night, 'shift-end', endLine(night.tools, night.shift.id, reasons[night.stopped]));
  return resultOf(night);
}
function settleResumed(tools: Tools, shift: Shift): void {
  releaseUnusedAttemptReservations(tools, shift.id);
  const settled = tools.durable.ledger.settleOpen(shift.id);
  if (settled.count > 0) logLine(tools, shift.id, 'RESUME', `Shift ${shift.id}: settled ${countText(settled.count, 'interrupted reservation at its full amount', 'interrupted reservations at their full amount')}, $${(settled.micros / 1_000_000).toFixed(2)}.`);
}
async function resume(night: Night): Promise<void> {
  const { tools, shift } = night;
  settleResumed(tools, shift);
  await resumeLog(tools, shift);
}
function closingEvents(tools: Tools, options: RunShiftOptions, shift: Shift): () => void {
  return tools.durable.ledger.onEvent(event => {
    if (event.shift !== shift.id) return;
    const word = logWord(event);
    if (word) tools.log.append({ ...event, message: logMessage(tools, event) }, word);
    options.onEvent?.(event);
  });
}
async function retire(tools: Tools, options: RunShiftOptions, shift: Shift, signal: AbortSignal, resumed = false): Promise<void> {
  if (!resumed) recordResume(tools, shift);
  const night = nightState(tools, options, shift, signal);
  night.canary = await storedGate(tools, `${shift.id}/canary`);
  const reason = 'the night ended while Ripcord was not running';
  logLine(tools, shift.id, 'END', `Closing expired shift ${shift.id}: ${reason}.`);
  settleResumed(tools, shift);
  signal.throwIfAborted();
  const unsubscribe = closingEvents(tools, options, shift);
  try { await finishItems(night); }
  finally { unsubscribe(); }
  for (const item of tools.durable.ledger.openItems(shift.id)) tools.durable.ledger.closeItem(item.key, 'not_checked', reason);
  tools.durable.ledger.endShift(shift.id);
  await report(night);
}
function stoppedBy(night: Night, error: unknown): boolean {
  if (night.signal.aborted) {
    night.stopped = night.tools.clock.now().getTime() >= Date.parse(night.shift.plannedEnd) ? 'time' : 'interrupted'; return true;
  }
  if (error instanceof BudgetExceeded) { night.stopped = 'budget'; return true; }
  return false;
}
async function retryPause(night: Night): Promise<void> {
  const left = Date.parse(night.shift.plannedEnd) - night.tools.clock.now().getTime();
  try { await night.tools.clock.sleep(Math.max(1, Math.min(300_000, left)), night.signal); }
  catch (error) { if (!stoppedBy(night, error)) throw error; }
  safeHeartbeat(night);
}
async function keepRunning(night: Night): Promise<void> {
  while (!night.signal.aborted && night.tools.clock.now().getTime() < Date.parse(night.shift.plannedEnd)) {
    try { await run(night); return; }
    catch (error) {
      if (stoppedBy(night, error)) return;
      safeEmit(night, 'service-down', `The night continues after an error: ${error instanceof Error ? error.message : String(error)}`, 'WARN');
      await retryPause(night);
    }
  }
  stoppedBy(night, undefined);
}
async function finishPinned(tools: Tools, options: RunShiftOptions, signal: AbortSignal): Promise<ShiftResult | null> {
  if (!options.resumeShiftId) return null;
  const shift = tools.durable.ledger.requireShift(options.resumeShiftId);
  if (shift.ended === null && Date.parse(shift.plannedEnd) > tools.clock.now().getTime()) return null;
  recordResume(tools, shift);
  await options.onShift?.(shift, false);
  if (shift.ended === null) {
    await cleanStart(tools, signal);
    await retire(tools, options, shift, signal, true);
  } else {
    const unsubscribe = closingEvents(tools, options, shift);
    try { recordUntouched(tools, shift); }
    finally { unsubscribe(); }
    settleResumed(tools, shift);
    await report(nightState(tools, options, shift, signal));
  }
  return resultOf(nightState(tools, options, tools.durable.ledger.requireShift(shift.id), signal));
}
export async function runShift(options: RunShiftOptions): Promise<ShiftResult> {
  const tools = { ...options.tools, config: options.config, target: options.target, clock: options.clock ?? options.tools.clock };
  const controller = new AbortController();
  const interrupt = (): void => { controller.abort(new Error('Shift interrupted')); };
  const relay = (): void => { controller.abort(options.signal?.reason); };
  options.signal?.addEventListener('abort', relay, { once: true });
  if (options.signal?.aborted) relay();
  process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt);
  let unsubscribe: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    const pinned = await finishPinned(tools, options, controller.signal);
    if (pinned) return pinned;
    const notes = await cleanStart(tools, controller.signal);
    const expired = await finishPinned(tools, options, controller.signal);
    if (expired) return expired;
    const { shift, resumed } = await start(tools, options, controller.signal);
    const night = nightState(tools, options, shift, controller.signal);
    unsubscribe = tools.durable.ledger.onEvent(event => {
      if (event.shift !== shift.id) return;
      const word = logWord(event);
      if (word) tools.log.append({ ...event, message: `${shift.mode === 'drill' && !event.message.startsWith('DRILL ') ? 'DRILL ' : ''}${logMessage(tools, event)}` }, word);
      options.onEvent?.(event);
      if (event.kind === 'closed' && event.item?.includes('/c-')) void report(night);
      heartbeat(night);
    });
    await options.onShift?.(shift, resumed);
    if (resumed) await resume(night);
    for (const note of notes) emit(night, 'recovery', note, 'WARN');
    timer = setInterval(() => {
      safeHeartbeat(night);
      if (tools.clock.now().getTime() >= Date.parse(shift.plannedEnd)) controller.abort(new Error('The night ended'));
    }, 1000);
    timer.unref();
    await keepRunning(night);
    return await finish(night);
  } finally {
    if (timer) clearInterval(timer);
    unsubscribe?.();
    options.signal?.removeEventListener('abort', relay);
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
    if (options.releaseLock !== false) tools.durable.lock.release();
  }
}
