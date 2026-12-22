import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { isAbsolute } from 'node:path';
import type { Redactor } from '../redact.js';
import { BoundedOutput }  from './output.js';
import { OutputLines } from './lines.js';
import { terminateProcessTree } from './tree.js';

export interface RunProcessOptions {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  readonly input?: string | Buffer;
  readonly maxOutputBytes?: number;
  readonly redact: Redactor;
  readonly stderrRedact?: Redactor;
  readonly onLine?: (line: string) => void;
}

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly aborted: boolean;
  readonly truncated: boolean;
  readonly lingering: boolean;
  readonly durationMs: number;
  readonly spawnError?: Error;
}

const STARTUP_VARIABLES = new Set([
  'PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR',
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'PROGRAMDATA', 'ALLUSERSPROFILE', 'PROGRAMFILES', 'PROGRAMFILES(X86)',
  'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'OS', 'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS', 'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES',
  'TZ', 'TERM', 'COLORTERM', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME',
  'XDG_RUNTIME_DIR',
]);

export function baseEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(source)) {
    const upper = name.toUpperCase();
    if (value !== undefined && STARTUP_VARIABLES.has(upper) && !/TOKEN|KEY|SECRET|PASSWORD/.test(upper)) {
      result[name] = value;
    }
  }
  return result;
}

export const rawOutput: Redactor = text => text;

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function validateOptions(options: RunProcessOptions): number {
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0 || options.timeoutMs > 2_147_483_647) {
    throw new RangeError('timeoutMs must be a positive finite timer interval');
  }
  if (!isAbsolute(options.command)) throw new Error('command must be absolute');
  const limit = options.maxOutputBytes ?? 4 * 1024 * 1024;
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new RangeError('maxOutputBytes must be a non-negative safe integer');
  }
  return limit;
}

class ProcessExecution {
  private readonly started = performance.now();
  private readonly line: OutputLines | undefined;
  private readonly stdout: BoundedOutput;
  private readonly stderr: BoundedOutput;
  private child: ChildProcessWithoutNullStreams | undefined;
  private executionTimer: ReturnType<typeof setTimeout> | undefined;
  private drainTimer: ReturnType<typeof setTimeout> | undefined;
  private shutdownTimer: ReturnType<typeof setTimeout> | undefined;
  private exitCode: number | null = null;
  private signal: NodeJS.Signals | null = null;
  private timedOut = false;
  private aborted = false;
  private lingering = false;
  private spawned = false;
  private stopping = false;
  private outputDone = false;
  private terminating = false;
  private settled = false;
  private spawnError: Error | undefined;
  private readonly abort = (): void => { this.aborted = true; this.stop(); };

  private readonly options: RunProcessOptions;
  private readonly resolve: (result: ProcessResult) => void;

  constructor(options: RunProcessOptions, resolve: (result: ProcessResult) => void, limit: number) {
    this.options = options;
    this.resolve = resolve;
    this.stdout = new BoundedOutput(limit);
    this.stderr = new BoundedOutput(limit);
    this.line = options.onLine ? new OutputLines(limit, options.redact !== rawOutput, line => {
      try { options.onLine?.(options.redact(line)); }
      catch (error) { this.spawnError = asError(error); }
    }) : undefined;
  }

  start(): void {
    if (this.options.signal?.aborted) {
      this.aborted = true;
      this.finish();
      return;
    }
    try {
      this.child = spawn(this.options.command, [...this.options.args], {
        cwd: this.options.cwd, env: { ...this.options.env, NODE_V8_COVERAGE: this.options.env.NODE_V8_COVERAGE ?? '' }, shell: false,
        detached: process.platform !== 'win32', windowsHide: true, stdio: 'pipe',
      });
    } catch (error) {
      this.spawnError = asError(error);
      this.finish();
      return;
    }
    this.listen(this.child);
    this.executionTimer = setTimeout(() => { this.timedOut = true; this.stop(); }, this.options.timeoutMs);
    this.options.signal?.addEventListener('abort', this.abort, { once: true });
    if (this.options.signal?.aborted) this.abort();
    this.child.stdin.end(this.options.input);
  }

