import type { Config } from '../config.js';
import type { Ledger } from '../durable/ledger.js';
import type { ProgramVersions } from './program-versions.js';

export function restoredBudget(config: Config, ledger: Ledger, shift: string): Config {
  const data = ledger.events().find(event => event.shift === shift && event.kind === 'program-start')?.data;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return config;
  const budget = data.budgetMicros;
  return typeof budget === 'number' && Number.isFinite(budget) && budget >= 0 ? { ...config, maxUsdBudget: budget / 1_000_000 } : config;
}
export async function recordProgramStart(ledger: Ledger, data: { shift: string; traceFile: string; budgetMicros: number; versions: ProgramVersions }, send: () => Promise<void>): Promise<void> {
  ledger.appendEvent({ shift: data.shift, level: 'INFO', kind: 'program-start', message: 'Crew program started.',
    data: { traceFile: data.traceFile, budgetMicros: data.budgetMicros, versions: { ...data.versions } } });
  await send();
}
