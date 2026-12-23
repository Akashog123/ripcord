import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Locations } from './paths.js';
export { locations, type Locations } from './paths.js';
import { Ledger, type Shift } from '../durable/ledger.js';
import { createGit } from '../git/git.js';
import { createRedactor } from '../redact.js';
import { CommandError } from './terminal.js';

export const outcomes = ['ready', 'unwitnessed', 'tangled', 'brings_back', 'gave_up', 'not_checked'] as const;
export function openLedger(paths: Locations): Ledger {
  const file = join(paths.state, 'state.db');
  if (!existsSync(file)) throw new CommandError('No stored night was found; check the Ripcord folder.');
  return new Ledger(file, { outcomes });
}
export function liveShifts(ledger: Ledger): Shift[] {
  return ledger.database.prepare("SELECT id FROM shift WHERE mode='live' ORDER BY started DESC, rowid DESC").all().map(row => ledger.requireShift(String(row.id)));
}
export function latestShift(ledger: Ledger, id?: string): Shift {
  const found = id ?? liveShifts(ledger)[0]?.id;
  if (typeof found !== 'string') throw new CommandError('No stored shift was found; check the Ripcord folder.');
  try { return ledger.requireShift(found); }
  catch { throw new CommandError('The shift was not found; use npx ripcord status to see the latest shift.', 2); }
}
export function storedGit(paths: Locations) {
  if (!existsSync(paths.hub)) throw new CommandError('The hub is missing; restore target-workspace before reading this night.');
  return createGit({ gitDir: paths.hub, redact: createRedactor([]) });
}
