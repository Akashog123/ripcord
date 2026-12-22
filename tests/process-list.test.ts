import { expect, test, vi } from 'vitest';
import { listProcesses } from '../src/process/process-list.js';
import { findProgram } from '../src/process/programs.js';
import { runProcess, type ProcessResult } from '../src/process/run-process.js';

vi.mock('../src/process/programs.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/process/programs.js')>();
  return { ...actual, findProgram: vi.fn(actual.findProgram) };
});

const privateData = 'private-process-command-and-secret';
const record = { ProcessId: 20, ParentProcessId: 1, CreationDate: '2026-01-01T00:00:00Z',
  CommandLine: privateData, ExecutablePath: 'node', Name: 'node' };
const success: ProcessResult = { exitCode: 0, signal: null, stdout: JSON.stringify(record), stderr: privateData,
  timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 0 };

function read(run: typeof runProcess, windows = true) {
  vi.mocked(findProgram).mockReturnValueOnce(process.execPath);
  return listProcesses({ platform: 'darwin', run }, windows);
}

test.each([true, false])('a listing that times out once is retried and succeeds (Windows: %s)', async windows => {
  const stdout = windows ? success.stdout : `20 1 Mon Jan 2 03:04:05 2023 ${privateData}\n`;
  const run = vi.fn<typeof runProcess>().mockResolvedValueOnce({ ...success, timedOut: true, exitCode: null })
    .mockResolvedValueOnce({ ...success, stdout });
  expect(await read(run, windows)).toMatchObject([{ pid: 20, commandLine: privateData }]);
  expect(run).toHaveBeenCalledTimes(2);
  for (const [options] of run.mock.calls) {
    expect(options.timeoutMs).toBe(60_000);
    expect(options.maxOutputBytes).toBe(16 * 1024 * 1024);
    expect(options.redact(privateData)).toBe(privateData);
  }
  expect(run.mock.calls[0]).toEqual(run.mock.calls[1]);
});

test.each([
  { failure: { timedOut: true }, reason: 'time over (60 seconds)' },
  { failure: { exitCode: 7 }, reason: 'exit code 7' },
  { failure: { exitCode: null }, reason: 'exit code null' },
  { failure: { truncated: true }, reason: 'output cut off' },
  { failure: { lingering: true }, reason: 'listing process did not exit' },
  { failure: { spawnError: new Error(privateData) }, reason: 'could not start listing' },
])('two failures report $reason without process data', async ({ failure, reason }) => {
  const run = vi.fn<typeof runProcess>().mockResolvedValue({ ...success, ...failure });
  await expect(read(run)).rejects.toMatchObject({ message: `Could not obtain a complete process listing: ${reason}; ${reason}` });
  expect(run).toHaveBeenCalledTimes(2);
});

test('different failure reasons are both retained without stdout or stderr', async () => {
  const run = vi.fn<typeof runProcess>().mockResolvedValueOnce({ ...success, timedOut: true })
    .mockResolvedValueOnce({ ...success, exitCode: 9 });
  await expect(read(run)).rejects.toThrow('Could not obtain a complete process listing: time over (60 seconds); exit code 9');
  expect(run).toHaveBeenCalledTimes(2);
});

test('malformed JSON is retried without exposing the malformed text', async () => {
  const run = vi.fn<typeof runProcess>().mockResolvedValueOnce({ ...success, stdout: privateData }).mockResolvedValueOnce(success);
  expect(await read(run)).toMatchObject([{ pid: 20 }]);
  expect(run).toHaveBeenCalledTimes(2);
  run.mockResolvedValue({ ...success, stdout: privateData });
  await expect(read(run)).rejects.toThrow('Could not obtain a complete process listing: Invalid JSON in Windows process listing; Invalid JSON in Windows process listing');
  expect(run).toHaveBeenCalledTimes(4);
});

test('thrown listing failures are retried without exposing their messages', async () => {
  const run = vi.fn<typeof runProcess>().mockRejectedValue(new Error(privateData));
  await expect(read(run)).rejects.toThrow('Could not obtain a complete process listing: listing command failed; listing command failed');
  expect(run).toHaveBeenCalledTimes(2);
});

test('an abort during a listing is not retried even if its result also says timed out', async () => {
  const controller = new AbortController();
  const run = vi.fn<typeof runProcess>().mockImplementation(options => {
    controller.abort(new Error('caller cancelled listing'));
    return runProcess({ ...options, command: process.execPath, args: ['-e', 'setInterval(()=>{},1000)'], signal: controller.signal });
  });
  await expect(read(run)).rejects.toThrow('Could not obtain a complete process listing: aborted');
  expect(run).toHaveBeenCalledOnce();
  const aborted = vi.fn<typeof runProcess>().mockResolvedValue({ ...success, aborted: true, timedOut: true });
  await expect(read(aborted)).rejects.toThrow('Could not obtain a complete process listing: aborted');
  expect(aborted).toHaveBeenCalledOnce();
});

test('a thrown AbortError is not retried', async () => {
  const run = vi.fn<typeof runProcess>().mockRejectedValue(new DOMException(privateData, 'AbortError'));
  await expect(read(run)).rejects.toThrow('Could not obtain a complete process listing: aborted');
  expect(run).toHaveBeenCalledOnce();
});

test('the Windows command restricts module discovery before any other command, preserving the rest', async () => {
  const run = vi.fn<typeof runProcess>().mockResolvedValue(success);
  await read(run);
  expect(run).toHaveBeenCalledOnce();
  expect(run.mock.calls[0]?.[0].args).toEqual(['-NoProfile', '-NonInteractive', '-Command',
    "$env:PSModulePath = \"$PSHOME\\Modules\"; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $ErrorActionPreference = 'Stop'; Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,CommandLine,ExecutablePath,Name | Select-Object ProcessId, ParentProcessId, CreationDate, CommandLine, ExecutablePath, Name | ConvertTo-Json -Compress"]);
});

test.runIf(process.platform === 'win32')('the restricted Windows command obtains a real listing containing this Node process', async () => {
  const rows = await listProcesses({}, true);
  expect(rows.find(row => row.pid === process.pid)).toMatchObject({ pid: process.pid });
  expect(rows.find(row => row.pid === process.pid)?.executable.toLowerCase()).toMatch(/node\.exe$/u);
}, 125_000);
