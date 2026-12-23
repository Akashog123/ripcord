import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { startSupervisor } from '../src/cli/supervisor.js';
import { unreportedShift } from '../src/cli/report-repair.js';
import { locations } from '../src/cli/paths.js';
import { outcomes } from '../src/cli/stored.js';
import { Ledger } from '../src/durable/ledger.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

function closedNight(root: string) {
  const paths = locations(root, {});
  using ledger = new Ledger(join(paths.state, 'state.db'), { outcomes });
  ledger.startShift({ id: 'old', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date() });
  ledger.endShift('old');
  return paths;
}
it.each([0, 1, 3, 'crash', 'throw'])('tries an unreported closed night once before preflight and carries on after %s', async result => {
  await withDirectory(async root => {
    const paths = closedNight(root), io = terminal(), order: string[] = [];
    const spawn = vi.fn((args: string[]): ChildProcess => {
      const repair = args.includes('--shift');
      order.push(repair ? 'repair' : 'new');
      if (repair && result === 'throw') throw new Error('spawn failed');
      const events = new EventEmitter();
      const child = Object.assign(events, { connected: true, kill: () => true }) as unknown as ChildProcess;
      queueMicrotask(() => {
        const code = repair ? result : 0;
        if (typeof code === 'number') events.emit('message', { type: 'ended', code });
        events.emit('exit', typeof code === 'number' ? code : 7, null);
        events.emit('disconnect');
      });
      return child;
    });
    const preflight = vi.fn(() => { order.push('checks'); return Promise.resolve(true); });
    expect(await startSupervisor({ paths, env: {}, terminal: io.output, hours: '1' }, { spawn, preflight })).toBe(0);
    expect(order).toEqual(['repair', 'checks', 'new']);
    const end = spawn.mock.calls[1]?.[0][3];
    expect(end).toBeDefined();
    expect(spawn.mock.calls).toEqual([[['--shift', 'old']], [['--hours', '1', '--until', end]]]);
    expect(io.lines.filter(line => line.includes('could not be repaired'))).toHaveLength(result === 0 ? 0 : 1);
  });
});
it('reads only the latest live shift and requires a final-report event for that shift', async () => {
  await withDirectory(root => {
    const paths = closedNight(root);
    expect(unreportedShift(paths)).toBe('old');
    using ledger = new Ledger(join(paths.state, 'state.db'), { outcomes });
    ledger.startShift({ id: 'drill', mode: 'drill', baseCommit: 'a'.repeat(40), plannedEnd: new Date() });
    ledger.endShift('drill');
    ledger.appendEvent({ shift: 'drill', kind: 'final-report', level: 'INFO', message: 'Other report.' });
    expect(unreportedShift(paths)).toBe('old');
    ledger.appendEvent({ shift: 'old', kind: 'final-report', level: 'INFO', message: 'Both reports written.' });
    expect(unreportedShift(paths)).toBeNull();
    ledger.startShift({ id: 'new', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date() });
    expect(unreportedShift(paths)).toBeNull();
    ledger.endShift('new');
    expect(unreportedShift(paths)).toBe('new');
    return Promise.resolve();
  });
});
it('reports a failed repair lookup once and still starts the new crew', async () => {
  await withDirectory(async root => {
    const io = terminal();
    const spawn = vi.fn(() => {
      const events = new EventEmitter();
      queueMicrotask(() => { events.emit('message', { type: 'ended', code: 0 }); events.emit('exit', 0, null); events.emit('disconnect'); });
      return Object.assign(events, { connected: true, kill: () => true }) as unknown as ChildProcess;
    });
    expect(await startSupervisor({ paths: locations(root, {}), env: {}, terminal: io.output }, {
      spawn, preflight: () => Promise.resolve(true), readUnreported: () => { throw new Error('busy'); },
    })).toBe(0);
    expect(spawn).toHaveBeenCalledOnce();
    expect(io.lines.filter(line => line.includes('could not be repaired'))).toHaveLength(1);
  });
});
