import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { startSupervisor, type SupervisorOptions } from '../src/cli/supervisor.js';
import { locations } from '../src/cli/paths.js';
import { nightLog } from '../src/cli/night-log.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

type End = 'crash' | 'crash-after-end' | 'spawn-error' | 'throw' | number;
function world(root: string, endings: End[], resumed = true) {
  const io = terminal(), waits: number[] = [];
  let time = Date.parse('2026-12-22T21:00:00Z'), active = resumed;
  const end = new Date(time + 4 * 3_600_000).toISOString();
  const preflight = vi.fn(() => Promise.resolve(true));
  const spawn = vi.fn((args: string[]): ChildProcess => {
    const ending = endings.shift();
    if (ending === undefined) throw new Error('Unexpected start: ' + args.join(' '));
    if (ending === 'throw') throw new Error('EAGAIN');
    const events = new EventEmitter();
    const child = Object.assign(events, { connected: true, kill: () => true }) as unknown as ChildProcess;
    queueMicrotask(() => {
      if (ending === 'spawn-error') { events.emit('error', new Error('ENOMEM')); return; }
      if (ending !== 3) events.emit('message', { type: 'shift', id: 'stored' });
      if (ending === 'crash-after-end') time = Date.parse(end) + 1;
      if (ending === 0) active = false;
      if (typeof ending === 'number') events.emit('message', { type: 'ended', code: ending });
      events.emit('exit', typeof ending === 'number' ? ending : 7, null);
      events.emit('disconnect');
    });
    return child;
  });
  const options: SupervisorOptions = { spawn, preflight, now: () => time, readShift: () => active ? { id: 'stored', end } : null,
    sleep: ms => { waits.push(ms); time += ms; return Promise.resolve(); } };
  return { io, waits, spawn, preflight, options,
    context: { paths: locations(root, {}), env: {}, terminal: io.output, hours: '1', limit: '5' } };
}
it('never checks or refuses a resumed night, pins its arguments and recovers from repeated busy exits outside the crash allowance', async () => {
  await withDirectory(async root => {
    const state = world(root, [3, 3, 3, 3, 3, 3, 'crash', 0]);
    state.preflight.mockResolvedValue(false);
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(state.preflight).not.toHaveBeenCalled();
    expect(state.waits).toEqual([60_000, 60_000, 60_000, 60_000, 60_000, 60_000, 5000]);
    expect(state.spawn.mock.calls.every(([args]) => args.join(' ') === '--shift stored')).toBe(true);
    expect(state.io.lines.filter(line => line.includes('workspace is busy'))).toHaveLength(1);
    expect(state.io.lines.filter(line => line.includes('crew goes on'))).toHaveLength(1);
    expect(state.io.lines[0]).toMatch(/^Working until \d{2}:\d{2}\. Ctrl\+C/u);
  });
});
it.each(['fetch', 'busy', 'crash', 'retry wait'] as const)('does not restart an opening crew when %s reaches the planned end', async deadline => {
  await withDirectory(async root => {
    const state = world(root, [], false);
    let time = Date.parse('2026-12-22T21:00:00Z');
    state.options.now = () => time;
    const spawn = vi.fn((): ChildProcess => {
      const events = new EventEmitter();
      const child = Object.assign(events, { connected: true, kill: () => true }) as unknown as ChildProcess;
      queueMicrotask(() => {
        time += deadline === 'retry wait' ? 3_599_999 : 3_600_000;
        if (deadline === 'fetch') {
          state.io.output.write('The night ended before GitHub could be reached. No change was checked; run npx ripcord start again.');
          events.emit('message', { type: 'ended', code: 1 });
        } else if (deadline === 'busy') events.emit('message', { type: 'ended', code: 3 });
        else nightLog(state.context.paths, state.context.env, state.io.output).append({ sequence: 0,
          time: new Date(time).toISOString(), shift: '-', kind: 'crew-error', level: 'ERROR', message: 'Crew fixture crashed.', data: null });
        events.emit('exit', deadline === 'busy' ? 3 : 1, null);
        events.emit('disconnect');
      });
      return child;
    });
    state.options.spawn = spawn;
    state.options.sleep = ms => { state.waits.push(ms); time += ms; return Promise.resolve(); };
    expect(await startSupervisor(state.context, state.options)).toBe(deadline === 'busy' ? 3 : 1);
    expect(spawn).toHaveBeenCalledOnce();
    expect(state.waits).toEqual(deadline === 'retry wait' ? [5000] : []);
    const fetchMessage = 'The night ended before GitHub could be reached. No change was checked; run npx ripcord start again.';
    expect(state.io.lines.filter(line => line === fetchMessage)).toHaveLength(deadline === 'fetch' ? 1 : 0);
    if (deadline === 'fetch') expect(state.io.lines.at(-1)).toBe(fetchMessage);
    else if (deadline === 'busy') expect(state.io.lines.at(-1)).toBe('Another process still holds this night; see npx ripcord status.');
    else {
      expect(state.io.lines.at(-1)).toContain('The planned end has passed. The crew could not finish;');
      expect(state.io.lines.at(-1)).toContain('Last error: Crew fixture crashed.');
    }
  });
});

