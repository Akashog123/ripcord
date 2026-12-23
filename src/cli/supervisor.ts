import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { loadConfig } from '../config.js';
import { watch, type WatchOptions } from './crew-watch.js';
import { preflight } from './night-checks.js';
import { nightLog } from './night-log.js';
import { failureReason } from './night-errors.js';
import { unreportedShift } from './report-repair.js';
import type { ChildEnd } from './crew-watch.js';
import type { ShiftLog } from '../durable/shift-log.js';
import type { Locations } from './paths.js';
import { localDate, localTime } from './presentation.js';
import { CommandError, type Terminal } from './terminal.js';

export interface StartContext { paths: Locations; env: NodeJS.ProcessEnv; terminal: Terminal; shift?: string; hours?: string; limit?: string; until?: string }
interface OpenShift { id: string; end: string; started?: string }
export interface SupervisorOptions extends WatchOptions {
  entry?: string; prefix?: string[]; waits?: readonly number[]; now?: () => number;
  preflight?: () => Promise<boolean>; readShift?: () => OpenShift | null;
  readUnreported?: () => string | null;
  spawn?: (args: string[]) => ChildProcess;
  sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
export function commandEnvironment(context: Pick<StartContext, 'env' | 'hours' | 'limit'>): NodeJS.ProcessEnv {
  return { ...context.env,
    ...(context.hours === undefined ? {} : { SHIFT_DURATION_HOURS: context.hours }),
    ...(context.limit === undefined ? {} : { MAX_USD_BUDGET: context.limit }) };
}
export function shiftArguments(context: Pick<StartContext, 'hours' | 'limit' | 'until'>): string[] {
  const args: string[] = [];
  for (const [name, value] of [['hours', context.hours], ['limit', context.limit]] as const) {
    if (value === undefined) continue;
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0 || name === 'hours' && number > 24) throw new CommandError(`Use a positive ${name}${name === 'hours' ? ' of at most 24' : ''}; run npx ripcord start again.`, 2);
    args.push(`--${name}`, value);
  }
  if (context.until !== undefined) {
    const end = Date.parse(context.until), left = end - Date.now();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(context.until) || !Number.isFinite(left) || left <= 0 || left > 86_400_000) {
      throw new CommandError('Use an ISO --until time in the next 24 hours; run npx ripcord start again.', 2);
    }
    args.push('--until', context.until);
  }
  return args;
}
function openShift(paths: Locations): OpenShift | null {
  const file = join(paths.state, 'state.db');
  if (!existsSync(file)) return null;
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    if (!database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='shift'").get()) return null;
    const row = database.prepare("SELECT id, started, planned_end FROM shift WHERE mode='live' AND ended IS NULL ORDER BY started DESC, rowid DESC LIMIT 1").get();
    return row ? { id: String(row.id), end: String(row.planned_end), started: String(row.started) } : null;
  } finally { database.close(); }
}
function stopHandler(now: () => number, stopped: AbortController, child: () => ChildProcess | undefined): () => void {
  let firstStop: number | undefined;
  return () => {
    if (firstStop !== undefined) {
      if (now() - firstStop > 2000) child()?.kill('SIGKILL');
      return;
    }
    firstStop = now(); stopped.abort();
    const crew = child();
    if (crew?.connected) crew.send({ type: 'stop' }, () => { /* A concurrent exit also satisfies the stop. */ });
  };
}
function spawnCrew(context: StartContext, options: SupervisorOptions, args: string[]): ChildProcess {
  if (options.spawn) return options.spawn(args);
  const entry = options.entry ?? fileURLToPath(new URL('../index.js', import.meta.url));
  return spawn(process.execPath, [...options.prefix ?? [], resolve(entry), 'night', ...args], {
    cwd: context.paths.cwd, env: context.env, shell: false, stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
  });
}
function restartDelay(restarts: number[], now: number, waits: readonly number[]): number | null {
  while (restarts.length && now - (restarts[0] ?? 0) >= 3_600_000) restarts.shift();
  if (restarts.length >= 5) return null;
  const wait = waits[restarts.length] ?? 60000;
  restarts.push(now);
  return wait;
}
interface SupervisorState {
  context: StartContext; options: SupervisorOptions; now: () => number; readShift: () => OpenShift | null;
  log: ShiftLog; stopped: AbortController; restarts: number[]; shift: string | undefined;
  child: ChildProcess | undefined; blocked: boolean;
  startedAt: number; firstCrewAt: number | undefined; plannedEnd: number | undefined; closingRetry: boolean;
}
function note(state: SupervisorState, message: string): void {
  state.log.append({ sequence: 0, time: new Date(state.now()).toISOString(), shift: state.shift ?? '-', level: 'WARN', kind: 'restart', data: null, message });
}
async function runCrew(state: SupervisorState, args: string[]): Promise<ChildEnd> {
  try {
    state.startedAt = state.now();
    state.firstCrewAt ??= state.startedAt;
    const child = spawnCrew(state.context, state.options, state.shift ? ['--shift', state.shift] : args);
    state.child = child;
    child.once('exit', () => { if (state.child === child) state.child = undefined; });
    return await watch(child, id => {
      state.shift = id;
      const open = state.readShift();
      if (open?.id === id) state.plannedEnd = Date.parse(open.end);
      if (state.blocked) { note(state, 'The workspace is available. The crew goes on with this night.'); state.blocked = false; }
    }, () => { note(state, 'The crew process gave no sign of life for 10 minutes. Ending it and starting it again.'); }, state.options);
  } catch { return { code: null, signal: null, clean: null }; }
  finally { state.child = undefined; }
}
function retryWait(state: SupervisorState, ended: ChildEnd, open: OpenShift | null): number | null {
  if (open && ended.clean === 3) {
    if (!state.blocked) note(state, 'The workspace is busy. Trying again every 60 seconds until the planned end.');
    state.blocked = true;
    return 60_000;
  }
  const wait = restartDelay(state.restarts, state.now(), state.options.waits ?? [5000, 10000, 20000, 40000, 60000]);
  if (wait !== null) {
    note(state, `The crew process ended with ${ended.signal ?? String(ended.code)}. Starting it again (${String(state.restarts.length)} of 5).`);
    return wait;
  }
  if (!open) return null;
  note(state, 'The crew process ended five times. Waiting 15 minutes before trying again.');
  state.restarts.length = 0;
  return 900_000;
}
function plannedEndFailure(state: SupervisorState): { code: number } {
  note(state, 'The planned end has passed. The crew could not finish; run npx ripcord report to read the stored results.' + failureReason(state.context.paths, state.firstCrewAt ?? state.startedAt));
  return { code: 1 };
}
function nextTry(state: SupervisorState, ended: ChildEnd): { code: number } | { wait: number } {
  const active = state.readShift(), open = active?.id === state.shift ? active : null;
  if (ended.clean === 3 && state.plannedEnd !== undefined && state.plannedEnd <= state.now()) {
    state.context.terminal.write('Another process still holds this night; see npx ripcord status.');
    return { code: 3 };
  }
  if (ended.clean !== null && (!open || ended.clean === 0 || ended.clean === 130)) return { code: ended.clean };
  if (state.plannedEnd !== undefined && state.plannedEnd <= state.now()) {
    if (state.shift && ended.clean === null && state.startedAt < state.plannedEnd && !state.closingRetry) {
      state.closingRetry = true;
      note(state, 'The crew ended while closing this night. Starting it once more in 5 seconds to finish its report.');
      return { wait: 5000 };
    }
    return plannedEndFailure(state);
  }
  const wait = retryWait(state, ended, open);
  if (wait === null) {
    state.context.terminal.write('The crew process ended too often; inspect runs/night-shift.log before starting it again.' + failureReason(state.context.paths, state.firstCrewAt ?? state.startedAt));
    return { code: 1 };
  }
  return { wait: open ? Math.min(wait, Math.max(0, Date.parse(open.end) - state.now())) : wait };
}
function stoppedResult(state: SupervisorState, ended: ChildEnd): number {
  if (ended.clean === 0) {
    state.context.terminal.write('The night has ended. Report: runs/MORNING_REPORT.md');
    return 0;
  }
  state.context.terminal.write('Stopped. The same command goes on with this shift.');
  return 130;
}
async function supervise(state: SupervisorState, args: string[]): Promise<number> {
  const isStopped = (): boolean => state.stopped.signal.aborted;
  const stop = stopHandler(state.now, state.stopped, () => state.child);
  const sleep = state.options.sleep ?? (async (ms: number, signal: AbortSignal) => { await delay(ms, undefined, { signal }); });
  for (const signal of signals) process.on(signal, stop);
  try {
    while (!isStopped()) {
      if (!state.shift && state.plannedEnd !== undefined && state.plannedEnd <= state.now()) return plannedEndFailure(state).code;
      const ended = await runCrew(state, args);
      if (isStopped()) return stoppedResult(state, ended);
      const action = nextTry(state, ended);
      if ('code' in action) return action.code;
      try { await sleep(action.wait, state.stopped.signal); }
      catch (error) { if (!isStopped()) throw error; }
    }
    state.context.terminal.write('Stopped. The same command goes on with this shift.');
    return 130;
  } finally { for (const signal of signals) process.removeListener(signal, stop); }
}
async function closeExpired(state: SupervisorState, stored: OpenShift): Promise<number | undefined> {
  state.context.terminal.write(`The night of ${localDate(stored.started ?? stored.end)} was not closed. Closing it first.`);
  const stop = stopHandler(state.now, state.stopped, () => state.child);
  for (const signal of signals) process.on(signal, stop);
  let failure: number;
  try {
    const ended = await runCrew(state, []);
    if (state.stopped.signal.aborted) return stoppedResult(state, ended);
    if (ended.clean === 0 && state.readShift()?.id !== stored.id) { state.shift = undefined; state.plannedEnd = undefined; return undefined; }
    failure = ended.clean === 0 ? 1 : ended.clean ?? 1;
  } catch { failure = 1; }
  finally { for (const signal of signals) process.removeListener(signal, stop); }
  state.context.terminal.write('Closing the old night failed; no new night was started. Inspect runs/night-shift.log and try again.');
  return failure;
}
function rememberedShift(read: () => OpenShift | null, initial: OpenShift | null, warn: (message: string) => void): () => OpenShift | null {
  let last = initial;
  const reasons = new Set<string>();
  return () => {
    try { last = read(); }
    catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (!reasons.has(reason)) {
        reasons.add(reason);
        warn(`The stored night could not be read: ${reason}`);
      }
    }
    return last;
  };
}
async function repairReport(context: StartContext, options: SupervisorOptions): Promise<void> {
  try {
    const shift = (options.readUnreported ?? (() => unreportedShift(context.paths)))();
    if (!shift) return;
    const child = spawnCrew(context, options, ['--shift', shift]);
    const ended = await watch(child, () => undefined, () => undefined, options);
    if (ended.clean === 0) return;
  } catch {
    // The old report must not prevent a new night from starting.
  }
  context.terminal.write('The last report could not be repaired; run npx ripcord report to read the stored results.');
}
export async function startSupervisor(context: StartContext, options: SupervisorOptions = {}): Promise<number> {
  const args = shiftArguments(context), readShift = options.readShift ?? (() => openShift(context.paths));
  let stored = readShift();
  const now = options.now ?? Date.now;
  const state: SupervisorState = { context, options, now, readShift, shift: stored?.id, child: undefined, blocked: false,
    startedAt: now(), firstCrewAt: undefined, plannedEnd: stored ? Date.parse(stored.end) : undefined, closingRetry: false,
    log: nightLog(context.paths, context.env, context.terminal), stopped: new AbortController(), restarts: [] };
  state.readShift = rememberedShift(readShift, stored, message => { note(state, message); });
  if (stored && Date.parse(stored.end) <= now()) {
    const failed = await closeExpired(state, stored);
    if (failed !== undefined) return failed;
    stored = null;
  }
  if (!stored) {
    await repairReport(context, options);
    if (!await (options.preflight?.() ?? preflight(context.paths.cwd, commandEnvironment(context), context.terminal))) return 1;
  }
  const end = stored?.end ?? context.until ?? new Date(now() + Number(context.hours ?? loadConfig(commandEnvironment(context), context.paths.cwd).shiftDurationHours) * 3_600_000).toISOString();
  context.terminal.write(`Working until ${localTime(end)}. Ctrl+C stops it, the same command goes on. Report: runs/MORNING_REPORT.md`);
  if (stored) context.terminal.write(`Going on with this night; its stored end ${localTime(stored.end)} counts, not --hours or --limit.`);
  state.plannedEnd = Date.parse(end);
  return supervise(state, stored ? args : [...args.filter((value, index) => value !== '--until' && args[index - 1] !== '--until'), '--until', end]);
}
