import { resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { endProcessesUnder, type ProcessInfo } from '../src/process/leftovers.js';

const folder = resolve('.ripcord/test-tmp/review');
const self: ProcessInfo = { pid: 20, ppid: 1, executable: 'node', commandLine: 'self', created: 'self' };
const selected: ProcessInfo = { pid: 30, ppid: 1, executable: 'node', commandLine: folder, created: 'selected' };

test.each(['win32', 'linux'] as const)('protected foreign descendants survive a selected Node parent on %s', async platform => {
  let rows = [self, selected,
    { ...selected, pid: 31, ppid: 30, commandLine: 'own child' },
    { ...selected, pid: 40, ppid: 30, executable: 'foreign-editor' },
    { ...selected, pid: 50, ppid: 40 }];
  const killTree = vi.fn(() => Promise.reject(new Error('A tree kill would destroy the foreign process')));
  const killProcess = vi.fn(async (pid: number, unchanged: () => Promise<boolean>): Promise<'ended' | 'changed'> => {
    if (!await unchanged()) return 'changed';
    rows = rows.filter(row => row.pid !== pid);
    return 'ended';
  });
  expect(await endProcessesUnder(folder, { platform, pid: self.pid, list: () => Promise.resolve(rows), killTree, killProcess }))
    .toEqual({ ended: [30], survived: [], foreign: [{ pid: 40, name: 'foreign-editor' }, { pid: 50, name: 'node' }] });
  expect(killTree).not.toHaveBeenCalled();
  expect(killProcess.mock.calls.map(([pid]) => pid)).toEqual([31, 30]);
  expect(rows.map(row => row.pid)).toEqual([20, 40, 50]);
});

test('a process that vanished during termination is neither ended nor survived', async () => {
  let rows = [self, selected];
  const killTree = vi.fn(() => {
    rows = [self];
    return Promise.resolve('changed' as const);
  });
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree }))
    .toEqual({ ended: [], survived: [], foreign: [] });
});

test('an individual termination failure leaves the selected parent in survived without touching foreign children', async () => {
  const rows = [self, selected, { ...selected, pid: 40, ppid: 30, executable: 'foreign-editor' }, { ...selected, pid: 50, ppid: 40 }];
  const killTree = vi.fn(() => Promise.resolve());
  const killProcess = vi.fn(() => Promise.reject(new Error('Permission denied')));
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree, killProcess }))
    .toEqual({ ended: [], survived: [30], foreign: [{ pid: 40, name: 'foreign-editor' }, { pid: 50, name: 'node' }] });
  expect(killTree).not.toHaveBeenCalled();
  expect(killProcess.mock.calls).toEqual([[30, expect.any(Function)], [30, expect.any(Function)], [30, expect.any(Function)]]);
});