  private listen(child: ChildProcessWithoutNullStreams): void {
    child.stdout.on('data', (chunk: Buffer) => { this.stdout.append(chunk); this.line?.append(chunk); });
    child.stderr.on('data', (chunk: Buffer) => { this.stderr.append(chunk); });
    child.once('spawn', () => { this.spawned = true; });
    child.once('error', (error) => { this.spawnError = error; });
    child.once('exit', (code, signal) => { this.onExit(code, signal); });
    child.once('close', (code, signal) => {
      // Failed spawns report a negative OS error here, not a process exit status.
      this.exitCode = this.spawned ? code : null;
      this.signal = signal;
      this.outputDone = true;
      this.finishIfReady();
    });
    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      // Closing the read end early is normal, including Windows' write EOF variant.
      if (!['EPIPE', 'EOF', 'ECONNRESET', 'ERR_STREAM_DESTROYED'].includes(error.code ?? '')) {
        this.spawnError = error;
      }
    });
    child.stdout.on('error', (error) => { this.spawnError = error; });
    child.stderr.on('error', (error) => { this.spawnError = error; });
  }

  private onExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.settled) return;
    this.exitCode = code;
    this.signal = signal;
    clearTimeout(this.executionTimer);
    // A descendant can keep inherited pipes open after the process we own has exited.
    this.drainTimer = setTimeout(() => {
      this.releaseStreams();
      this.finishIfReady();
    }, 2_000);
  }

  private stop(): void {
    if (this.settled || this.stopping) return;
    this.stopping = true;
    clearTimeout(this.executionTimer);
    // Keep a hard deadline independent of taskkill, exit events and pipe ownership.
    this.shutdownTimer = setTimeout(() => {
      this.releaseStreams();
      this.child?.unref();
      this.finish();
    }, 9_000);
    const pid = this.child?.pid;
    if (pid === undefined) return;
    this.terminating = true;
    void terminateProcessTree(pid).catch((error: unknown) => {
      this.spawnError = asError(error);
      try { this.child?.kill('SIGKILL'); }
      catch (killError) { this.spawnError = asError(killError); }
    }).then(() => {
      this.terminating = false;
      this.finishIfReady();
    });
  }

  private releaseStreams(): void {
    if (this.outputDone) return;
    this.lingering = true;
    this.outputDone = true;
    this.child?.stdout.removeAllListeners('data');
    this.child?.stderr.removeAllListeners('data');
    this.child?.stdout.destroy();
    this.child?.stderr.destroy();
    this.child?.stdin.destroy();
  }

  private finishIfReady(): void {
    if (this.outputDone && !this.terminating) this.finish();
  }

  private outputText(output: BoundedOutput, redact = this.options.redact): string {
    return redact === rawOutput ? output.text() : output.redactableText();
  }
  private safeRedact(text: string, redact = this.options.redact): string {
    try { return redact(text); }
    catch { this.spawnError = new Error('Output redaction failed'); return '[redacted]'; }
  }

  private finish(): void {
    if (this.settled) return;
    this.settled = true;
    clearTimeout(this.executionTimer);
    clearTimeout(this.drainTimer);
    clearTimeout(this.shutdownTimer);
    this.options.signal?.removeEventListener('abort', this.abort);
    this.line?.finish();
    const stderrRedact = this.options.stderrRedact ?? this.options.redact;
    this.resolve({
      exitCode: this.exitCode, signal: this.signal,
      stdout: this.safeRedact(this.outputText(this.stdout)),
      stderr: this.safeRedact(this.outputText(this.stderr, stderrRedact), stderrRedact),
      timedOut: this.timedOut, aborted: this.aborted, lingering: this.lingering,
      truncated: this.stdout.truncated || this.stderr.truncated || (this.line?.truncated ?? false),
      durationMs: performance.now() - this.started,
      ...(this.spawnError ? { spawnError: new Error(this.safeRedact(this.spawnError.message, stderrRedact)) } : {}),
    });
  }
}

export function runProcess(options: RunProcessOptions): Promise<ProcessResult> {
  const limit = validateOptions(options);
  return new Promise(resolve => { new ProcessExecution(options, resolve, limit).start(); });
}
