import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createRedactor } from '../../src/redact.js';

export interface WorkerResult { code: number | null; signal: NodeJS.Signals | null; output: string; checkpoint: boolean }
const redact = createRedactor([]);
const loader = new URL('./durable-loader.ts', import.meta.url).href;
const worker = fileURLToPath(new URL('./durable-worker.ts', import.meta.url));

export function startWorker(directory: string, point = 'baseline') {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', loader, worker, directory, point], {
    shell: false, env: { SystemRoot: process.env.SystemRoot ?? '', TEMP: tmpdir(), TMP: tmpdir() },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  let checkpoint = false;
  let locked: () => void = () => undefined;
  const ready = new Promise<void>(resolve => { locked = resolve; });
  const timer = setTimeout(() => { child.kill('SIGKILL'); }, 30_000);
  child.stdout?.on('data', (data: Buffer) => { output += redact(data.toString()); });
  child.stderr?.on('data', (data: Buffer) => { output += redact(data.toString()); });
  child.on('message', (message: unknown) => {
    if (typeof message !== 'object' || message === null || !('kind' in message)) return;
    if (message.kind === 'locked') locked();
    if (message.kind === 'checkpoint') {
      checkpoint = true;
      child.kill('SIGKILL');
    }
  });
  const result = new Promise<WorkerResult>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, output, checkpoint });
    });
  });
  return { child, ready, result };
}

export const killPoints = [1, 2, 3].flatMap(attempt => [
  { epoch: `write-${String(attempt)}`, steps: ['plan', 'rewrite', 'tests'] },
  { epoch: `prove-${String(attempt)}`, steps: ['trace', 'inspect'] },
].flatMap(({ epoch, steps }) => steps.flatMap(step => ['before', 'inside', 'effect', 'returned']
  .map(point => `${epoch}/${step}/${point}`))));
