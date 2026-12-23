import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Unavailable } from '../durable/errors.js';
import { baseEnv, runProcess, type ProcessResult } from '../process/run-process.js';
import { findProgram } from '../process/programs.js';
import type { Redactor } from '../redact.js';
import { finalText, guardCalls, guardDenials, jsonObject, resultKind, resultObject, resultUsage, rememberUsage, ownSessionId, TirionStream, type TirionResult } from './result.js';
export type { TirionResult } from './result.js';

export interface TirionOptions {
  folder: string;
  task: string;
  sessionId: string;
  resume?: boolean;
  edit: readonly string[];
  programs?: readonly string[];
  timeoutMs: number;
  signal?: AbortSignal;
  idleMs?: number;
  maxMicros?: number;
  spentMicros?: number;
  stateRoot?: string;
  env?: NodeJS.ProcessEnv;
  command?: string;
  commandArgs?: readonly string[];
  redact: Redactor;
  runner?: typeof runProcess;
  onUsage?: (micros: number | null) => void;
  onWork?: (worked: boolean) => void;
}

export function environment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = baseEnv(source);
  const names = (source.TIRION_ENV_PASS ?? '').split(',').map(name => name.trim()).filter(Boolean);
  for (const name of [...names, 'TIRION_HOME']) {
    if (/github|sonar|^gh_/iu.test(name)) continue;
    if (source[name] !== undefined) env[name] = source[name];
  }
  const forbidden = new Set(Object.entries(source).filter(([name]) => /^(?:SONAR_TOKEN|GH_TOKEN|GITHUB_TOKEN)$/iu.test(name)).map(([, value]) => value));
  return Object.fromEntries(Object.entries(env).filter(([, value]) => !forbidden.has(value)));
}

