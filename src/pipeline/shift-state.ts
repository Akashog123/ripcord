import { freemem } from 'node:os';
import { serviceOf } from '../durable/service.js';
import type { DurableEvent, Shift, WorkItem } from '../durable/index.js';
import type { Config } from '../config.js';
import type { Target } from '../target/target.js';
import { changeLabel, heartbeatLine } from './texts.js';
import { payload } from './state.js';
import { changeItems } from './survey.js';
import { attemptReservation, crewSpend, settledMicros } from './meter.js';
import type { Steps } from './steps.js';
import type { Clock, ItemFacts, Tools } from './tools.js';

export interface ShiftResult {
  shift: Shift; items: WorkItem[]; canary: ItemFacts['canary']; idleMs: number;
  stopped: 'time' | 'budget' | 'interrupted' | 'errors';
}
export interface RunShiftOptions {
  config: Config; target: Target; tools: Tools; clock?: Clock; signal?: AbortSignal; steps?: Steps;
  mode?: Shift['mode']; shiftId?: string; resumeShiftId?: string; plannedEnd?: string; releaseLock?: boolean;
  onShift?(shift: Shift, resumed: boolean): void | Promise<void>;
  onProgress?(state: ShiftResult): void | Promise<void>;
  onEvent?(event: DurableEvent): void;
}
export interface Night {
  options: RunShiftOptions; tools: Tools; shift: Shift; signal: AbortSignal;
  base: string; canary: ItemFacts['canary']; idleMs: number; stopped: ShiftResult['stopped']; durationsMs: number[]; surveyed: boolean;
  failures: { message: string; count: number }; active: Map<string, { item: WorkItem; since: number }>;
  lastProgress: number; lastIdle: number; progress: Promise<void>;
  cooldownUntil?: number; cooldowns?: number; trial?: boolean; waitingForMoney?: boolean;
  canaryDue?: number; canaryTask?: Promise<void>; reportQueued?: Promise<void>;
}
export function resultOf(night: Night): ShiftResult {
  return { shift: night.tools.durable.ledger.requireShift(night.shift.id), items: changeItems(night.tools, night.shift.id),
    canary: night.canary, idleMs: night.idleMs, stopped: night.stopped };
}
export function emit(night: Night, kind: string, message: string, level: DurableEvent['level'] = 'INFO'): void {
  night.tools.durable.ledger.appendEvent({ shift: night.shift.id, level, kind,
    message: `${night.shift.mode === 'drill' ? 'DRILL ' : ''}${message}` });
}
export function safeEmit(night: Night, kind: string, message: string, level: DurableEvent['level'] = 'WARN'): void {
  try { emit(night, kind, message, level); }
  catch {
    const text = night.tools.redact(message);
    try {
      night.tools.log.append({ sequence: 0, time: night.tools.clock.now().toISOString(), shift: night.shift.id,
        kind, level, message: text, data: null }, level);
    } catch { process.stderr.write(`${text}\n`); }
  }
}
export function safeHeartbeat(night: Night): void {
  try { heartbeat(night); }
  catch (error) { safeEmit(night, 'heartbeat-failed', `Heartbeat could not be recorded: ${error instanceof Error ? error.message : String(error)}`); }
}
export function report(night: Night): Promise<void> {
  if (night.reportQueued) return night.reportQueued;
  night.progress = night.progress.then(() => {
    delete night.reportQueued;
    return night.options.onProgress?.(resultOf(night));
  }).catch((error: unknown) => {
    safeEmit(night, 'report-failed', `Progress report could not be written: ${error instanceof Error ? error.message : String(error)}`, 'WARN');
  });
  night.reportQueued = night.progress;
  return night.progress;
}
export function remaining(night: Night): number {
  return Date.parse(night.shift.plannedEnd) - night.tools.clock.now().getTime();
}
export function crewAvailable(night: Night): boolean {
  return night.options.config.maxUsdBudget * 1_000_000 - night.tools.durable.ledger.spentMicros(night.shift.id) >= attemptReservation(night.tools);
}
export function stopTaking(night: Night): boolean {
  if (night.signal.aborted) { night.stopped = remaining(night) <= 0 ? 'time' : 'interrupted'; return true; }
  if (night.stopped === 'budget' || night.options.config.maxUsdBudget * 1_000_000
    - settledMicros(night.tools, night.shift.id) < attemptReservation(night.tools)) {
    night.stopped = 'budget'; return true;
  }
  if ((night.cooldownUntil ?? 0) > night.tools.clock.now().getTime()) return true;
  if (night.trial && night.active.size > 0) return true;
  return remaining(night) <= usualDuration(night) || !night.surveyed;
}
export function usualDuration(night: Night): number {
  const times = night.durationsMs.toSorted((a, b) => a - b);
  const middle = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[middle] ?? 0 : ((times[middle - 1] ?? 0) + (times[middle] ?? 0)) / 2;
  return Math.min(1_200_000, Math.max(0, median));
}
export function probeResult(night: Night, error: string | null): boolean {
  if (error === null) clearErrors(night);
  else noteError(night, error);
  return night.failures.count < 3;
}
export function clearErrors(night: Night): void {
  night.failures = { message: '', count: 0 }; night.cooldownUntil = 0; night.cooldowns = 0; night.trial = false;
}
export function noteError(night: Night, message: string): void {
  const prior = night.failures;
  night.failures = { message, count: (serviceOf('', prior.message) ?? prior.message) === (serviceOf('', message) ?? message) ? prior.count + 1 : 1 };
  emit(night, 'item-error', message, 'ERROR');
  if ((night.cooldownUntil ?? 0) > night.tools.clock.now().getTime()) return;
  if (night.failures.count >= 3 || night.trial) {
    const minutes = [2, 5, 10, 15][Math.min(night.cooldowns ?? 0, 3)] ?? 15;
    night.cooldowns = (night.cooldowns ?? 0) + 1;
    night.cooldownUntil = night.tools.clock.now().getTime() + minutes * 60_000;
    night.trial = true;
    emit(night, 'repeated-error', `Waiting ${String(minutes)} min before trying one change alone: ${message}`, 'WARN');
  }
}
const working: Readonly<Record<string, string>> = {
  revert: 'Git tries the rollback', witness: 'tests check Git’s rollback', plan: 'the crew plans',
  rewrite: 'Tirion writes', tests: 'test edits are taken back', trace: 'remaining lines are checked',
  suite: 'the test suite runs', inspect: 'the inspector checks', publish: 'the pull request is published', sonar: 'SonarQube checks',
};
function workerLine(night: Night, item: WorkItem, since: number): string {
  const event = night.tools.durable.ledger.events(0, { item: item.key, kind: 'started', last: true })[0];
  const data = event?.data;
  const fields = data !== null && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const step = typeof fields.step === 'string' ? fields.step : '';
  const epoch = typeof fields.epoch === 'string' ? fields.epoch : '';
  const attempt = /^(?:write|prove)-(\d+)$/u.exec(epoch)?.[1];
  const minutes = Math.max(0, Math.floor((night.tools.clock.now().getTime() - (event ? Date.parse(event.time) : since)) / 60_000));
  const attemptText = attempt ? ' attempt ' + attempt : '';
  return `${changeLabel(payload(item).change)}: ${working[step] ?? 'working'}${attemptText} since ${String(minutes)} min`;
}
export function heartbeat(night: Night): void {
  const now = night.tools.clock.now().getTime();
  if (now - night.lastProgress < 300_000) return;
  night.lastProgress = now;
  const items = changeItems(night.tools, night.shift.id);
  const workers = [...night.active.values()].map(({ item, since }) => workerLine(night, item, since));
  emit(night, 'heartbeat', heartbeatLine({ minutesLeft: Math.max(0, remaining(night) / 60_000),
    open: items.filter(item => !item.closed).length, closed: items.filter(item => item.closed).length,
    micros: settledMicros(night.tools, night.shift.id), reservedMicros: night.tools.durable.ledger.spentMicros(night.shift.id) - settledMicros(night.tools, night.shift.id), unknownCalls: crewSpend(night.tools.crew).unknownCalls,
    workers, freeMemoryMb: freemem() / 1024 ** 2 }));
  void report(night);
}
