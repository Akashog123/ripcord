import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import { endProcessesUnder, parsePsProcesses, type ProcessInfo } from '../src/process/leftovers.js';
import { listProcesses } from '../src/process/process-list.js';
import { baseEnv } from '../src/process/run-process.js';
import { findProgram } from '../src/process/programs.js';
import { terminateProcessTree } from '../src/process/tree.js';
import { temporary } from './helpers.js';

const folder = resolve('.ripcord/test-tmp/shells');
const self: ProcessInfo = { pid: 20, ppid: 1, executable: 'node', commandLine: 'self', created: 'self' };
const owned: ProcessInfo = { pid: 30, ppid: 40, executable: 'node', commandLine: folder, created: 'owned' };

test.each(['cmd', 'powershell', 'pwsh', 'sh', 'bash', 'dash', 'zsh'])('%s never protects an owned child and only ends after its last child', async name => {
  let rows = [self, { ...owned, pid: 40, ppid: 1, executable: name }, owned];
  const order: number[] = [];
  const killProcess = vi.fn(async (pid: number, unchanged: () => Promise<boolean>) => {
    expect(await unchanged()).toBe(true);
    if (pid === 40) expect(rows.some(row => row.ppid === pid)).toBe(false);
    rows = rows.filter(row => row.pid !== pid);
    order.push(pid);
    return 'ended' as const;
  });
  const killTree = vi.fn(async (pid: number, unchanged: () => Promise<boolean>) => {
    expect(await unchanged()).toBe(true);
    expect(pid).toBe(30);
    rows = rows.filter(row => row.pid !== pid);
    order.push(pid);
  });
  expect(await endProcessesUnder(folder, { pid: 20, list: () => Promise.resolve(rows), killProcess, killTree }))
    .toEqual({ ended: [30, 40], survived: [], foreign: [] });
  expect(order).toEqual([30, 40]);
});

test('a shell with a foreign child is left alive, but does not protect a separate owned child', async () => {
  let rows = [self, { ...owned, pid: 40, ppid: 1, executable: 'cmd' }, owned,
    { ...owned, pid: 50, ppid: 40, executable: 'editor' }, { ...owned, pid: 60, ppid: 50 }];
  const killTree = vi.fn((pid: number) => {
    expect(pid).toBe(30);
    rows = rows.filter(row => row.pid !== pid);
    return Promise.resolve();
  });
  const killProcess = vi.fn(() => Promise.reject(new Error('Must not end a shell with children')));
  expect(await endProcessesUnder(folder, { platform: 'win32', pid: 20, list: () => Promise.resolve(rows), killTree, killProcess }))
    .toEqual({ ended: [30], survived: [40], foreign: [{ pid: 50, name: 'editor' }, { pid: 60, name: 'node' }] });
  expect(killProcess).not.toHaveBeenCalled();
});

test('a deferred shell that exits with its child is not a surviving writer', async () => {
  let rows = [self, { ...owned, pid: 40, ppid: 1, executable: 'cmd' }, owned];
  const killProcess = vi.fn(() => Promise.reject(new Error('The shell already exited')));
  const killTree = vi.fn((pid: number) => {
    expect(pid).toBe(30);
    rows = [self];
    return Promise.resolve();
  });
  expect(await endProcessesUnder(folder, { pid: 20, list: () => Promise.resolve(rows), killTree, killProcess }))
    .toEqual({ ended: [30], survived: [], foreign: [] });
  expect(killProcess).not.toHaveBeenCalled();
});

test.each(['gone', 'reused', 'reused-matching'] as const)('a shell becoming %s at the final identity check is handled without signaling its new owner', async state => {
  let rows = [self, { ...owned, pid: 40, ppid: 1, executable: 'cmd' }];
  const killProcess = vi.fn(async (pid: number, unchanged: () => Promise<boolean>) => {
    expect(pid).toBe(40);
    rows = state === 'gone' ? [self] : [self, { ...owned, pid: 40, ppid: 1, created: 'new owner',
      commandLine: state === 'reused-matching' ? folder : 'unrelated' }];
    expect(await unchanged()).toBe(false);
    return 'changed' as const;
  });
  expect(await endProcessesUnder(folder, { pid: 20, list: () => Promise.resolve(rows), killProcess }))
    .toEqual({ ended: [], survived: state === 'reused-matching' ? [40] : [], foreign: [] });
  expect(killProcess).toHaveBeenCalledOnce();
});

test('Unix executable identity uses the executable link, or the first argument rather than MainThread', () => {
  const text = '30 1 Mon Jan 2 03:04:05 2023 node /work/hang.js\n';
  expect(parsePsProcesses(text)[0]).toMatchObject({ executable: 'node', commandLine: 'node /work/hang.js' });
  expect(parsePsProcesses(text, '30 /opt/node24/bin/node')[0]).toMatchObject({ executable: '/opt/node24/bin/node' });
  expect(parsePsProcesses('30 1 Mon Jan 2 03:04:05 2023 "/opt/node 24/node" /work/hang.js')[0])
    .toMatchObject({ executable: '/opt/node 24/node' });
});

async function childReady(file: string): Promise<number> {
  const deadline = performance.now() + 5_000;
  for (;;) {
    try { return Number(await readFile(file, 'utf8')); }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT' || performance.now() >= deadline) throw error;
      await delay(10);
    }
  }
}

test('a real shell naming a disposable folder does not hide its Node child on this system', async () => {
  const root = await temporary();
  const target = join(root, 'work');
  await mkdir(target);
  const ready = join(target, 'pid');
  const script = join(target, 'hang.cjs');
  await writeFile(script, `require('node:fs').writeFileSync(${JSON.stringify(ready)},String(process.pid));setInterval(()=>{},1000)`);
  const windows = process.platform === 'win32';
  const command = findProgram(windows ? 'cmd' : 'sh', baseEnv(process.env));
  const args = windows ? ['/d', '/s', '/c', `""${process.execPath}" "${script}""`]
    : ['-c', '"$1" "$2" & wait', 'ripcord', process.execPath, script];
  const child = spawn(command, args, { env: baseEnv(process.env), shell: false, windowsVerbatimArguments: windows,
    detached: !windows, stdio: 'ignore' });
  const exited = new Promise<void>((resolveExit, reject) => { child.once('exit', () => { resolveExit(); }); child.once('error', reject); });
  try {
    const pid = await childReady(ready);
    const rows = await listProcesses({}, windows);
    const executable = rows.find(row => row.pid === pid)?.executable;
    expect(executable?.replaceAll('\\', '/').split('/').at(-1)?.replace(/\.exe$/u, '')).toBe('node');
    const result = await endProcessesUnder(target);
    expect(result.ended).toContain(pid);
    expect(result.survived).toEqual([]);
    expect(result.foreign).toEqual([]);
    await exited;
    expect(() => process.kill(pid, 0)).toThrow();
  } finally {
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) await terminateProcessTree(child.pid);
    await exited;
  }
});
