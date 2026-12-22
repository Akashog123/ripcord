import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { expect, it, vi } from 'vitest';
import { startSupervisor, type SupervisorOptions } from '../src/cli/supervisor.js';
import { locations } from '../src/cli/paths.js';
import { localTime } from '../src/cli/presentation.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

function expiredNight(root: string, closing: number | null = 0, closesLedger = true) {
  const io = terminal(), order: string[] = [];
  const now = Date.parse('2026-12-23T12:00:00Z');
  const stored = { id: 'old-night', started: '2026-12-22T20:00:00', end: '2026-12-23T01:00:00Z' };
  let active = true;
  const preflight = vi.fn(() => { order.push('checks'); return Promise.resolve(true); });
  const spawn = vi.fn((args: string[]): ChildProcess => {
    const old = args.includes('--shift');
    order.push(old ? 'close' : 'new');
    const events = new EventEmitter();
    const child = Object.assign(events, { connected: true, kill: () => true, send: vi.fn() }) as unknown as ChildProcess;
    queueMicrotask(() => {
      events.emit('message', { type: 'shift', id: old ? stored.id : 'new-night' });
      const code = old ? closing : 0;
      if (old && code === 0 && closesLedger) active = false;
      if (code !== null) events.emit('message', { type: 'ended', code });
      events.emit('exit', code ?? 7, null);
      events.emit('disconnect');
    });
    return child;
  });
  const options: SupervisorOptions = { now: () => now, readShift: () => active ? stored : null, spawn, preflight };
  return { io, order, spawn, preflight, options, now,
    context: { paths: locations(root, {}), env: {}, terminal: io.output, hours: '1', limit: '5' } };
}
it('closes the expired night once before checks and starts a new night with the requested hours and limit', async () => {
  await withDirectory(async root => {
    const state = expiredNight(root);
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(state.order).toEqual(['close', 'checks', 'new']);
    expect(state.spawn.mock.calls).toEqual([[['--shift', 'old-night']], [['--hours', '1', '--limit', '5', '--until', new Date(state.now + 3_600_000).toISOString()]]]);
    expect(state.preflight).toHaveBeenCalledOnce();
    expect(state.io.lines[0]).toBe('The night of 2026-12-22 was not closed. Closing it first.');
    const working = state.io.lines.filter(line => line.startsWith('Working until'));
    expect(working).toHaveLength(1);
    expect(working[0]).toContain(`Working until ${localTime(state.now + 3_600_000)}.`);
    expect(state.io.lines.join('\n')).not.toContain('its stored end');
  });
});
it.each([null, 1, 2, 3, 130])('does not start a new night or run its checks after closing fails with %s', async closing => {
  await withDirectory(async root => {
    const state = expiredNight(root, closing);
    expect(await startSupervisor(state.context, state.options)).toBe(closing ?? 1);
    expect(state.spawn).toHaveBeenCalledExactlyOnceWith(['--shift', 'old-night']);
    expect(state.preflight).not.toHaveBeenCalled();
    expect(state.io.lines.at(-1)).toContain('Closing the old night failed; no new night was started.');
    expect(state.io.lines.join('\n')).not.toContain('Working until');
  });
});
it('requires the old night to be closed in the ledger even after a clean exit zero', async () => {
  await withDirectory(async root => {
    const state = expiredNight(root, 0, false);
    expect(await startSupervisor(state.context, state.options)).toBe(1);
    expect(state.spawn).toHaveBeenCalledOnce();
    expect(state.preflight).not.toHaveBeenCalled();
    expect(state.io.lines.at(-1)).toContain('Closing the old night failed; no new night was started.');
  });
});
it('reports a closing failure rather than starting a night when the closed state cannot be read', async () => {
  await withDirectory(async root => {
    const state = expiredNight(root), readShift = state.options.readShift;
    let reads = 0;
    state.options.readShift = () => {
      if (reads++ > 0) throw new Error('The ledger cannot be read');
      return readShift?.() ?? null;
    };
    expect(await startSupervisor(state.context, state.options)).toBe(1);
    expect(state.spawn).toHaveBeenCalledOnce();
    expect(state.preflight).not.toHaveBeenCalled();
    expect(state.io.lines.at(-1)).toContain('Closing the old night failed; no new night was started.');
  });
});
it('keeps the last good shift and warns once per read failure reason during supervision', async () => {
  await withDirectory(async root => {
    const state = expiredNight(root);
    state.options.now = () => state.now - 86_400_000;
    let reads = 0;
    state.options.readShift = () => {
      if (reads++ === 0) return { id: 'old-night', end: new Date(state.now).toISOString() };
      throw new Error('database busy');
    };
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(state.spawn).toHaveBeenCalledOnce();
    const log = await readFile(join(root, 'runs', 'night-shift.log'), 'utf8');
    expect(log.match(/The stored night could not be read: database busy/gu)).toHaveLength(1);
    expect(log).toContain('WARN');
    expect(reads).toBe(3);
  });
});
it.each([0, 130])('does not start a new night after a person stops the closing crew with %s', async code => {
  await withDirectory(async root => {
    const state = expiredNight(root, code);
    state.options.spawn = args => {
      const child = state.spawn(args);
      queueMicrotask(() => { process.emit('SIGINT'); });
      return child;
    };
    expect(await startSupervisor(state.context, state.options)).toBe(code);
    expect(state.spawn).toHaveBeenCalledOnce();
    expect(state.preflight).not.toHaveBeenCalled();
    expect(state.io.lines.at(-1)).toBe(code === 0 ? 'The night has ended. Report: runs/MORNING_REPORT.md' : 'Stopped. The same command goes on with this shift.');
  });
});
it('still refuses a new night when its checks fail after the old night was closed', async () => {
  await withDirectory(async root => {
    const state = expiredNight(root);
    state.preflight.mockImplementation(() => { state.order.push('checks'); return Promise.resolve(false); });
    expect(await startSupervisor(state.context, state.options)).toBe(1);
    expect(state.order).toEqual(['close', 'checks']);
    expect(state.spawn).toHaveBeenCalledExactlyOnceWith(['--shift', 'old-night']);
  });
});
