import { resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { endProcessesUnder, type ProcessInfo } from '../src/process/leftovers.js';

const folder = resolve('.ripcord/test-tmp/final-list');
const self: ProcessInfo = { pid: 20, ppid: 1, created: 'self', executable: 'node', commandLine: 'self' };
const parent: ProcessInfo = { pid: 30, ppid: 1, created: 'parent', executable: 'node', commandLine: folder };

test('a parent tree kill does not report its already ended matching child as survived', async () => {
  let rows = [self, parent, { ...parent, pid: 31, ppid: 30, created: 'child' }];
  const killTree = vi.fn(async (pid: number, unchanged: () => Promise<boolean>) => {
    if (!await unchanged()) return 'changed' as const;
    if (pid === 30) rows = [self];
    return 'ended' as const;
  });
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree }))
    .toEqual({ ended: [30], survived: [], foreign: [] });
});

test('a still living descendant without the folder stays in survived after its parent is ended', async () => {
  let rows = [self, parent, { ...parent, pid: 31, ppid: 30, created: 'child', commandLine: 'worker' }];
  const killTree = vi.fn(() => { rows = rows.filter(row => row.pid !== 30); return Promise.resolve('ended' as const); });
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree }))
    .toEqual({ ended: [30], survived: [31], foreign: [] });
});

test.each([false, true])('a reused descendant pid is only a survivor when the new process names the folder: %s', async matching => {
  let rows = [self, parent, { ...parent, pid: 31, ppid: 30, created: 'child', commandLine: 'worker' }];
  const killTree = vi.fn(() => {
    rows = [self, { ...parent, pid: 31, created: 'new', commandLine: matching ? folder : 'unrelated' }];
    return Promise.resolve('ended' as const);
  });
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree }))
    .toEqual({ ended: [30], survived: matching ? [31] : [], foreign: [] });
});

test.each([
  ['10', '20'],
  ['2020-01-01T00:00:00Z', '2021-01-01T00:00:00Z'],
  ['/Date(1000)/', '/Date(2000)/'],
])('an older child is not part of a reused parent pid tree: %s', async (created, newer) => {
  let rows = [self, { ...parent, created: newer }, { ...parent, pid: 31, ppid: 30, created, commandLine: 'unrelated' }];
  const killProcess = vi.fn((pid: number) => { rows = rows.filter(row => row.pid !== pid); return Promise.resolve('ended' as const); });
  expect(await endProcessesUnder(folder, { platform: 'linux', pid: self.pid, list: () => Promise.resolve(rows), killProcess }))
    .toEqual({ ended: [30], survived: [], foreign: [] });
  expect(killProcess.mock.calls.map(([pid]) => pid)).toEqual([30]);
});

test('a newer foreign parent pid does not protect an unrelated older Node process', async () => {
  let rows = [self, { ...parent, ppid: 40, created: '10' }, { ...parent, pid: 40, created: '20', executable: 'editor' }];
  const killTree = vi.fn((pid: number) => { rows = rows.filter(row => row.pid !== pid); return Promise.resolve(); });
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree }))
    .toEqual({ ended: [30], survived: [], foreign: [{ pid: 40, name: 'editor' }] });
});

test('a reused parent pid newer than our process is not our ancestor', async () => {
  let rows = [{ ...self, ppid: 30, created: '10' }, { ...parent, created: '20' }];
  const killTree = vi.fn((pid: number) => { rows = rows.filter(row => row.pid !== pid); return Promise.resolve(); });
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree }))
    .toEqual({ ended: [30], survived: [], foreign: [] });
});
