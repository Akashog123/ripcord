import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { endProcessesUnder } from '../src/process/leftovers.js';
import { listProcesses } from '../src/process/process-list.js';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { temporary } from './helpers.js';

function launch(code: string, args: string[], cwd: string) {
  const controller = new AbortController();
  let announce: ((pids: number[]) => void) | undefined;
  const ready = new Promise<number[]>(resolve => { announce = resolve; });
  const execution = runProcess({ command: process.execPath, args: ['-e', code, ...args], cwd,
    env: baseEnv(process.env), redact: rawOutput, timeoutMs: 15_000, signal: controller.signal,
    onLine: line => { announce?.(JSON.parse(line) as number[]); } });
  return { controller, execution, ready: Promise.race([ready, execution.then((): never => { throw new Error('Fixture exited before readiness'); })]) };
}

test('a real Node parent and Node child both naming the folder leave no survivors', async () => {
  const folder = join(await temporary(), 'work');
  await mkdir(folder);
  const code = "const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)',process.argv[1]],{stdio:'ignore',shell:false});child.once('spawn',()=>console.log(JSON.stringify([process.pid,child.pid])));setInterval(()=>{},1000)";
  const child = launch(code, [folder], folder);
  try {
    const pids = await child.ready;
    const result = await endProcessesUnder(folder);
    expect(result.survived).toEqual([]);
    expect(result.foreign).toEqual([]);
    expect(result.ended).toContain(pids[0]);
    expect((await child.execution).timedOut).toBe(false);
  } finally { child.controller.abort(); await child.execution; }
});

test('a real process that exits by itself between listing and identity check is not a survivor', async () => {
  const folder = join(await temporary(), 'work');
  await mkdir(folder);
  const exit = join(folder, 'exit');
  const child = launch("const fs=require('node:fs');console.log(JSON.stringify([process.pid]));setInterval(()=>{if(fs.existsSync(process.argv[1]))process.exit(0)},1)", [exit], folder);
  try {
    const [pid] = await child.ready;
    let released = false;
    const result = await endProcessesUnder(folder, { list: async () => {
      const rows = await listProcesses({}, process.platform === 'win32');
      if (!released && rows.some(row => row.pid === pid)) {
        released = true;
        await writeFile(exit, 'exit');
        expect((await child.execution).exitCode).toBe(0);
      }
      return rows;
    } });
    expect(released).toBe(true);
    expect(result).toEqual({ ended: [], survived: [], foreign: [] });
  } finally { child.controller.abort(); await child.execution; }
});
