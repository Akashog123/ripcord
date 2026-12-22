import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { baseEnv, rawOutput, runProcess } from '../process/run-process.js';
import { findProgram } from '../process/programs.js';
import type { Redactor } from '../redact.js';

export interface GitOptions {
  gitDir: string;
  workTree?: string;
  redact: Redactor;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  runner?: typeof runProcess;
}
export interface GitAuthor { name: string; email: string }
export interface GitRunOptions { index?: string; input?: string | Buffer; allowExitCodes?: readonly number[]; timeoutMs?: number }
export interface Git {
  run(args: readonly string[], options?: GitRunOptions): Promise<string>;
  resolveCommit(text: string): Promise<string>;
}

export class GitError extends Error {
  readonly command: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly aborted: boolean;

  constructor(command: string, stderr: string, exitCode: number | null, state: { timedOut?: boolean; aborted?: boolean } = {}) {
    super(`Git failed: ${command}\n${stderr}`);
    this.name = 'GitError';
    this.command = command;
    this.stderr = stderr;
    this.exitCode = exitCode;
    this.timedOut = state.timedOut ?? false;
    this.aborted = state.aborted ?? false;
  }
}

export class GitOutputLimitError extends GitError {}

export function requireCommit(commit: string): void {
  if (!/^(?:[a-f\d]{40}|[a-f\d]{64})$/u.test(commit)) throw new Error('Expected a full commit id');
}

export function createGit(options: GitOptions): Git {
  const gitDir = resolve(options.gitDir);
  const workTree = options.workTree === undefined ? undefined : resolve(options.workTree);
  const env = baseEnv(options.env ?? process.env);
  const command = findProgram('git', env);
  // A fresh, nonexistent path disables hooks without creating per-command temporary state.
  const hooks = join(tmpdir(), `ripcord-no-hooks-${randomBytes(16).toString('hex')}`);
  async function run(args: readonly string[], runOptions: GitRunOptions = {}): Promise<string> {
    if (runOptions.index !== undefined && !isAbsolute(runOptions.index)) throw new Error('index must be absolute');
    const fullArgs = ['--git-dir', gitDir, ...(workTree ? ['--work-tree', workTree] : []),
      '-c', 'core.longpaths=true', '-c', 'core.autocrlf=false', '-c', `core.hooksPath=${hooks}`,
      '-c', 'core.fsmonitor=false', '-c', 'core.fsync=all', '-c', 'core.excludesFile=', '-c', 'core.attributesFile=',
      '-c', 'status.showUntrackedFiles=all', '-c', 'gc.auto=0', ...args];
    const result = await (options.runner ?? runProcess)({ command, args: fullArgs,
      cwd: workTree ?? dirname(gitDir), env: { ...env, LC_ALL: 'C', LANGUAGE: 'C',
        // Git for Windows recognizes /dev/null, not Node's Windows device namespace path.
        GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
        ...(runOptions.index ? { GIT_INDEX_FILE: runOptions.index } : {}) },
      timeoutMs: runOptions.timeoutMs ?? options.timeoutMs ?? 120_000, redact: rawOutput, stderrRedact: options.redact,
      ...(runOptions.input === undefined ? {} : { input: runOptions.input }) });
    if (result.truncated && !result.spawnError && !result.timedOut && !result.aborted && !result.lingering && result.exitCode === 0) {
      throw new GitOutputLimitError(fullArgs.map(arg => JSON.stringify(options.redact(arg))).join(' '), options.redact(result.stderr), result.exitCode);
    }
    if (result.spawnError || result.timedOut || result.aborted || result.truncated || result.lingering
      || ![0, ...(runOptions.allowExitCodes ?? [])].includes(result.exitCode ?? -1)) {
      throw new GitError(fullArgs.map(arg => JSON.stringify(options.redact(arg))).join(' '),
        options.redact(`${result.stderr}\n${result.spawnError?.message ?? 'Git did not complete successfully'}`), result.exitCode, result);
    }
    return result.stdout;
  }
  return { run, resolveCommit: async text => {
    const commit = (await run(['rev-parse', '--verify', '--end-of-options', `${text}^{commit}`])).trim();
    requireCommit(commit);
    return commit;
  } };
}
