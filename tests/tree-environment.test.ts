import { spawn, ChildProcess } from 'node:child_process';
import { expect, test, vi } from 'vitest';
import { findProgram } from '../src/process/programs.js';
import { baseEnv } from '../src/process/run-process.js';
import { terminateOrphanTree, terminateProcessTree } from '../src/process/tree.js';

vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, spawn: vi.fn() };
});
vi.mock('../src/process/programs.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/process/programs.js')>();
  return { ...actual, findProgram: vi.fn(() => process.execPath) };
});

test('orphan termination reports changed without signaling a reused Windows pid', async () => {
  vi.mocked(spawn).mockClear();
  expect(await terminateOrphanTree(12345, 'win32', () => Promise.resolve(false))).toBe('changed');
  expect(spawn).not.toHaveBeenCalled();
});

test('individual Windows termination omits the tree flag and reports ended', async () => {
  vi.mocked(spawn).mockImplementation(() => {
    const child = new ChildProcess();
    queueMicrotask(() => { child.emit('close', 0); });
    return child;
  });
  expect(await terminateOrphanTree(12345, 'win32', () => Promise.resolve(true), false)).toBe('ended');
  expect(spawn).toHaveBeenLastCalledWith(process.execPath, ['/PID', '12345', '/F'], expect.any(Object));
});

test('taskkill is resolved and started with our environment, never the child PATH', async () => {
  vi.mocked(spawn).mockImplementation(() => {
    const child = new ChildProcess();
    queueMicrotask(() => { child.emit('close', 0); });
    return child;
  });
  await terminateProcessTree(12345, 'win32');
  expect(findProgram).toHaveBeenCalledWith('taskkill', baseEnv(process.env));
  expect(spawn).toHaveBeenCalledWith(process.execPath, ['/PID', '12345', '/T', '/F'],
    expect.objectContaining({ env: baseEnv(process.env), shell: false }));
});
