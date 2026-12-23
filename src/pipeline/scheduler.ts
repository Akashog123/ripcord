import { BudgetExceeded, Unavailable, type WorkItem } from '../durable/index.js';
import { closeChange, postpone, undoChange } from './change.js';
import { retryCanary } from './canary-retry.js';
import { checkCanary } from './canary.js';
import { changeItems, probeAndRank, survey } from './survey.js';
import { idleLine } from './texts.js';
import { crashReason, payload } from './state.js';
import { clearErrors, crewAvailable, emit, heartbeat, noteError, probeResult, remaining, report, stopTaking, type Night } from './shift-state.js';
import type { Steps } from './steps.js';
import { closingFacts, guardClosure } from './finalize.js';
import { changeLabel, plainText } from './texts.js';
import { waitingForCanary } from './canary-retry.js';
import { surveyEpoch } from './epochs.js';
import { beginAttemptReservation, budgetReason } from './meter.js';

async function work(night: Night, item: WorkItem, steps: Steps): Promise<void> {
  const started = night.tools.clock.now().getTime();
  let release: (() => void) | undefined;
  try {
    release = beginAttemptReservation(night.tools, item.key, 0);
    night.active.set(item.key, { item, since: started });
    emit(night, 'take', `${changeLabel(payload(item).change)} ${plainText(item.title)}`);
    const result = await undoChange({ item, tools: night.tools, steps, signal: night.signal, canary: night.canary });
    if (result.status === 'closed') {
      if (result.facts.budgetExceeded) night.stopped = 'budget';
      const milliseconds = Math.max(0, night.tools.clock.now().getTime() - started);
      night.durationsMs.push(milliseconds);
      night.tools.durable.ledger.appendEvent({ shift: night.shift.id, item: item.key, kind: 'item-finished', level: 'INFO',
        message: 'Change finished.', data: { milliseconds } });
      if (!result.facts.budgetExceeded && result.facts.status === 'poisoned') noteError(night, crashReason(night.tools, item));
      else clearErrors(night);
      await report(night);
    } else if (result.status === 'postponed' && result.facts.unavailable !== waitingForCanary) {
      noteError(night, result.facts.unavailable ?? 'The service is unavailable');
    }
  } catch (error) {
    if (night.signal.aborted) return;
    await guardClosure(night.tools, item, () => closeFailed(night, item, error));
    await report(night);
  } finally { try { release?.(); } finally { night.active.delete(item.key); heartbeat(night); } }
}
async function closeFailed(night: Night, item: WorkItem, error: unknown): Promise<void> {
  const message = night.tools.redact(error instanceof Error ? error.message : String(error));
  const context = { tools: night.tools, item, shift: night.shift, change: payload(item).change };
  if (error instanceof Unavailable) { await postpone(context, message, error.retryAfterMs); noteError(night, message); return; }
  const reason = error instanceof BudgetExceeded ? budgetReason(night.tools, night.shift.id) : `Not checked: ${message}.`;
  const facts = await closingFacts(context, night.canary);
  facts.ended = true;
  await closeChange(context, facts, { outcome: 'not_checked', sentence: reason, blockedBy: [] }, night.signal);
  if (error instanceof BudgetExceeded) night.stopped = 'budget';
  else noteError(night, message);
  await report(night);
}
function eligible(night: Night): WorkItem | undefined {
  const now = night.tools.clock.now().toISOString();
  return changeItems(night.tools, night.shift.id, true).find(item => !night.active.has(item.key)
    && !payload(item).advisoriesPending && (item.notBefore === null || item.notBefore <= now));
}
async function pause(night: Night, milliseconds: number): Promise<void> {
  const until = night.tools.clock.now().getTime() + Math.max(1, Math.min(milliseconds, remaining(night)));
  do {
    const now = night.tools.clock.now().getTime();
    const heartbeatDue = Math.max(1, 300_000 - (now - night.lastProgress));
    try { await night.tools.clock.sleep(Math.min(until - now, heartbeatDue), night.signal); }
    catch (error) { if (!night.signal.aborted) throw error; }
    heartbeat(night);
    retryCanary(night);
    if (night.canaryTask) await night.canaryTask;
  } while (!night.signal.aborted && night.tools.clock.now().getTime() < until);
}
async function wait(night: Night, milliseconds: number, idle: boolean): Promise<void> {
  const started = night.tools.clock.now().getTime();
  await pause(night, milliseconds);
  if (idle) {
    const elapsed = Math.max(0, night.tools.clock.now().getTime() - started);
    night.idleMs += elapsed;
    night.tools.durable.ledger.appendEvent({ shift: night.shift.id, level: 'INFO', kind: 'idle-time', message: 'Waiting for new merges on main.', data: { milliseconds: elapsed } });
    if (night.idleMs - night.lastIdle >= 900_000) {
      night.lastIdle = night.idleMs;
      emit(night, 'idle', idleLine(900));
    }
  }
  heartbeat(night);
}
async function poll(night: Night, steps: Steps): Promise<void> {
  await night.tools.workspace.hub.fetch();
  const head = (await night.tools.hub.git.run(['rev-parse', '--verify', `refs/remotes/origin/${night.tools.target.baseBranch}^{commit}`])).trim();
  if (night.surveyed && (head === night.base || stopTaking(night))) return;
  const epoch = await surveyEpoch(night.tools, night.shift.id, night.surveyed ? `survey-${head.slice(0, 10)}` : 'survey');
  night.base = (await survey(night.tools, night.shift, epoch, night.signal)).base;
  if (!night.surveyed) {
    night.surveyed = true;
    night.canary = await checkCanary(night.tools, night.shift, night.base, night.signal);
    if (night.canary === 'unknown') night.canaryDue = night.tools.clock.now().getTime() + 300_000;
  }
  await probeAndRank(night.tools, night.shift, epoch, steps, night.signal, error => probeResult(night, error));
}
async function whenWaiting(night: Night, steps: Steps): Promise<boolean> {
  const pending = changeItems(night.tools, night.shift.id, true);
  const cooldown = night.options.config.pollCooldownSeconds * 1000;
  const now = night.tools.clock.now().getTime();
  const due = pending.flatMap(item => item.notBefore && Date.parse(item.notBefore) > now ? [Date.parse(item.notBefore)] : []);
  const next = due.length && !stopTaking(night) ? Math.max(1, Math.min(...due) - now) : cooldown;
  await wait(night, Math.min(cooldown, next), !pending.length);
  if (ended(night)) return false;
  try {
    await poll(night, steps);
  } catch (error) {
    night.signal.throwIfAborted();
    if (error instanceof BudgetExceeded) throw error;
    emit(night, 'poll-unavailable', error instanceof Error ? error.message : String(error), 'WARN');
  }
  return true;
}
function ended(night: Night): boolean {
  stopTaking(night);
  return night.signal.aborted || remaining(night) <= 0 || night.stopped === 'budget';
}
async function waitForWorker(night: Night, running: Map<string, Promise<void>>): Promise<void> {
  const tasks = [...running.values(), ...(night.canaryTask ? [night.canaryTask] : [])];
  const now = night.tools.clock.now().getTime();
  const due = changeItems(night.tools, night.shift.id, true).flatMap(item =>
    !running.has(item.key) && item.notBefore && Date.parse(item.notBefore) > now ? [Date.parse(item.notBefore)] : []);
  if (running.size >= night.options.config.workers || !due.length) { await Promise.race(tasks); return; }
  const controller = new AbortController();
  const relay = (): void => { controller.abort(night.signal.reason); };
  night.signal.addEventListener('abort', relay, { once: true });
  if (night.signal.aborted) relay();
  try {
    await Promise.race([...tasks, night.tools.clock.sleep(Math.min(...due) - now, controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted) throw error;
    })]);
  } finally { controller.abort(); night.signal.removeEventListener('abort', relay); }
}
function moneyWait(night: Night, item: WorkItem | undefined, running: number): void {
  if (crewAvailable(night)) { night.waitingForMoney = false; return; }
  if (!item || !running || running >= night.options.config.workers || night.waitingForMoney) return;
  night.waitingForMoney = true;
  emit(night, 'money-wait', 'New changes wait until running work gives back its reserved money.');
}
export async function schedule(night: Night, steps: Steps): Promise<void> {
  const running = new Map<string, Promise<void>>();
  const timer = setInterval(() => { retryCanary(night); }, 1000);
  timer.unref();
  try {
    while (!ended(night)) {
      retryCanary(night);
      const item = eligible(night);
      if (item && !stopTaking(night) && running.size < night.options.config.workers && crewAvailable(night)) {
        const task = work(night, item, steps).finally(() => { running.delete(item.key); });
        running.set(item.key, task);
        continue;
      }
      moneyWait(night, item, running.size);
      if (running.size) { await waitForWorker(night, running); continue; }
      if (night.canaryTask) { await night.canaryTask; continue; }
      if (!await whenWaiting(night, steps)) break;
    }
  } finally {
    clearInterval(timer);
    await Promise.allSettled([...running.values(), ...(night.canaryTask ? [night.canaryTask] : [])]);
  }
}
