import type { Config } from '../config.js';
import type { Shift } from '../durable/index.js';
import type { Ledger } from '../durable/ledger.js';
import type { ProgramVersions } from './program-versions.js';

export function missingReports(ledger: Ledger): Shift[] {
  return ledger.database.prepare("SELECT id FROM shift WHERE mode='live' AND ended IS NOT NULL AND NOT EXISTS (SELECT 1 FROM event WHERE event.shift=shift.id AND kind='final-report') ORDER BY started")
    .all().map(row => ledger.requireShift(String(row.id)));
}

export function restoredBudget(config: Config, ledger: Ledger, shift: string): Config {
  const events = ledger.events(0, { shift });
  const data = events.find(event => event.kind === 'shift-started' && event.data !== null && typeof event.data === 'object'
    && !Array.isArray(event.data) && typeof event.data.budgetMicros === 'number')?.data
    ?? events.find(event => event.kind === 'program-start')?.data;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return config;
  const budget = data.budgetMicros;
  return typeof budget === 'number' && Number.isFinite(budget) && budget >= 0 ? { ...config, maxUsdBudget: budget / 1_000_000 } : config;
}
export async function recordProgramStart(ledger: Ledger, data: { shift: string; traceFile: string; budgetMicros: number; versions: ProgramVersions }, send: () => Promise<void>): Promise<void> {
  ledger.appendEvent({ shift: data.shift, level: 'INFO', kind: 'program-start', message: 'Crew program started.',
    data: { traceFile: data.traceFile, budgetMicros: data.budgetMicros, versions: { ...data.versions } } });
  await send();
}
