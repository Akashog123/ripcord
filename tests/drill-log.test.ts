import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { DrillLog } from '../src/drill/log.js';
import { ShiftLog, type DurableEvent } from '../src/durable/index.js';
import { withDirectory } from './fixtures/repo.js';

afterEach(() => { vi.unstubAllEnvs(); });

it.each([
  ['UTC', '2030-01-01 00:00:00 +00:00'],
  ['Asia/Kolkata', '2030-01-01 05:30:00 +05:30'],
  ['America/New_York', '2029-12-31 19:00:00 -05:00'],
])('writes readable DRILL timestamps to disk and the terminal in %s', async (zone, timestamp) => {
  vi.stubEnv('TZ', zone);
  await withDirectory(async root => {
    const output: string[] = [];
    const log = new DrillLog(root, line => { output.push(line); });
    const event: DurableEvent = { sequence: 1, time: '2030-01-01T00:00:00.000Z', shift: 'drill', kind: 'resume', level: 'INFO',
      message: 'DRILL Planner continues\nnot a forged line', data: null };
    log.append(event);
    log.append({ ...event, kind: 'started', message: 'Inspector starts inspect.' }, 'START');
    expect(output).toEqual([
      `${timestamp} DRILL RESUME   Planner continues\\u000anot a forged line`,
      `${timestamp} DRILL START    Inspector starts inspect.`,
    ]);
    expect(await readFile(log.file, 'utf8')).toBe(output.join('\n') + '\n');
    expect(output.every(line => /^\d{4}-\d\d-\d\d .* DRILL /u.test(line))).toBe(true);
    const live = new ShiftLog(join(root, 'live.log'));
    live.append({ ...event, message: 'Live shift continues.' });
    expect(await readFile(live.file, 'utf8')).toBe(`${timestamp.replace(' ', 'T').replace(' +', '+').replace(' -', '-')} RESUME   Live shift continues.\n`);
  });
});
