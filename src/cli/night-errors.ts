import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locations } from './paths.js';
import { nightLog } from './night-log.js';
import type { StartContext } from './supervisor.js';

export function recordFailure(context: StartContext, error: unknown): void {
  nightLog(context.paths, context.env, context.terminal).append({ sequence: 0, time: new Date().toISOString(), shift: context.shift ?? '-',
    level: 'ERROR', kind: 'crew-error', message: error instanceof Error ? error.message : String(error), data: null });
}
export function failureReason(paths: Locations, firstCrewAt: number): string {
  try {
    const lines = readFileSync(join(paths.cwd, 'runs', 'night-shift.log'), 'utf8').trimEnd().split('\n');
    const since = Math.floor(firstCrewAt / 1000) * 1000;
    const reason = lines.map(line => /^(\S+) ERROR {4}(.*)$/u.exec(line))
      .findLast(match => match !== null && Date.parse(match[1] ?? '') >= since)?.[2];
    return reason ? ` Last error: ${reason}` : '';
  } catch { return ''; }
}
