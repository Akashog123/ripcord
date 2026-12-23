import { countText } from '../durable/count.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { acquireInstanceLock, AlreadyRunningError } from '../durable/instance-lock.js';
import type { DurableEvent, Ledger, Shift, WorkItem } from '../durable/ledger.js';
import type { Locations } from './paths.js';
import { terminalText, type Terminal } from './terminal.js';
import { liveShifts, openLedger } from './stored.js';
import { duration, localDate, localTime, outcomeCount, stepNames, wrap } from './presentation.js';
import { logWord } from '../pipeline/log.js';
import { presentLog } from './night-log.js';
import { groupedOutcomes } from '../durable/untouched.js';

function fields(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function openStep(events: DurableEvent[]): DurableEvent | undefined {
  const active = new Map<string, DurableEvent>();
  for (const event of events) {
    const data = fields(event.data), key = `${String(data.epoch)}/${String(data.step)}`;
    if (event.kind === 'started') { active.delete(key); active.set(key, event); }
    if (['finished', 'crashed', 'verdict', 'failed', 'unavailable', 'poisoned', 'adopted', 'crew-call-refused'].includes(event.kind)) active.delete(key);
  }
  return [...active.values()].at(-1);
}
export function instanceRunning(paths: Locations): boolean {
  const file = join(paths.state, 'instance.lock');
  if (!existsSync(file)) return false;
  try { const lock = acquireInstanceLock(file); lock.release(); return false; }
  catch (error) {
    if (error instanceof AlreadyRunningError) return true;
    throw error;
  }
}
function worker(item: WorkItem, events: DurableEvent[], now: Date): string | null {
  const event = openStep(events.filter(event => event.item === item.key));
  if (!event) return null;
  const data = fields(event.data), change = fields(fields(item.payload).change);
  const label = typeof change.pr === 'number' ? `#${String(change.pr)}` : item.title.slice(0, 32);
  const step = typeof data.step === 'string' ? stepNames[data.step] ?? 'working' : 'working';
  const attempt = typeof data.epoch === 'string' ? /^(?:write|prove)-(\d+)$/u.exec(data.epoch)?.[1] : undefined;
  const attemptText = attempt ? ', attempt ' + attempt : '';
  return `  ${label}  ${step}${attemptText}, since ${duration(now.getTime() - Date.parse(event.time))}`;
}
function stateOf(shift: Shift, events: DurableEvent[], open: number, now: Date, running?: boolean): string {
  if (shift.ended !== null) return `ended at ${localTime(shift.ended)}`;
  if (running === undefined) return 'open; crew state not known';
  if (running) return `running since ${localTime(shift.started)}, ${duration(Date.parse(shift.plannedEnd) - now.getTime())} left`;
  return `stopped without an end at ${localTime(events.at(-1)?.time ?? shift.started)}, ${countText(open, 'change was', 'changes were')} open.`;
}
function spend(ledger: Ledger, shift: Shift, events: DurableEvent[]): string {
  const totals = ledger.database.prepare('SELECT COALESCE(SUM(COALESCE(s.settled,0)),0) AS spent, COALESCE(SUM(CASE WHEN s.settled IS NULL THEN s.reserved ELSE 0 END),0) AS reserved FROM spend s JOIN work_item w ON w.key=s.item WHERE w.shift=?').get(shift.id);
  const budget = fields(events.find(event => event.kind === 'program-start')?.data).budgetMicros;
  const dollars = (value: unknown): string => `$${(Number(value ?? 0) / 1_000_000).toFixed(2)}`;
  const limit = typeof budget === 'number' ? ' of ' + dollars(budget) : '; budget not recorded';
  const reserved = Number(totals?.reserved ?? 0) > 0 ? `, up to ${dollars(totals?.reserved)} more reserved (estimated)` : '';
  return `${dollars(totals?.spent)} spent${limit}${reserved}`;
}
function counts(items: WorkItem[]): string {
  const totals = new Map<string, number>();
  for (const item of items) if (item.outcome) totals.set(item.outcome, (totals.get(item.outcome) ?? 0) + 1);
  const done = items.filter(item => item.closed !== null).length;
  const breakdown = totals.size ? ': ' + [...totals].map(([name, count]) => outcomeCount(name, count)).join(', ') : '';
  return `${String(done)} done${breakdown}. ${String(items.length - done)} waiting.`;
}
export function statusLines(ledger: Ledger, shift: Shift, now = new Date(), running?: boolean): string[] {
  const items = ledger.items(shift.id).filter(item => /^c-[a-f\d]{10}$/iu.test(item.name));
  const events = ledger.events().filter(event => event.shift === shift.id), open = items.filter(item => item.closed === null);
  const lastActivity = Date.parse(events.at(-1)?.time ?? shift.started);
  if (running) running = Number.isFinite(lastActivity) && now.getTime() - lastActivity < 600_000;
  const repo = fields(events.find(event => event.kind === 'shift-started')?.data).repo;
  const name = `${localDate(shift.started)}-${localTime(shift.started).replace(':', '')}`;
  const header = wrap(`Night ${name} on ${typeof repo === 'string' ? repo : 'a repository not recorded'}, ${stateOf(shift, events, open.length, now, running)}`, 100);
  const workers = running && shift.ended === null ? open.map(item => worker(item, events, now)).filter((line): line is string => line !== null) : [];
  const recent = groupedOutcomes(events).flatMap(event => {
    const word = logWord(event);
    return word === undefined ? [] : [`  ${localTime(event.time)}  ${event.level === word ? word : event.level + '  ' + word}  ${event.message}`];
  }).slice(-5);
  return [...header, ...(shift.ended === null && running === false ? ['npx ripcord start goes on with it.'] : []), `Base ${shift.baseCommit}`, ...wrap(counts(items), 100), spend(ledger, shift, events), '', 'Working now',
    ...workers.slice(0, 5), ...(workers.length ? [] : ['  No change is running.']), ...(workers.length > 5 ? ['  More changes are running; use npx ripcord report.'] : []),
    '', 'Last lines of the log', ...recent].map(line => terminalText(presentLog(line)).slice(0, 100)).slice(0, 25);
}
export function showStatus(paths: Locations, terminal: Terminal): void {
  const running = instanceRunning(paths);
  const empty = (): void => { terminal.write(running
    ? 'Ripcord is running, but no night is open yet. See runs/night-shift.log.'
    : 'No night yet. Start one with npx ripcord start.'); };
  if (!existsSync(join(paths.state, 'state.db'))) { empty(); return; }
  using ledger = openLedger(paths);
  const shifts = liveShifts(ledger), shift = shifts.find(value => value.ended === null) ?? shifts[0];
  if (!shift) { empty(); return; }
  const prefix = running && shift.ended !== null
    ? ['Ripcord is running, but no night is open right now. This is the last one:'] : [];
  for (const line of [...prefix, ...(running ? ['Ripcord is still working in this folder.'] : []), ...statusLines(ledger, shift, new Date(), running)].slice(0, 25)) terminal.write(line);
}
