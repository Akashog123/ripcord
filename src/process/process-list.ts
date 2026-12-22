import { readlink } from 'node:fs/promises';
import { baseEnv, rawOutput, runProcess, type ProcessResult } from './run-process.js';
import { findProgram } from './programs.js';

export interface ProcessInfo {
  readonly pid: number;
  readonly ppid: number;
  readonly created: string;
  readonly commandLine: string;
  readonly executable: string;
}
export interface LeftoverDependencies {
  readonly platform?: NodeJS.Platform;
  readonly pid?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly programs?: readonly string[];
  readonly run?: typeof runProcess;
  readonly list?: () => Promise<ProcessInfo[]>;
  readonly killTree?: (pid: number, unchanged: () => Promise<boolean>) => Promise<void> | Promise<import('./tree.js').Termination>;
  readonly killProcess?: (pid: number, unchanged: () => Promise<boolean>) => Promise<import('./tree.js').Termination>;
}

class ListingError extends Error {
  readonly aborted: boolean;

  constructor(reason: string, aborted = false) {
    super(reason);
    this.aborted = aborted;
  }
}

function validPid(value: unknown, zero = false): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= (zero ? 0 : 1);
}

function windowsProcess(value: unknown): ProcessInfo[] {
  if (typeof value !== 'object' || value === null) return [];
  const record = value as Record<string, unknown>;
  if (!validPid(record.ProcessId) || !validPid(record.ParentProcessId, true) || typeof record.CreationDate !== 'string') return [];
  const name = typeof record.Name === 'string' ? record.Name : '';
  return [{ pid: record.ProcessId, ppid: record.ParentProcessId, created: record.CreationDate,
    commandLine: typeof record.CommandLine === 'string' ? record.CommandLine : '',
    executable: typeof record.ExecutablePath === 'string' && record.ExecutablePath ? record.ExecutablePath
      : name }];
}

export function parseWindowsProcesses(text: string): ProcessInfo[] {
  if (!text.trim()) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(text.replace(/^\uFEFF/u, '')); }
  catch { throw new ListingError('Invalid JSON in Windows process listing'); }
  const records: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  return records.flatMap(windowsProcess);
}

export function parsePsProcesses(text: string, commands = ''): ProcessInfo[] {
  const executables = new Map(commands.split('\n').map(line => {
    const text = line.trimStart();
    const space = text.indexOf(' ');
    return [Number(text.slice(0, space)), space < 0 ? '' : text.slice(space + 1)] as const;
  }));
  const rows: ProcessInfo[] = [];
  for (const line of text.split(/\r?\n/u)) {
    const fields = [...line.matchAll(/\S+/gu)].slice(0, 7);
    const last = fields[6];
    if (!last || !/^\d{4}$/u.test(last[0])) continue;
    const pid = Number(fields[0]?.[0]);
    const ppid = Number(fields[1]?.[0]);
    const commandLine = line.slice(last.index + last[0].length).trimStart();
    const first = /^(?:"([^"]+)"|'([^']+)'|(\S+))/u.exec(commandLine);
    if (validPid(pid) && validPid(ppid, true)) rows.push({ pid, ppid,
      created: fields.slice(2).map(field => field[0]).join(' '), executable: executables.get(pid) ?? first?.slice(1).find(Boolean) ?? '',
      commandLine });
  }
  return rows;
}

export async function listProcesses(deps: LeftoverDependencies, windows: boolean): Promise<ProcessInfo[]> {
  if (deps.list) return deps.list();
  const env = baseEnv(deps.env ?? process.env);
  const command = findProgram(windows ? 'powershell' : 'ps', env);
  const failures: string[] = [];
  for (;;) {
    try { return await readListing(deps, windows, command, env); }
    catch (error) {
      const aborted = (error instanceof ListingError && error.aborted) || (error instanceof Error && error.name === 'AbortError');
      let reason = 'listing command failed';
      if (error instanceof ListingError) reason = error.message;
      else if (aborted) reason = 'aborted';
      failures.push(reason);
      if (aborted || failures.length === 2) throw new Error(`Could not obtain a complete process listing: ${failures.join('; ')}`);
    }
  }
}

function listingFailure(result: ProcessResult): string | null {
  if (result.timedOut) return 'time over (60 seconds)';
  if (result.spawnError) return 'could not start listing';
  if (result.truncated) return 'output cut off';
  if (result.lingering) return 'listing process did not exit';
  return result.exitCode === 0 ? null : `exit code ${String(result.exitCode)}`;
}

async function readListing(deps: LeftoverDependencies, windows: boolean, command: string, env: NodeJS.ProcessEnv): Promise<ProcessInfo[]> {
  const args = windows ? ['-NoProfile', '-NonInteractive', '-Command',
    "$env:PSModulePath = \"$PSHOME\\Modules\"; [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $ErrorActionPreference = 'Stop'; Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,CommandLine,ExecutablePath,Name | Select-Object ProcessId, ParentProcessId, CreationDate, CommandLine, ExecutablePath, Name | ConvertTo-Json -Compress"]
    : ['-eww', '-o', 'pid=,ppid=,lstart=,args='];
  const result = await (deps.run ?? runProcess)({ command, args,
    cwd: process.cwd(), env, timeoutMs: 60_000, redact: rawOutput, maxOutputBytes: 16 * 1024 * 1024 });
  if (result.aborted) throw new ListingError('aborted', true);
  const failure = listingFailure(result);
  if (failure) throw new ListingError(failure);
  if (windows) return parseWindowsProcesses(result.stdout);
  const rows = parsePsProcesses(result.stdout);
  if ((deps.platform ?? process.platform) !== 'linux') return rows;
  return Promise.all(rows.map(async row => {
    try { return { ...row, executable: await readlink(`/proc/${String(row.pid)}/exe`) }; }
    catch { return row; }
  }));
}
