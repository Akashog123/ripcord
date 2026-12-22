import { spawn } from 'node:child_process';
import { findProgram } from './programs.js';
import { baseEnv } from './run-process.js';
import { setTimeout as delay } from 'node:timers/promises';

function isGone(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ESRCH';
}

function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    if (isGone(error)) return false;
    throw error;
  }
}

async function terminatePosix(pid: number): Promise<void> {
  if (!signalGroup(pid, 'SIGTERM')) return;
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    if (!signalGroup(pid, 0)) return;
    await delay(50);
  }
  signalGroup(pid, 'SIGKILL');
}

function terminateWindows(pid: number, tree = true): Promise<void> {
  const env = baseEnv(process.env);
  const command = findProgram('taskkill', env);
  return new Promise((resolve, reject) => {
    const killer = spawn(command, ['/PID', String(pid), ...(tree ? ['/T'] : []), '/F'], {
      env,
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
    const timer = setTimeout(() => {
      try { killer.kill(); reject(new Error('Timed out ending a process tree')); }
      catch (error) { reject(error instanceof Error ? error : new Error('Could not stop taskkill')); }
    }, 7_000);
    killer.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    killer.once('close', (code) => {
      clearTimeout(timer);
      try {
        if (code === 0 || !processExists(pid)) resolve();
        else reject(new Error('Could not end a process tree'));
      } catch (error) { reject(error instanceof Error ? error : new Error('Could not inspect the process')); }
    });
  });
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isGone(error)) return false;
    throw error;
  }
}

export async function terminateProcessTree(
  pid: number,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  if (platform === 'win32') await terminateWindows(pid);
  else await terminatePosix(pid);
}

export type Termination = 'ended' | 'changed';

export async function terminateOrphanTree(
  pid: number,
  platform: NodeJS.Platform = process.platform,
  unchanged: () => Promise<boolean> = () => Promise.resolve(true),
  tree = true,
): Promise<Termination> {
  if (!await unchanged()) return 'changed';
  if (platform === 'win32') {
    await terminateWindows(pid, tree);
    return 'ended';
  }
  // An orphan may not lead a process group. Enumerate descendants before calling this helper.
  try {
    process.kill(pid, 'SIGTERM');
  } catch (error) {
    if (isGone(error)) return 'ended';
    throw error;
  }
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    if (!processExists(pid)) return 'ended';
    await delay(50);
  }
  if (!await unchanged()) return 'changed';
  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    if (!isGone(error)) throw error;
  }
  return 'ended';
}
