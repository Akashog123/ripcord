import { mkdir } from 'node:fs/promises';
import { join, parse, resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { endProcessesUnder, folderMatches, parsePsProcesses, parseWindowsProcesses, type ProcessInfo } from '../src/process/leftovers.js';
import { baseEnv, rawOutput, runProcess } from '../src/process/run-process.js';
import { temporary } from './helpers.js';

const folder = resolve('.ripcord/test-tmp/leftover-fixture');
const self: ProcessInfo = { pid: 20, ppid: 10, created: 'self', commandLine: 'self', executable: 'node' };
const parent: ProcessInfo = { pid: 10, ppid: 1, created: 'parent', commandLine: folder, executable: 'node' };
const target: ProcessInfo = { pid: 30, ppid: 1, created: 'original', commandLine: `node "${folder}/worker"`, executable: 'node' };

test('parses full ps creation times while preserving spaces in command lines', () => {
  expect(parsePsProcesses('  12 1 Mon Jan  2 03:04:05 2023 node "a  b"\n34 12 Mon Jan 2 03:04:06 2023\n')).toEqual([
    { pid: 12, ppid: 1, created: 'Mon Jan 2 03:04:05 2023', commandLine: 'node "a  b"', executable: 'node' },
    { pid: 34, ppid: 12, created: 'Mon Jan 2 03:04:06 2023', commandLine: '', executable: '' },
  ]);
  expect(parsePsProcesses('PID PPID STARTED COMMAND\n0 1 Mon Jan 2 03:04:05 2023 no\n9999999999999999999 1 invalid\n')).toEqual([]);
});

test('parses Windows arrays, singleton, BOM, null and invalid records without echoing malformed input', () => {
  const record = { ProcessId: 12, ParentProcessId: 1, CreationDate: '2026-01-01T12:00:00Z', CommandLine: 'node "a  b"' };
  const expected = [{ pid: 12, ppid: 1, created: record.CreationDate, commandLine: record.CommandLine, executable: '' }];
  expect(parseWindowsProcesses(JSON.stringify([record]))).toEqual(expected);
  expect(parseWindowsProcesses('\uFEFF' + JSON.stringify(record))).toEqual(expected);
  expect(parseWindowsProcesses(JSON.stringify({ ...record, CommandLine: null }))).toEqual([{ ...expected[0], commandLine: '' }]);
  for (const text of ['', 'null', '[null,{},3,{"ProcessId":-2,"ParentProcessId":0}]']) expect(parseWindowsProcesses(text)).toEqual([]);
  expect(() => parseWindowsProcesses('private invalid data')).toThrow('Invalid JSON in Windows process listing');
});

test('matches boundaries, slash styles and case without treating a sibling prefix as a match', () => {
  expect(folderMatches(`${folder}-sibling`, folder, false)).toBe(false);
  for (const suffix of ['', '/', '\\', '"', "'", ' ']) expect(folderMatches(`node "${folder}${suffix}`, folder, false)).toBe(true);
  expect(folderMatches('node C:/ROOT/Folder/file', 'c:\\root\\folder', true)).toBe(true);
  expect(folderMatches('node C:/ROOT/Folder-other', 'c:\\root\\folder', true)).toBe(false);
});

test('protects itself and all ancestors and continues after a kill fails', async () => {
  let rows: ProcessInfo[] = [{ pid: 1, ppid: 0, created: 'init', commandLine: folder, executable: 'init' }, parent, { ...self, commandLine: folder }, target,
    { ...target, pid: 31 }, { ...target, pid: 40, commandLine: `${folder}-sibling` }];
  const killTree = vi.fn(async (pid: number, unchanged: () => Promise<boolean>) => {
    expect(await unchanged()).toBe(true);
    if (pid === 30) throw new Error('access denied');
    rows = rows.filter(row => row.pid !== pid);
  });
  expect(await endProcessesUnder(folder, { pid: self.pid, list: () => Promise.resolve(rows), killTree })).toEqual({ ended: [31], survived: [30], foreign: [] });
  expect(killTree.mock.calls.map(call => call[0])).toEqual([30, 31, 30, 30]);
});

test('does not signal a reused pid, even on a later pass', async () => {
  let reads = 0;
  const killTree = vi.fn(() => Promise.resolve());
  const list = (): Promise<ProcessInfo[]> => Promise.resolve([self, parent, { ...target, created: reads++ === 0 ? 'original' : 'new-owner' }]);
  expect(await endProcessesUnder(folder, { pid: self.pid, list, killTree })).toEqual({ ended: [], survived: [30], foreign: [] });
  expect(killTree).not.toHaveBeenCalled();
});

test('rejects an empty or incomplete list and unsafe roots', async () => {
  const list = vi.fn((): Promise<ProcessInfo[]> => Promise.resolve([]));
  await expect(endProcessesUnder(folder, { list, pid: self.pid })).rejects.toThrow('own process');
  for (const path of ['relative/path', parse(folder).root, join(parse(folder).root, 'one', 'two')]) {
    await expect(endProcessesUnder(path, { list })).rejects.toThrow('three levels');
  }
  expect(list).toHaveBeenCalledOnce();
});

test('allows sixty seconds for a complete process listing and uses system modules and UTF-8 on Windows', async () => {
  const run: typeof runProcess = options => {
    expect(options.timeoutMs).toBe(60_000);
    if (process.platform === 'win32') expect(options.args.at(-1)?.startsWith('$env:PSModulePath = "$PSHOME\\Modules"; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false);')).toBe(true);
    return Promise.resolve({ exitCode: 0, signal: null, stdout: process.platform === 'win32'
      ? JSON.stringify({ ProcessId: self.pid, ParentProcessId: 0, CreationDate: 'self', CommandLine: 'self' })
      : `${String(self.pid)} 0 Mon Jan 2 03:04:05 2023 self\n`, stderr: '',
    timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 0 });
  };
  expect(await endProcessesUnder(folder, { pid: self.pid, run })).toEqual({ ended: [], survived: [], foreign: [] });
});

test.each(['plain', '“quoted” → λ'])('ends a real process with %s arguments naming only its disposable folder', async argument => {
  const cwd = join(await temporary(), argument);
  await mkdir(cwd);
  const controller = new AbortController();
  let ready: (() => void) | undefined;
  const started = new Promise<void>(resolveReady => { ready = resolveReady; });
  const execution = runProcess({ command: process.execPath, args: ['-e', "process.stdout.write('ready\\n');setInterval(()=>{},1000)", cwd, argument],
    cwd, env: baseEnv(process.env), timeoutMs: 12_000, signal: controller.signal, redact: rawOutput, onLine: () => { ready?.(); } });
  try {
    await Promise.race([started, execution.then(() => { throw new Error('Fixture exited before ready'); })]);
    const result = await endProcessesUnder(cwd);
    expect(result.ended).toHaveLength(1);
    expect(result.survived).toEqual([]);
    expect(result.foreign).toEqual([]);
    const output = await execution;
    expect(output.timedOut).toBe(false);
    expect(output.exitCode === 0 && output.signal === null).toBe(false);
  } finally { controller.abort(); await execution; }
});