function sessionCap(options: TirionOptions): string | undefined {
  if (options.maxMicros === undefined) return undefined;
  const spent = options.resume ? options.spentMicros ?? 0 : 0;
  const total = options.maxMicros + spent;
  if (![options.maxMicros, spent, total].every(value => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error('Tirion costs must be nonnegative safe integers in micro-dollars');
  }
  if (options.maxMicros < 1 || total > 1_000_000_000_000) {
    throw new Error('Tirion cost cap must be between 1 and 1000000000000 micro-dollars');
  }
  return (total / 1e6).toFixed(6);
}

async function optionalFile(path: string): Promise<string> {
  try { return await readFile(path, 'utf8'); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '';
    throw error;
  }
}

function contained(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function quote(path: string): string {
  const value = path.replaceAll('\\', '/');
  if (/["$`\r\n]/u.test(value)) throw new Error('Hook paths must not contain shell expansions or quotes');
  return `"${value}"`;
}

async function files(options: TirionOptions): Promise<{ prompt: string; hooks: string; result: string; log: string }> {
  if (!/^[a-z\d][a-z\d_-]{0,100}$/iu.test(options.sessionId)) throw new Error('Invalid Tirion session id');
  const folder = resolve(options.folder);
  const root = resolve(options.stateRoot ?? '.ripcord', 'tirion', options.sessionId);
  if (contained(folder, root)) throw new Error('Tirion state must be outside the target folder');
  if (options.edit.some(path => !contained(folder, resolve(folder, path)))) throw new Error('Edit paths must be inside the target folder');
  await mkdir(root, { recursive: true });
  const prompt = join(root, 'prompt.md');
  const policy = join(root, 'policy.json');
  const hooks = join(root, 'hooks.json');
  const result = join(root, `result-${crypto.randomUUID()}.json`);
  const log = join(root, `guard-${crypto.randomUUID()}.jsonl`);
  await writeFile(prompt, options.task, { mode: 0o600 });
  await writeFile(policy, JSON.stringify({ shell: process.platform === 'win32' ? 'cmd' : 'posix', root: folder.replaceAll('\\', '/'), edit: options.edit.map(path => path.replaceAll('\\', '/')), programs: (options.programs ?? []).map(path => path.replaceAll('\\', '/')), log: log.replaceAll('\\', '/') }), { mode: 0o600 });
  const guard = join(root, 'guard.mjs');
  await copyFile(new URL('./guard.mjs', import.meta.url), guard);
  const command = [process.execPath, guard].map(quote).join(' ');
  const hook = [{ hooks: [{ id: 'ripcord-guard', shell: 'bash', command, onFailure: 'block' }] }];
  await writeFile(hooks, JSON.stringify({ hooks: { PreToolUse: hook, PermissionRequest: hook } }), { mode: 0o600 });
  return { prompt, hooks, result, log };
}

function argumentsFor(options: TirionOptions, paths: Awaited<ReturnType<typeof files>>): string[] {
  return [...options.commandArgs ?? [], '-C', resolve(options.folder), '--prompt', `@${paths.prompt}`,
    options.resume ? '--resume' : '--session-id', options.sessionId, '--format', 'jsonl', '--result-file', paths.result,
    '--prompt-permission-mode', 'fail-on-ask', '--shell-sandbox', 'required', '--no-subagents', '--no-memory-auto-save',
    '--timeout', String(Math.ceil(options.timeoutMs / 1000)), '--hooks-config', paths.hooks];
}

const overloaded = /provider stream failed|overloaded|rate limit|too many requests|\bHTTP (?:429|5\d\d)\b/iu;
const disconnected = /ECONN|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT|EAI_AGAIN|connection (?:refused|lost|reset|error|closed|failed|timed out)|network|fetch failed|socket/iu;

function unavailable(execution: ProcessResult, data: Record<string, unknown>): Unavailable | undefined {
  if (data.exit_classification === 'success') return undefined;
  const errors = execution.stdout.split('\n').flatMap(line => {
    const entry = jsonObject(line);
    return entry?.stream === 'stderr' && typeof entry.line === 'string' && /^error:/iu.test(entry.line) ? [entry.line] : [];
  });
  const overload = errors.find(line => overloaded.test(line) && !line.includes('model response stopped after max_tokens'));
  const error = overload ?? errors.find(line => disconnected.test(line));
  if (error === undefined && execution.exitCode !== 75 && data.exit_classification !== 'connection_lost') return undefined;
  const hint = error === undefined ? undefined : /\bretry\s+after\s+(\d+)ms\b/iu.exec(error)?.[1];
  const delay = hint === undefined ? undefined : Number(hint);
  const retryAfterMs = delay !== undefined && Number.isSafeInteger(delay) ? delay : undefined;
  return new Unavailable(overload === undefined ? 'Tirion could not connect to the model' : 'The model server is overloaded', retryAfterMs);
}

function classify(data: Record<string, unknown>, execution: ProcessResult,
  state: { idle: boolean; exited: boolean; lingering: boolean }, degraded: boolean, cancelled: boolean): TirionResult['kind'] {
  if (degraded || execution.spawnError || cancelled) return 'failed';
  if (execution.timedOut) return 'timeout';
  if (!execution.aborted && data.exit_classification === 'cancelled' && execution.exitCode === 143) return 'timeout';
  const kind = resultKind(data.exit_classification);
  if (state.exited && kind !== 'failed') return kind;
  if (state.idle) return 'idle';
  if (execution.aborted && !state.lingering) return 'failed';
  return kind;
}

function didWork(data: Record<string, unknown>): boolean {
  return (Array.isArray(data.tool_calls) && data.tool_calls.length > 0) || finalText(data, text => text).trim().length > 0;
}
async function executeTirion(options: TirionOptions, billing: { usage: TirionResult['usage']; worked: boolean }): Promise<TirionResult> {
  const source = options.env ?? process.env;
  const redact = options.redact;
  const env = environment(source);
  const cap = sessionCap(options);
  if (cap !== undefined) env.TIRION_SESSION_COST_CAP_USD = cap;
  const command = findProgram(options.command ?? source.TIRION_BIN ?? 'tirion', env);
  const paths = await files(options);
  const idleMs = options.idleMs ?? 300_000;
  if (!Number.isFinite(idleMs) || idleMs <= 0) throw new Error('idleMs must be positive');
  const controller = new AbortController();
  const state = { idle: false, degraded: false, exited: false, lingering: false };
  const stream = new TirionStream();
  let drainTimer: ReturnType<typeof setTimeout> | undefined;
  const tick = (): ReturnType<typeof setTimeout> => setTimeout(() => { state.idle = true; controller.abort(); }, idleMs);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const abort = (): void => { controller.abort(); };
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) controller.abort();
  try {
    billing.worked = true;
    const execution = await (options.runner ?? runProcess)({ command: process.execPath,
      args: [fileURLToPath(new URL('./bridge.mjs', import.meta.url)), command, ...argumentsFor(options, paths)],
      cwd: resolve(options.folder), env, timeoutMs: options.timeoutMs + 20_000, signal: controller.signal, redact,
      onLine: line => {
        clearTimeout(timer);
        timer = tick();
        const envelope = jsonObject(line);
        const data = typeof envelope?.line === 'string' ? jsonObject(envelope.line) : undefined;
        state.degraded ||= data?.sandbox_degraded === true;
        stream.accept(line);
        billing.usage = rememberUsage(billing.usage, resultUsage(stream.usage(), options.resume));
        if (envelope?.event === 'exit') {
          state.exited = true;
          drainTimer = setTimeout(() => { state.lingering = true; controller.abort(); }, 2000);
        }
      } });
    const data = resultObject(await optionalFile(paths.result), execution.stdout, stream.result());
    billing.usage = rememberUsage(billing.usage, resultUsage(data.usage, options.resume));
    billing.worked = didWork(data) || didWork(stream.result());
    const serviceError = unavailable(execution, data);
    if (serviceError) throw serviceError;
    const sandboxDegraded = state.degraded || data.sandbox_degraded === true;
    const kind = classify(data, execution, state, sandboxDegraded, options.signal?.aborted ?? false);
    const log = await optionalFile(paths.log);
    const calls = data.tool_calls ?? stream.result().tool_calls;
    return { kind,
      sessionId: ownSessionId(data.session_id) ? data.session_id : null, finalText: finalText(data, redact),
      toolCalls: Array.isArray(calls) ? calls.map((call: unknown) => JSON.parse(redact(JSON.stringify(call))) as unknown) : guardCalls(log, redact),
      denials: guardDenials(log, redact), sandboxDegraded,
      usage: billing.usage, durationMs: execution.durationMs,
      lingering: execution.lingering || state.lingering || state.exited && state.idle };
  } finally {
    clearTimeout(timer);
    clearTimeout(drainTimer);
    options.signal?.removeEventListener('abort', abort);
  }
}

export async function runTirion(options: TirionOptions): Promise<TirionResult> {
  const billing = { usage: resultUsage(undefined), worked: false };
  try { return await executeTirion(options, billing); }
  finally {
    options.onWork?.(billing.worked);
    options.onUsage?.(billing.usage.run.microDollars);
  }
}
