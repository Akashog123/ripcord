import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, parse, resolve } from 'node:path';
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

interface GitFailureState { timedOut?: boolean; aborted?: boolean; truncated?: boolean; subcommand?: string; gitDir?: string; workTree?: string }

function gitNotices(command: string, stderr: string, state: GitFailureState): string {
  const notices: string[] = [];
  if (state.truncated || stderr.includes('[... output truncated ...]')) notices.push('[output truncated]');
  if (command.includes('[redacted]') || stderr.includes('[redacted]')) notices.push('[redacted]');
  return notices.length ? ' ' + notices.join(' ') : '';
}

function gitEnding(exitCode: number | null, state: GitFailureState): string {
  if (state.timedOut) return 'timed out';
  if (state.aborted) return 'was stopped';
  return exitCode === null ? 'did not start' : `failed (exit ${String(exitCode)})`;
}

function gitDiagnostic(text: string, state: GitFailureState): string {
  const paths = [state.gitDir, state.workTree].filter((path): path is string => path !== undefined)
    .map(path => ({ path, label: 'the repository' }));
  if (state.gitDir) paths.push({ path: dirname(state.gitDir), label: 'the workspace' });
  paths.push({ path: tmpdir(), label: 'the temporary folder' });
  const folders = paths.filter(({ path }) => path !== parse(path).root).sort((a, b) => b.path.length - a.path.length);
  for (const { path, label } of folders) {
    const variants = new Set([path, path.replaceAll('\\', '/'), path.replaceAll('\\', '\\\\')]);
    for (const variant of [...variants].sort((a, b) => b.length - a.length)) {
      const pattern = variant.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      const prefix = variant.startsWith('/') ? '(?:/private)?' : '';
      text = text.replaceAll(new RegExp(`${prefix}${pattern}(?=[/\\\\'" :,]|$)`, process.platform === 'win32' ? 'giu' : 'gu'), label);
    }
  }
  return text;
}

function gitCause(stderr: string): string {
  const lines = stderr.split(/\r?\n/u).map(line => line.trim()).filter(line => line && !line.startsWith('hint:'));
  const specific = lines.filter(line => !line.startsWith('error: failed to push some refs'));
  for (const prefix of ['remote: error:', 'fatal:', 'error:']) {
    const cause = specific.find(line => line.startsWith(prefix));
    if (cause) return cause;
  }
  return lines.at(-1) ?? '';
}

function gitMessage(command: string, stderr: string, exitCode: number | null, state: GitFailureState): string {
  const subcommand = state.subcommand ?? /^(?:git )?([a-z][a-z-]*)\b/u.exec(command)?.[1] ?? 'command';
  const cause = gitDiagnostic(gitCause(stderr), state).slice(0, 300);
  return `Git ${subcommand} ${gitEnding(exitCode, state)}${cause ? ': ' + cause : ''}${gitNotices(command, stderr, state)}`;
}

export class GitError extends Error {
  readonly command: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly aborted: boolean;

  constructor(command: string, stderr: string, exitCode: number | null, state: GitFailureState = {}) {
    super(gitMessage(command, stderr, exitCode, state));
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
    const failureState = { ...result, gitDir, ...(workTree === undefined ? {} : { workTree }),
      subcommand: args.find(arg => /^[a-z][a-z-]*$/u.test(arg)) ?? 'command' };
    if (result.truncated && !result.spawnError && !result.timedOut && !result.aborted && !result.lingering && result.exitCode === 0) {
      throw new GitOutputLimitError(fullArgs.map(arg => JSON.stringify(options.redact(arg))).join(' '), options.redact(result.stderr), result.exitCode, failureState);
    }
    if (result.spawnError || result.timedOut || result.aborted || result.truncated || result.lingering
      || ![0, ...(runOptions.allowExitCodes ?? [])].includes(result.exitCode ?? -1)) {
      throw new GitError(fullArgs.map(arg => JSON.stringify(options.redact(arg))).join(' '),
        options.redact(`${result.stderr}\n${result.spawnError?.message ?? ''}`), result.exitCode, failureState);
    }
    return result.stdout;
  }
  return { run, resolveCommit: async text => {
    const commit = (await run(['rev-parse', '--verify', '--end-of-options', `${text}^{commit}`])).trim();
    requireCommit(commit);
    return commit;
  } };
}
