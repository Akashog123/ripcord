import { dirname, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { Folder } from '../git/hub.js';
import { Unavailable } from '../durable/errors.js';
import { baseEnv, runProcess } from '../process/run-process.js';
import { createRedactor } from '../redact.js';
import type { Target } from '../target/target.js';
import { assertAvailable } from './suite.js';
import type { ProcessResult } from '../process/run-process.js';

export interface CheckResult {
  name: string; passed: boolean; output: string; exitCode: number | null; timedOut: boolean; folder?: string; truncated?: boolean;
}
export interface CheckOptions {
  folder: string | Pick<Folder, 'path'>; target: Target; nodeModules: string;
  files?: readonly string[]; signal?: AbortSignal; baselineChecks?: readonly CheckResult[];
}

function requireAvailable(check: CheckResult | undefined, started = false): asserts check is CheckResult {
  if (check && check.exitCode !== 0 && !started && ([126, 127, 9009].includes(check.exitCode ?? 0)
    || /^(?:Error: Cannot find (?:module|package)|Error \[ERR_MODULE_NOT_FOUND\]|[ \t]*code: ['"]MODULE_NOT_FOUND['"])/mu.test(check.output))) {
    throw new Unavailable(`The check "${check.name}" cannot start: ${check.output.slice(-2000) || String(check.exitCode)}`);
  }
  if (!check || check.timedOut || check.truncated || check.exitCode === null) throw new Unavailable('A check did not complete');
}

function requireStarted(name: string, result: ProcessResult): void {
  if (result.spawnError) throw new Unavailable(`The check "${name}" cannot start: ${result.spawnError.message}`);
  if (result.lingering) throw new Unavailable(`The check "${name}" did not exit`);
}

export async function runChecks(options: CheckOptions): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const cwd = resolve(typeof options.folder === 'string' ? options.folder : options.folder.path);
  const deps = dirname(resolve(options.nodeModules));
  for (const check of options.target.checks) {
    options.signal?.throwIfAborted();
    const args = check.args.flatMap(arg => arg === '{files}' ? [...options.files ?? ['.']]
      : [arg.replaceAll('{deps}', deps)]);
    const result = await runProcess({ command: process.execPath, args, cwd, env: baseEnv(process.env),
      timeoutMs: 300_000, redact: createRedactor([]), ...(options.signal ? { signal: options.signal } : {}) });
    if (result.aborted) throw options.signal?.reason ?? new Error('Checks aborted');
    assertAvailable(result);
    requireStarted(check.name, result);
    const measured = { name: check.name, passed: result.exitCode === 0,
      output: result.stdout + result.stderr, exitCode: result.exitCode, timedOut: result.timedOut, truncated: result.truncated, folder: cwd };
    requireAvailable(measured, options.baselineChecks?.some(entry => entry.name === check.name) ?? false);
    results.push(measured);
  }
  return results;
}

function diagnosticLines(check: CheckResult): string[] {
  let text = stripVTControlCharacters(check.output).replaceAll('\\', '/');
  if (check.folder) text = text.split(check.folder.replaceAll('\\', '/')).join('<folder>');
  return text.replaceAll(/\b\d+:\d+\b/gu, '<position>').replaceAll(/:\d+\b/gu, ':<position>')
    .replaceAll(/\(\d+(?:,\s*\d+)?\)/gu, '(<position>)')
    .split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
}

function refusalCheck(check: CheckResult, output = check.output): CheckResult {
  const { folder, ...result } = check;
  let normalized = output.replaceAll('\\', '/');
  if (folder) normalized = normalized.split(folder.replaceAll('\\', '/')).join('<folder>');
  return { ...result, output: normalized.slice(-2000) };
}

function checkDifference(before: CheckResult | undefined, after: CheckResult): CheckResult[] {
  if (after.passed) return [];
  if (!before || before.passed) return [refusalCheck(after)];
  const known = new Map<string, number>();
  for (const line of diagnosticLines(before)) known.set(line, (known.get(line) ?? 0) + 1);
  const added = diagnosticLines(after).filter(line => {
    const count = known.get(line) ?? 0;
    known.set(line, count - 1);
    return count <= 0;
  });
  return added.length || before.exitCode !== after.exitCode
    ? [refusalCheck(after, added.join('\n') || after.output)] : [];
}

export function compareChecks(before: readonly CheckResult[], after: readonly CheckResult[]): CheckResult[] {
  for (const check of before) requireAvailable(check);
  for (const check of after) requireAvailable(check, before.some(entry => entry.name === check.name));
  const current = new Map(after.map(check => [check.name, check]));
  for (const check of before) requireAvailable(current.get(check.name), true);
  const previous = new Map(before.map(check => [check.name, check]));
  return after.flatMap(check => checkDifference(previous.get(check.name), check));
}
