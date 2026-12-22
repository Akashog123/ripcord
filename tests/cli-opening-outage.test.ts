import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { Unavailable } from '../src/durable/index.js';
import { runNight } from '../src/cli/night.js';
import { watch } from '../src/cli/crew-watch.js';
import { locations } from '../src/cli/paths.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

const mocks = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn(), release: vi.fn(), shift: vi.fn<() => { id: string; plannedEnd: string } | null>() }));
vi.mock('../src/pipeline/tools.js', async original => ({ ...await original<typeof import('../src/pipeline/tools.js')>(), createTools: mocks.open }));
vi.mock('../src/durable/index.js', async original => ({ ...await original<typeof import('../src/durable/index.js')>(),
  acquireInstanceLock: () => ({ release: mocks.release }),
  openDurable: () => Promise.resolve({ ledger: { openShift: () => mocks.shift(), events: () => [] }, close: mocks.close }),
  // Native promise timers do not advance with the watchdog's fake clock.
  sleep: (milliseconds: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const abort = (): void => { clearTimeout(timer); reject(new DOMException('The operation was aborted', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, milliseconds);
    signal?.addEventListener('abort', abort, { once: true });
  }),
}));
vi.mock('../src/process/programs.js', () => ({ findProgram: () => process.execPath }));
vi.mock('../src/target/target.js', async original => ({ ...await original<typeof import('../src/target/target.js')>(), loadTarget: () => ({}) }));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.resetAllMocks(); });
it.each([false, true])('ends opening at the planned end with code 1, using stored end: %s', async stored => {
  await withDirectory(async cwd => {
    vi.useFakeTimers();
    const start = Date.now(), end = start + (stored ? 2000 : 3600);
    mocks.shift.mockReturnValue(stored ? { id: 'stored', plannedEnd: new Date(end).toISOString() } : null);
    const entered = Promise.withResolvers<undefined>();
    mocks.open.mockImplementation(() => { entered.resolve(undefined); return Promise.reject(new Unavailable('offline')); });
    const env = { SHIFT_DURATION_HOURS: '0.001' }, io = terminal();
    const night = runNight({ paths: locations(cwd, env), env, terminal: io.output });
    await entered.promise;
    await vi.advanceTimersByTimeAsync(3600);
    expect(await night).toBe(1);
    expect(mocks.open).toHaveBeenCalledOnce();
    const sentence = 'GitHub was not reachable until the planned end.';
    expect(io.lines.join('\n')).toContain(sentence);
    expect(await readFile(join(cwd, 'runs', 'night-shift.log'), 'utf8')).toContain(sentence);
    expect(mocks.close).toHaveBeenCalledOnce();
    expect(mocks.release).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
it('records the redacted unexpected failure before passing the original error on', async () => {
  await withDirectory(async cwd => {
    const error = new Error('fixture-secret could not open');
    mocks.open.mockRejectedValue(error);
    const io = terminal(), env = { FIXTURE_TOKEN: 'fixture-secret' };
    await expect(runNight({ paths: locations(cwd, env), env, terminal: io.output })).rejects.toBe(error);
    const text = await readFile(join(cwd, 'runs', 'night-shift.log'), 'utf8');
    expect(text).toContain(' ERROR    ');
    expect(text).toContain('[redacted] could not open');
    expect(text).not.toContain('fixture-secret');
  });
});
it('keeps the watchdog alive during a fourteen minute first clone and during retries, and clears the timer after a stop', async () => {
  await withDirectory(async cwd => {
    const connected = Object.getOwnPropertyDescriptor(process, 'connected'), send = Object.getOwnPropertyDescriptor(process, 'send');
    const events = new EventEmitter(), hung = vi.fn();
    const kill = vi.fn(() => { events.emit('exit', null, 'SIGKILL'); events.emit('disconnect'); return true; });
    const child = Object.assign(events, { connected: true, kill }) as unknown as ChildProcess;
    Object.defineProperty(process, 'connected', { configurable: true, value: true });
    Object.defineProperty(process, 'send', { configurable: true, value: (message: unknown, callback: () => void) => { events.emit('message', message); callback(); } });
    let opening: (() => void) | undefined;
    const entered = new Promise<void>(resolve => { opening = resolve; });
    mocks.open.mockImplementation(() => {
      opening?.();
      return new Promise((_, reject) => { setTimeout(() => { reject(new Unavailable('Origin is away')); }, 14 * 60_000); });
    });
    const io = terminal();
    try {
      vi.useFakeTimers();
      const night = runNight({ paths: locations(cwd, {}), env: {}, terminal: io.output });
      await entered;
      const ended = watch(child, () => undefined, hung);
      await vi.advanceTimersByTimeAsync(20 * 60_000);
      expect(kill).not.toHaveBeenCalled();
      expect(hung).not.toHaveBeenCalled();
      process.emit('message', { type: 'stop' }, undefined);
      await vi.advanceTimersByTimeAsync(14 * 60_000);
      expect(await night).toBe(130);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
      expect(hung).toHaveBeenCalledOnce();
      expect(await ended).toEqual({ code: null, signal: 'SIGKILL', clean: 130 });
      expect(mocks.open).toHaveBeenCalledTimes(2);
      expect(io.lines.filter(line => line.includes('Trying again'))).toHaveLength(1);
      expect(mocks.close).toHaveBeenCalledOnce();
      expect(mocks.release).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      if (connected) Object.defineProperty(process, 'connected', connected); else Reflect.deleteProperty(process, 'connected');
      if (send) Object.defineProperty(process, 'send', send); else Reflect.deleteProperty(process, 'send');
    }
  });
});