it('waits fifteen minutes and resets the crash allowance instead of abandoning an open night', async () => {
  await withDirectory(async root => {
    const state = world(root, ['crash', 'crash', 'crash', 'crash', 'crash', 'crash', 'crash', 0]);
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(state.waits).toEqual([5000, 10000, 20000, 40000, 60000, 900_000, 5000]);
    expect(state.spawn).toHaveBeenCalledTimes(8);
  });
});
it.each(['spawn-error', 'throw'] as const)('recovers from an operating-system spawn failure: %s', async failure => {
  await withDirectory(async root => {
    const state = world(root, [failure, 0]);
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(state.waits).toEqual([5000]);
    expect(state.spawn).toHaveBeenCalledTimes(2);
  });
});
it('repeats the last redacted crew error when it gives up', async () => {
  await withDirectory(async root => {
    const state = world(root, Array.from({ length: 6 }, () => 'crash'), false);
    state.context.env = { FIXTURE_TOKEN: 'fixture-secret' };
    const spawn = state.spawn;
    state.options.spawn = args => {
      if (spawn.mock.calls.length === 0) nightLog(state.context.paths, state.context.env, state.io.output).append({ sequence: 0,
        time: '2026-12-22T21:00:00Z', shift: '-', kind: 'crew-error', level: 'ERROR', message: 'fixture-secret origin failed', data: null });
      return spawn(args);
    };
    expect(await startSupervisor(state.context, state.options)).toBe(1);
    expect(state.io.lines.at(-1)).toContain('Last error: [redacted] origin failed');
    expect(state.io.lines.at(-1)).not.toContain('fixture-secret');
  });
});
it('does not blame an earlier night when killed crews leave no ERROR line', async () => {
  await withDirectory(async root => {
    await mkdir(join(root, 'runs'));
    await writeFile(join(root, 'runs', 'night-shift.log'), '2026-12-21T21:00:00+00:00 ERROR    earlier night\n');
    const state = world(root, Array.from({ length: 6 }, () => 'crash'), false);
    expect(await startSupervisor(state.context, state.options)).toBe(1);
    expect(state.io.lines.at(-1)).not.toContain('Last error:');
  });
});
it('uses --limit instead of an invalid environment limit when computing the new end', async () => {
  await withDirectory(async root => {
    const state = world(root, [0], false);
    const context = { paths: state.context.paths, terminal: state.context.terminal, limit: state.context.limit,
      env: { MAX_USD_BUDGET: 'invalid', SHIFT_DURATION_HOURS: '2' } };
    expect(await startSupervisor(context, state.options)).toBe(0);
    expect(state.preflight).toHaveBeenCalledOnce();
    expect(state.spawn.mock.calls[0]?.[0]).toContain('2026-12-22T23:00:00.000Z');
  });
});
it('refuses a new night before spawning when preflight gives a definite no', async () => {
  await withDirectory(async root => {
    const state = world(root, [], false);
    state.preflight.mockResolvedValue(false);
    expect(await startSupervisor(state.context, state.options)).toBe(1);
    expect(state.preflight).toHaveBeenCalledOnce();
    expect(state.spawn).not.toHaveBeenCalled();
  });
});
it('survives a log that cannot be opened and prints the restart line anyway', async () => {
  await withDirectory(async root => {
    await mkdir(join(root, 'runs', 'night-shift.log'), { recursive: true });
    const state = world(root, ['crash', 0]);
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(state.io.lines.join('\n')).toContain('Starting it again (1 of 5).');
    expect(state.spawn).toHaveBeenCalledTimes(2);
  });
});
it('lets a person stop during a retry wait and does not start another crew', async () => {
  await withDirectory(async root => {
    const state = world(root, [3]);
    state.options.sleep = () => { process.emit('SIGINT'); return Promise.resolve(); };
    expect(await startSupervisor(state.context, state.options)).toBe(130);
    expect(state.spawn).toHaveBeenCalledOnce();
    expect(state.io.lines.at(-1)).toBe('Stopped. The same command goes on with this shift.');
  });
});
it('reports a completed night when Ctrl+C races with a clean crew exit', async () => {
  await withDirectory(async root => {
    const state = world(root, [0]);
    state.options.spawn = args => {
      const child = state.spawn(args);
      queueMicrotask(() => { process.emit('SIGINT'); });
      return child;
    };
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(state.io.lines.at(-1)).toBe('The night has ended. Report: runs/MORNING_REPORT.md');
    expect(state.spawn).toHaveBeenCalledOnce();
  });
});
it('does not send a stop or kill an exited crew while its IPC is draining', async () => {
  await withDirectory(async root => {
    const state = world(root, []), events = new EventEmitter();
    const send = vi.fn(), kill = vi.fn(() => true);
    const child = Object.assign(events, { connected: true, send, kill }) as unknown as ChildProcess;
    state.options.spawn = () => {
      queueMicrotask(() => {
        events.emit('message', { type: 'ended', code: 0 });
        events.emit('exit', 0, null);
        process.emit('SIGINT');
        process.emit('SIGINT');
        events.emit('disconnect');
      });
      return child;
    };
    expect(await startSupervisor(state.context, state.options)).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(kill).not.toHaveBeenCalled();
    expect(state.io.lines.at(-1)).toBe('The night has ended. Report: runs/MORNING_REPORT.md');
  });
});
it('sends one stop request to a live crew even when Ctrl+C is repeated', async () => {
  await withDirectory(async root => {
    const state = world(root, []), events = new EventEmitter();
    const send = vi.fn(), kill = vi.fn(() => true);
    const child = Object.assign(events, { connected: true, send, kill }) as unknown as ChildProcess;
    state.options.spawn = () => {
      queueMicrotask(() => {
        process.emit('SIGINT');
        process.emit('SIGINT');
        events.emit('message', { type: 'ended', code: 130 });
        events.emit('exit', 130, null);
        events.emit('disconnect');
      });
      return child;
    };
    expect(await startSupervisor(state.context, state.options)).toBe(130);
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'stop' }, expect.any(Function));
    expect(kill).not.toHaveBeenCalled();
  });
});
it.each([0, 'crash'] as const)('restarts a crew that dies after the end exactly once: %s', async ending => {
  await withDirectory(async root => {
    const state = world(root, ['crash-after-end', ending]);
    expect(await startSupervisor(state.context, state.options)).toBe(ending === 0 ? 0 : 1);
    expect(state.waits).toEqual([5000]);
    expect(state.spawn.mock.calls).toEqual([[['--shift', 'stored']], [['--shift', 'stored']]]);
    expect(state.preflight).not.toHaveBeenCalled();
  });
});
it('uses the stored planned end, retries once there to finish the report and stops if the workspace stays busy', async () => {
  await withDirectory(async root => {
    const state = world(root, Array.from({ length: 241 }, () => 3));
    expect(await startSupervisor(state.context, state.options)).toBe(3);
    expect(state.waits).toHaveLength(240);
    expect(state.waits.reduce((sum, ms) => sum + ms, 0)).toBe(4 * 3_600_000);
    expect(state.spawn).toHaveBeenCalledTimes(241);
    expect(state.io.lines.at(-1)).toBe('Another process still holds this night; see npx ripcord status.');
    const log = await readFile(join(root, 'runs', 'night-shift.log'), 'utf8');
    expect(log).not.toContain('Another process still holds');
    expect(log).not.toContain('could not finish');
  });
});
