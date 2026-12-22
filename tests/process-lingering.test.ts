import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, expect, test, vi } from 'vitest';
import { baseEnv, rawOutput, runProcess, type RunProcessOptions } from '../src/process/run-process.js';
import { terminateProcessTree } from '../src/process/tree.js';

vi.mock('../src/process/tree.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/process/tree.js')>();
  return { ...actual, terminateProcessTree: vi.fn(actual.terminateProcessTree) };
});

const folders: string[] = [];
const processes = new Set<number>();

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false;
    throw error;
  }
}

async function kill(pid: number): Promise<void> {
  try { process.kill(pid, 'SIGKILL'); }
  catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
  }
  const deadline = performance.now() + 5_000;
  while (isAlive(pid) && performance.now() < deadline) await delay(20);
  if (isAlive(pid)) throw new Error('Process fixture did not exit after SIGKILL');
}

afterEach(async () => {
  await Promise.all([...processes].map(kill));
  processes.clear();
  vi.mocked(terminateProcessTree).mockRestore();
  for (const folder of folders.splice(0)) {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

interface Pids { parent: number; grandchild: number; exitingAt: number }

function parsePids(text: string): Pids {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || !('parent' in value) || !('grandchild' in value)
    || !('exitingAt' in value) || typeof value.parent !== 'number' || typeof value.grandchild !== 'number'
    || typeof value.exitingAt !== 'number') throw new Error('Missing process fixture PIDs');
  return { parent: value.parent, grandchild: value.grandchild, exitingAt: value.exitingAt };
}

async function waitForPids(file: string): Promise<Pids> {
  for (let attempt = 0; attempt < 250; attempt++) {
    try { return parsePids(await readFile(file, 'utf8')); }
    catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    await delay(20);
  }
  throw new Error('Process fixture did not start');
}

async function inheritedPipe(late: boolean, parentStays: boolean, extra: Partial<RunProcessOptions> = {}, detached = true) {
  const root = join(process.cwd(), '.ripcord', 'test-tmp');
  await mkdir(root, { recursive: true });
  const cwd = await mkdtemp(join(root, 'lingering-'));
  folders.push(cwd);
  const pidFile = join(cwd, `${randomUUID()}.json`);
  const grandchild = [
    "process.stdout.write('grandchild-start\\n');",
    late
      ? "setTimeout(()=>process.stdout.write('late-out\\n',()=>process.stderr.write('late-err\\n',()=>process.exit(0))),700);"
      : 'setInterval(()=>{},1000);',
  ].join('');
  const parent = [
    "const {spawn}=require('node:child_process');const fs=require('node:fs');",
    `const child=spawn(process.execPath,['-e',${JSON.stringify(grandchild)}],`,
    `{env:process.env,shell:false,detached:${String(detached)},stdio:['ignore',process.stdout,process.stderr]});`,
    "child.once('spawn',()=>{child.unref();",
    `fs.writeFileSync(${JSON.stringify(pidFile + '.tmp')},JSON.stringify({parent:process.pid,grandchild:child.pid,exitingAt:Date.now()}));`,
    `fs.renameSync(${JSON.stringify(pidFile + '.tmp')},${JSON.stringify(pidFile)});`,
    "process.stdout.write('parent-out\\n',()=>{",
    parentStays ? 'setInterval(()=>{},1000);' : 'process.exit(0);',
    '});});',
  ].join('');
  const result = runProcess({ command: process.execPath, args: ['-e', parent], cwd,
    env: baseEnv(process.env), timeoutMs: 3_000, redact: rawOutput, ...extra });
  const pids = await waitForPids(pidFile);
  processes.add(pids.grandchild);
  if (parentStays) processes.add(pids.parent);
  return { result, pids };
}

test('returns two seconds after direct exit when a detached grandchild holds stdout open', async () => {
  const { result, pids } = await inheritedPipe(false, false);
  const output = await result;
  expect(Date.now() - pids.exitingAt).toBeLessThan(3_000);
  expect(output).toMatchObject({ exitCode: 0, lingering: true, timedOut: false, aborted: false });
  expect(output.stdout).toContain('parent-out\n');
  expect(output.stdout).toContain('grandchild-start\n');
  expect(output.spawnError).toBeUndefined();
});

test('keeps late stdout and stderr until both inherited streams close normally', async () => {
  const { result } = await inheritedPipe(true, false);
  const output = await result;
  expect(output).toMatchObject({ exitCode: 0, lingering: false, timedOut: false, aborted: false });
  expect(output.stdout).toContain('parent-out\n');
  expect(output.stdout).toContain('grandchild-start\nlate-out\n');
  expect(output.stderr).toBe('late-err\n');
  expect(output.spawnError).toBeUndefined();
});

test.runIf(process.platform !== 'win32')('an abort after direct exit still ends the inherited process group', async () => {
  const controller = new AbortController();
  const { result, pids } = await inheritedPipe(false, false, { signal: controller.signal }, false);
  const deadline = performance.now() + 1_000;
  while (isAlive(pids.parent) && performance.now() < deadline) await delay(10);
  expect(isAlive(pids.parent)).toBe(false);
  controller.abort();
  const output = await result;
  expect(output.aborted).toBe(true);
  expect(terminateProcessTree).toHaveBeenCalledWith(pids.parent, expect.any(Object));
  expect(isAlive(pids.grandchild)).toBe(false);
});

test.each(['timeout', 'abort'] as const)('settles within ten seconds of %s even if tree termination never finishes', async mode => {
  let completeTermination: (() => void) | undefined;
  const pending = new Promise<void>(resolve => { completeTermination = resolve; });
  vi.mocked(terminateProcessTree).mockReturnValueOnce(pending);
  const controller = new AbortController();
  const timeoutMs = mode === 'timeout' ? 1_500 : 15_000;
  const started = performance.now();
  try {
    const { result } = await inheritedPipe(false, true, { timeoutMs, signal: controller.signal });
    const stopStarted = mode === 'timeout' ? started + timeoutMs : performance.now();
    if (mode === 'abort') controller.abort();
    const output = await result;
    expect(performance.now() - stopStarted).toBeLessThan(10_000);
    expect(terminateProcessTree).toHaveBeenCalledOnce();
    expect(output).toMatchObject({ timedOut: mode === 'timeout', aborted: mode === 'abort', lingering: true });
    expect(output.stdout).toContain('parent-out\n');
  } finally {
    completeTermination?.();
  }
});
