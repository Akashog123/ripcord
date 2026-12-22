import { copyFile, chmod, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { endProcessesUnder, folderMatches, parseWindowsProcesses, parsePsProcesses, type ProcessInfo } from '../src/process/leftovers.js';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { temporary } from './helpers.js';

const folder = resolve('.ripcord/test-tmp/ownership');
const self: ProcessInfo = { pid: 20, ppid: 1, created: 'self', commandLine: 'self', executable: 'node' };
const target: ProcessInfo = { pid: 30, ppid: 1, created: 'target', commandLine: `node "${folder}/reply.js"`, executable: 'node' };

test('folder paths start at an argument boundary, not in a longer path', () => {
  for (const prefix of ['', 'node ', '"', "'", '--folder=', 'prefix:', 'prefix,']) expect(folderMatches(prefix + folder + '/x', folder, false)).toBe(true);
  expect(folderMatches('/backup/home/alice/work/x', '/home/alice/work', false)).toBe(false);
  expect(folderMatches('node /backup' + folder + '/x', folder, false)).toBe(false);
  expect(folderMatches('node "C:\\backup\\home\\alice\\work\\x"', 'C:\\home\\alice\\work', true)).toBe(false);
});

test('an identity read failure survives without preventing another target from ending', async () => {
  let reads = 0;
  let rows = [self, target, { ...target, pid: 31 }];
  const list = (): Promise<ProcessInfo[]> => {
    if ([2, 5, 7].includes(++reads)) return Promise.reject(new Error('identity inspection failed'));
    return Promise.resolve(rows);
  };
  const killTree = vi.fn((pid: number) => { rows = rows.filter(row => row.pid !== pid); return Promise.resolve(); });
  expect(await endProcessesUnder(folder, { pid: self.pid, list, killTree })).toEqual({ ended: [31], survived: [30], foreign: [] });
  expect(killTree.mock.calls).toEqual([[31, expect.any(Function)]]);
});

test('program ownership uses executable names, not text in the command line, with Windows name fallback', async () => {
  const records = [
    { ProcessId: 20, ParentProcessId: 1, CreationDate: 'self', Name: 'node.exe', CommandLine: 'self' },
    { ProcessId: 30, ParentProcessId: 1, CreationDate: 'target', ExecutablePath: 'C:\\Tools\\NoDe.EXE', CommandLine: `node "${folder}/reply.js"` },
    { ProcessId: 31, ParentProcessId: 1, CreationDate: 'foreign', Name: 'editor.exe', CommandLine: `node "${folder}/reply.js"` },
  ];
  let rows = parseWindowsProcesses(JSON.stringify(records));
  const killTree = vi.fn((pid: number) => { rows = rows.filter(row => row.pid !== pid); return Promise.resolve(); });
  expect(await endProcessesUnder([folder], { platform: 'win32', pid: 20, list: () => Promise.resolve(rows), killTree }))
    .toEqual({ ended: [30], survived: [], foreign: [{ pid: 31, name: 'editor' }] });
  expect(killTree.mock.calls).toEqual([[30, expect.any(Function)]]);
  expect(parsePsProcesses('30 1 Mon Jan 2 03:04:05 2023 node argument', '30 /tools/an editor'))
    .toEqual([{ ...target, commandLine: 'node argument', created: 'Mon Jan 2 03:04:05 2023', executable: '/tools/an editor' }]);
});

function launch(command: string, args: string[], cwd: string) {
  const controller = new AbortController();
  let ready: ((value: number[]) => void) | undefined;
  const started = new Promise<number[]>(resolveReady => { ready = resolveReady; });
  const execution = runProcess({ command, args, cwd, env: baseEnv(process.env), timeoutMs: 30_000,
    signal: controller.signal, redact: rawOutput, onLine: line => { ready?.(JSON.parse(line) as number[]); } });
  return { controller, execution, started: Promise.race([started, execution.then((): never => { throw new Error('Fixture exited before readiness'); })]) };
}

test('a copied foreign program and its Node child survive while an owned Node process is ended', async () => {
  const path = await temporary();
  const targetFolder = join(path, 'work');
  await mkdir(targetFolder);
  const editor = join(path, process.platform === 'win32' ? 'foreign-editor.exe' : 'foreign-editor');
  await copyFile(process.execPath, editor);
  await chmod(editor, 0o755);
  const foreignCode = "const {spawn}=require('node:child_process');const child=spawn(process.argv[1],['-e','setInterval(()=>{},1000)',process.argv[2]],{stdio:'ignore',shell:false});child.once('spawn',()=>console.log(JSON.stringify([process.pid,child.pid])));setInterval(()=>{},1000)";
  const foreign = launch(editor, ['-e', foreignCode, process.execPath, targetFolder], path);
  const owned = launch(process.execPath, ['-e', 'console.log(JSON.stringify([process.pid]));setInterval(()=>{},1000)', targetFolder], path);
  try {
    const foreignPids = await foreign.started;
    const ownedPids = await owned.started;
    const result = await endProcessesUnder([targetFolder], { programs: ['node'] });
    expect(result).toEqual({ ended: ownedPids, survived: [], foreign: foreignPids.map((pid, index) => ({ pid, name: index === 0 ? 'foreign-editor' : 'node' })) });
    for (const pid of foreignPids) expect(() => process.kill(pid, 0)).not.toThrow();
    expect((await owned.execution).timedOut).toBe(false);
  } finally {
    foreign.controller.abort(); owned.controller.abort();
    await Promise.all([foreign.execution, owned.execution]);
  }
});
