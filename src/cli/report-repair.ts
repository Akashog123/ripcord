import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Locations } from './paths.js';

export function unreportedShift(paths: Locations): string | null {
  const file = join(paths.state, 'state.db');
  if (!existsSync(file)) return null;
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    if (!database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='shift'").get()) return null;
    const latest = database.prepare("SELECT id, ended FROM shift WHERE mode='live' ORDER BY started DESC, rowid DESC LIMIT 1").get();
    if (!latest || latest.ended === null) return null;
    const report = database.prepare("SELECT 1 FROM event WHERE shift=? AND kind='final-report' LIMIT 1").get(String(latest.id));
    return report ? null : String(latest.id);
  } finally { database.close(); }
}
