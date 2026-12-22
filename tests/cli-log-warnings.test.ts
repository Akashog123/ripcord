import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { ShiftLog } from '../src/durable/shift-log.js';
import { createRedactor } from '../src/redact.js';
import { routeWarning } from '../src/cli/warnings.js';
import { nightLog, presentLog } from '../src/cli/night-log.js';
import { locations } from '../src/cli/paths.js';
import { localTime } from '../src/cli/presentation.js';
import { localTimestamp } from '../src/durable/time.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
it('keeps the full local timestamp and pipeline words in the file but shortens only the screen', async () => {
  vi.stubEnv('TZ', 'Asia/Kolkata');
  await withDirectory(async root => {
    const io = terminal(), paths = locations(root, {});
    const shift = 'abcdefab-1234-1234-1234-abcdef123456';
    const event = { sequence: 1, shift, time: '2026-12-22T14:31:05Z', level: 'INFO' as const, kind: 'take', data: null,
      item: `${shift}/c-0123456789`, message: 'Started prove-1/suite: fixture-secret\nnext line' };
    nightLog(paths, { FIXTURE_TOKEN: 'fixture-secret' }, io.output).append(event);
    const file = await readFile(join(root, 'runs', 'night-shift.log'), 'utf8');
    expect(file).toBe('2026-12-22T20:01:05+05:30 TAKE     Started prove-1/suite: [redacted]\\u000anext line\n');
    expect(io.lines).toEqual(['20:01 TAKE     Started the full suite runs: [redacted]\\u000anext line']);
    expect(file).not.toContain('fixture-secret');
  });
});
it('retries a locked log twice without ending work, then retains old lines ahead of the next successful write', async () => {
  vi.useFakeTimers();
  const write = vi.fn<(file: string, text: string) => void>(), screen = vi.fn<(line: string) => void>();
  write.mockImplementation(() => { throw new Error('disk full'); });
  const log = new ShiftLog('unused.log', createRedactor(['secret']), { screen, write });
  expect(() => { log.appendLine('secret\nold'); }).not.toThrow();
  expect(screen).toHaveBeenCalledExactlyOnceWith('[redacted]\\u000aold');
  await vi.advanceTimersByTimeAsync(50);
  expect(write).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
  write.mockImplementation(() => undefined);
  log.appendLine('next');
  expect(write).toHaveBeenLastCalledWith('unused.log', '[redacted]\\u000aold\nnext\n');
  expect(screen.mock.calls.map(([line]) => line)).toEqual(['[redacted]\\u000aold', 'next']);
});
it('recovers during a short retry and keeps the full time in the file, both outputs redacted and on one line', async () => {
  vi.useFakeTimers();
  const write = vi.fn<(file: string, text: string) => void>(), screen = vi.fn<(line: string) => void>();
  write.mockImplementationOnce(() => { throw new Error('locked'); });
  const log = new ShiftLog('unused.log', createRedactor(['secret']), { screen, write, present: presentLog });
  log.append({ sequence: 1, shift: 'night', time: '2026-12-22T21:00:00Z', level: 'WARN', kind: 'example', data: null,
    message: 'secret\nDo not forge a line', item: 'survey/baseline' });
  await vi.advanceTimersByTimeAsync(25);
  expect(write).toHaveBeenCalledTimes(2);
  const time = new Date('2026-12-22T21:00:00Z');
  expect(write.mock.calls[1]?.[1]).toBe(`${localTimestamp(time)} WARN     [redacted]\\u000aDo not forge a line\n`);
  expect(screen).toHaveBeenCalledExactlyOnceWith(`${localTime(time.toISOString())} WARN     [redacted]\\u000aDo not forge a line`);
  expect(screen.mock.calls[0]?.[0]).not.toMatch(/secret|survey\/baseline|T21:00:00Z/u);
  expect(vi.getTimerCount()).toBe(0);
});
it('hides exactly the SQLite experimental warning, logs our warnings, and preserves every other warning', () => {
  const own = vi.fn(), other = vi.fn();
  const sqlite = new Error('SQLite is an experimental feature and might change at any time');
  sqlite.name = 'ExperimentalWarning';
  routeWarning(sqlite, own, other);
  expect(own).not.toHaveBeenCalled();
  expect(other).not.toHaveBeenCalled();
  routeWarning(Object.assign(new Error('Recovery blocked'), { code: 'RIPCORD_SURVIVORS' }), own, other);
  expect(own).toHaveBeenCalledExactlyOnceWith('Recovery blocked');
  for (const warning of [new Error(sqlite.message), Object.assign(new Error('Another feature is experimental'), { name: 'ExperimentalWarning' }), new Error('ordinary warning')]) {
    routeWarning(warning, own, other);
    expect(other).toHaveBeenLastCalledWith(warning);
  }
  expect(other).toHaveBeenCalledTimes(3);
});
