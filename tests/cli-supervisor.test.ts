import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { baseEnv } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { withDirectory } from './fixtures/repo.js';

interface Started { pid: number; shift: string | null; args: string[] }
function start(root: string, mode: string) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', new URL('./fixtures/durable-loader.ts', import.meta.url).href,
    fileURLToPath(new URL('./fixtures/supervisor-parent.ts', import.meta.url)), root], {
    shell: false, env: { ...baseEnv(process.env), RIPCORD_FIXTURE_MODE: mode }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const redact = createRedactor([]);
  let output = '';
  child.stdout?.on('data', (chunk: Buffer) => { output += redact(chunk.toString()); });
  child.stderr?.on('data', (chunk: Buffer) => { output += redact(chunk.toString()); });
  const guard = setTimeout(() => { child.kill('SIGKILL'); }, 80_000);
  const ended = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => { clearTimeout(guard); resolve(code); });
  });
  return { child, ended, output: () => output };
}
async function current(root: string): Promise<{ pid: number; count: number; shift: string }> {
  const deadline = Date.now() + 70_000;
  while (Date.now() < deadline) {
    try { return JSON.parse(await readFile(join(root, 'current.json'), 'utf8')) as { pid: number; count: number; shift: string }; }
    catch (error) {
      if (!(error instanceof SyntaxError || error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    await delay(25);
  }
  throw new Error('The real crew child did not report its shift');
}
async function starts(root: string): Promise<Started[]> {
  return (await readFile(join(root, 'starts.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line) as Started);
}
function kill(pid: number): void {
  try { process.kill(pid, 'SIGKILL'); }
  catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error; }
}
it('stops through IPC, releases the lock and leaves the shift open without restarting', async () => {
  await withDirectory(async root => {
    const parent = start(root, 'wait');
    const worker = await current(root);
    try {
      parent.child.send({ type: 'stop' });
      if (process.platform !== 'win32') {
        const pid = parent.child.pid;
        if (pid === undefined) throw new Error('The supervisor has no process id');
        process.kill(pid, 'SIGINT'); process.kill(worker.pid, 'SIGINT');
      }
      expect(await parent.ended, parent.output()).toBe(130);
      expect(parent.output()).toContain('Stopped. The same command goes on with this shift.');
      expect(await starts(root)).toHaveLength(1);
      expect(await readFile(join(root, 'report.md'), 'utf8')).toContain('stopped: true');
      const resumed = start(root, 'finish');
      expect(await resumed.ended, resumed.output()).toBe(0);
      expect((await starts(root))[1]?.shift).toBe(worker.shift);
      expect(resumed.output()).toContain('its stored end');
    } finally { parent.child.kill('SIGKILL'); kill(worker.pid); }
  });
}, 90_000);
it('restarts a killed child with the same pinned shift and logs exactly one restart', async () => {
  await withDirectory(async root => {
    const parent = start(root, 'crash-once');
    expect(await parent.ended, parent.output()).toBe(0);
    const children = await starts(root);
    expect(children).toHaveLength(2);
    expect(children[0]?.args).toContain('--hours');
    expect(children[1]?.shift).toBe('fixture-night');
    expect(children[1]?.args).not.toContain('--hours');
    expect(await readFile(join(root, 'runs', 'night-shift.log'), 'utf8')).toContain('Starting it again (1 of 5).');
  });
}, 90_000);
it('resumes the stored shift after both real processes are killed', async () => {
  await withDirectory(async root => {
    const parent = start(root, 'wait');
    const worker = await current(root);
    try { parent.child.kill('SIGKILL'); kill(worker.pid); await parent.ended; }
    finally { parent.child.kill('SIGKILL'); kill(worker.pid); }
    const resumed = start(root, 'finish');
    expect(await resumed.ended, resumed.output()).toBe(0);
    expect((await starts(root))[1]?.shift).toBe(worker.shift);
    expect(await readFile(join(root, 'report.md'), 'utf8')).toContain(worker.shift);
  });
}, 90_000);
it('allows exactly five restarts for six immediate crashes, regardless of nonzero exit', async () => {
  await withDirectory(async root => {
    const parent = start(root, 'crash-six');
    expect(await parent.ended, parent.output()).toBe(1);
    expect(await starts(root)).toHaveLength(6);
    expect((await readFile(join(root, 'runs', 'night-shift.log'), 'utf8')).match(/Starting it again/gu)).toHaveLength(5);
    expect(parent.output()).toContain('ended too often');
  });
}, 90_000);
it('restarts only to report a closed pinned shift and never creates a second night', async () => {
  await withDirectory(async root => {
    const parent = start(root, 'closed-crash');
    expect(await parent.ended, parent.output()).toBe(0);
    const children = await starts(root);
    expect(children).toHaveLength(2);
    expect(children[1]?.shift).toBe('fixture-night');
    expect(await readFile(join(root, 'report.md'), 'utf8')).toContain('fixture-night');
  });
}, 90_000);
