import { resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { endProcessesUnder, type ProcessInfo } from '../src/process/leftovers.js';

const folder = resolve('.ripcord/test-tmp/shell-survivors');
const self: ProcessInfo = { pid: 20, ppid: 1, created: '1', executable: 'node', commandLine: 'self' };
const parent: ProcessInfo = { pid: 30, ppid: 1, created: '10', executable: 'node', commandLine: folder };
const shell: ProcessInfo = { pid: 31, ppid: 30, created: '20', executable: 'cmd.exe', commandLine: 'cmd.exe /c .\\loop.cmd' };

test.each(['win32', 'linux'] as const)('an unsignalled shell in an ended tree is remembered and named on %s', async platform => {
  const child = { ...shell, executable: platform === 'win32' ? 'cmd.exe' : 'sh' };
  let rows = [self, parent, child];
  const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
  const killTree = vi.fn(() => Promise.reject(new Error('A tree kill would signal the shell')));
  const killProcess = vi.fn(async (pid: number, unchanged: () => Promise<boolean>) => {
    expect(pid).toBe(parent.pid);
    expect(await unchanged()).toBe(true);
    rows = rows.filter(row => row.pid !== pid);
    return Promise.resolve('ended' as const);
  });
  try {
    expect(await endProcessesUnder(folder, { platform, pid: self.pid, list: () => Promise.resolve(rows), killTree, killProcess }))
      .toEqual({ ended: [30], survived: [31], foreign: [] });
    expect(killTree).not.toHaveBeenCalled();
    expect(killProcess).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      `Recovery blocked by running processes: ${platform === 'win32' ? 'cmd' : 'sh'} (PID 31).`, { code: 'RIPCORD_SURVIVORS' });
  } finally { warning.mockRestore(); }
});

test.each(['gone', 'reused'] as const)('a remembered shell that is %s in the final listing is not a survivor', async state => {
  let rows = [self, parent, shell];
  const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
  const killProcess = vi.fn((pid: number) => {
    expect(pid).toBe(parent.pid);
    rows = state === 'gone' ? [self] : [self, { ...shell, ppid: 1, created: '30' }];
    return Promise.resolve('ended' as const);
  });
  try {
    expect(await endProcessesUnder(folder, { platform: 'win32', pid: self.pid, list: () => Promise.resolve(rows), killProcess }))
      .toEqual({ ended: [30], survived: [], foreign: [] });
    expect(killProcess).toHaveBeenCalledOnce();
    expect(warning).not.toHaveBeenCalled();
  } finally { warning.mockRestore(); }
});

test('new children and grandchildren of a remembered shell are also survivors without being signalled', async () => {
  let rows = [self, parent, shell];
  const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
  const killProcess = vi.fn((pid: number) => {
    expect(pid).toBe(parent.pid);
    rows = [self, { ...shell, pid: 33, ppid: 32, created: '40', executable: 'node', commandLine: 'grandchild' },
      { ...shell, pid: 32, ppid: 31, created: '30', executable: 'node', commandLine: 'child' }, shell];
    return Promise.resolve('ended' as const);
  });
  try {
    expect(await endProcessesUnder(folder, { platform: 'win32', pid: self.pid, list: () => Promise.resolve(rows), killProcess }))
      .toEqual({ ended: [30], survived: [33, 32, 31], foreign: [] });
    expect(killProcess).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      'Recovery blocked by running processes: node (PID 33), node (PID 32), cmd (PID 31).', { code: 'RIPCORD_SURVIVORS' });
  } finally { warning.mockRestore(); }
});

test('a new child is remembered even when its remembered shell parent is already gone', async () => {
  let rows = [self, parent, shell];
  const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
  const killProcess = vi.fn((pid: number) => {
    expect(pid).toBe(parent.pid);
    rows = [self, { ...shell, pid: 32, ppid: 31, created: '30', executable: 'node', commandLine: 'new child' }];
    return Promise.resolve('ended' as const);
  });
  try {
    expect(await endProcessesUnder(folder, { platform: 'win32', pid: self.pid, list: () => Promise.resolve(rows), killProcess }))
      .toEqual({ ended: [30], survived: [32], foreign: [] });
    expect(killProcess).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      'Recovery blocked by running processes: node (PID 32).', { code: 'RIPCORD_SURVIVORS' });
  } finally { warning.mockRestore(); }
});

test.each(['older', 'reused-parent'] as const)('a newly listed process with an %s parent link is not claimed', async state => {
  let rows = [self, parent, shell];
  const killProcess = vi.fn((pid: number) => {
    expect(pid).toBe(parent.pid);
    const child = { ...shell, pid: 32, ppid: 31, created: state === 'older' ? '15' : '40', executable: 'node', commandLine: 'unrelated' };
    rows = state === 'older' ? [self, child] : [self, { ...shell, ppid: 1, created: '30' }, child];
    return Promise.resolve('ended' as const);
  });
  expect(await endProcessesUnder(folder, { platform: 'win32', pid: self.pid, list: () => Promise.resolve(rows), killProcess }))
    .toEqual({ ended: [30], survived: [], foreign: [] });
  expect(killProcess).toHaveBeenCalledOnce();
});
