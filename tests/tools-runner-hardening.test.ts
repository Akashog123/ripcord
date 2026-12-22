import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runTirion, type TirionOptions } from '../src/tirion/runner.js';
import type { ProcessResult } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { guardCalls, guardDenials } from '../src/tirion/result.js';
import { temporary } from './helpers.js';
import { overloadedError } from './fixtures/tools-provider.mjs';

const session = 'sess_abcdef0123456789';
function line(data: object, stream = 'stdout'): string { return JSON.stringify({ stream, line: JSON.stringify(data) }); }
function header(): string { return line({ type: 'stream_header', data: { session_id: session } }); }
function event(type: string, data: unknown): string { return line({ type, data }); }
function output(stdout: string, fields: Partial<ProcessResult> = {}): ProcessResult {
  return { stdout, stderr: '', exitCode: 0, signal: null, aborted: false, timedOut: false,
    lingering: false, truncated: false, durationMs: 1, ...fields };
}
async function options(runner: NonNullable<TirionOptions['runner']>): Promise<TirionOptions> {
  const root = await temporary();
  const folder = join(root, 'target');
  await mkdir(folder);
  return { folder, stateRoot: join(root, 'state'), task: 'Inspect source', edit: [], sessionId: 'owned-alias',
    command: process.execPath, timeoutMs: 1000, redact: createRedactor([]), runner };
}
async function resultFile(execution: Parameters<NonNullable<TirionOptions['runner']>>[0], data: object): Promise<void> {
  const path = execution.args[execution.args.indexOf('--result-file') + 1];
  if (!path) throw new Error('Missing result file');
  await writeFile(path, JSON.stringify(data));
}

describe('Tirion result ownership and accounting', () => {
  it.each([
    ['stdout', session, 'finished'], ['stdout', 'sess_deadbeef', 'failed'], ['stdout', undefined, 'finished'],
    ['stderr', session, 'failed'], ['stderr', 'sess_deadbeef', 'failed'], ['stderr', undefined, 'failed'],
  ] as const)('only accepts events from the stdout header session (%s, %s)', async (stream, session_id, kind) => {
    const stdout = [header(), line({ type: 'run_outcome', session_id, data: { outcome: { status: 'completed' } } }, stream)].join('\n');
    const result = await runTirion(await options(() => Promise.resolve(output(stdout))));
    expect(result.kind).toBe(kind);
    expect(result.sessionId).toBe(session);
  });

  it.each([session, 'sess_deadbeef', 'owned-alias', 'sess_nothex', undefined])('trusts a private result file with a real session id (%s)', async session_id => {
    const config = await options(async execution => {
      await resultFile(execution, { session_id, exit_classification: 'success', final_text: 'file' });
      return output([header(), event('text_delta', 'stdout'), event('run_outcome', { outcome: { status: 'failed' } })].join('\n'));
    });
    const result = await runTirion(config);
    const valid = session_id === session || session_id === 'sess_deadbeef';
    expect(result.kind).toBe(valid ? 'finished' : 'failed');
    expect(result.finalText).toBe(valid ? 'file' : 'stdout');
    expect(result.sessionId).toBe(valid ? session_id : session);
  });

  it.each([
    ['missing', undefined, false, null], ['null turn', { turn: null }, false, null],
    ['zero', { turn: { estimated_usd_micros: 0 } }, false, 0],
    ['new session', { session: { estimated_usd_micros: 1388001 } }, false, 1388001],
    ['resumed session', { session: { estimated_usd_micros: 1388001 } }, true, null],
  ] as const)('reports the known run cost, not a guess (%s)', async (_name, usage, resume, cost) => {
    const onUsage = vi.fn<(micros: number | null) => void>();
    const config = await options(async execution => {
      await resultFile(execution, { session_id: session, exit_classification: 'permission_fail', usage });
      return output('');
    });
    const result = await runTirion({ ...config, resume, onUsage });
    expect(onUsage).toHaveBeenCalledExactlyOnceWith(cost);
    expect(result.usage.run.microDollars).toBe(cost);
  });

  it.each([undefined, null, {}])('retains known usage when a later completion omits its cost (%j)', async cost => {
    const onUsage = vi.fn<(micros: number | null) => void>();
    const config = await options(execution => {
      execution.onLine?.(header());
      execution.onLine?.(event('completed', { cost: { estimated_usd_micros: 17 }, outcome: { status: 'completed' } }));
      return Promise.resolve(output([header(), event('completed', { cost, outcome: { status: 'failed' } })].join('\n')));
    });
    const result = await runTirion({ ...config, onUsage });
    expect(result.usage.run.microDollars).toBe(17);
    expect(onUsage).toHaveBeenCalledExactlyOnceWith(17);
  });

  it('ignores usage belonging to another session', async () => {
    const onUsage = vi.fn<(micros: number | null) => void>();
    const config = await options(execution => {
      execution.onLine?.(header());
      execution.onLine?.(event('completed', { session_id: 'sess_deadbeef', cost: { estimated_usd_micros: 900 } }));
      return Promise.resolve(output('', { timedOut: true }));
    });
    expect((await runTirion({ ...config, onUsage })).kind).toBe('timeout');
    expect(onUsage).toHaveBeenCalledExactlyOnceWith(null);
  });

  it.each([
    ['error: provider stream failed: model response stopped after max_tokens', 'failed', 'failed'],
    [overloadedError, 'completed', 'finished'],
  ] as const)('does not turn a normal result into Unavailable (%s)', async (error, status, kind) => {
    const stdout = [header(), JSON.stringify({ stream: 'stderr', line: error }), event('run_outcome', { outcome: { status } })].join('\n');
    expect((await runTirion(await options(() => Promise.resolve(output(stdout))))).kind).toBe(kind);
  });

  it.each([false, true])('reports Tirion cancellation at its own deadline, stream=%s', async streamed => {
    const config = await options(async execution => {
      if (!streamed) await resultFile(execution, { session_id: session, exit_classification: 'cancelled' });
      const stdout = [header(), event('run_outcome', { outcome: { status: 'cancelled' } })].join('\n');
      return output(stdout, { exitCode: 143 });
    });
    expect((await runTirion(config)).kind).toBe('timeout');
    expect((await runTirion({ ...config, signal: AbortSignal.abort() })).kind).toBe('failed');
  });

  it('does not infer a deadline from an ordinary cancellation or an exit code alone', async () => {
    const config = await options(() => Promise.resolve(output([header(), event('run_outcome', { outcome: { status: 'cancelled' } })].join('\n'))));
    expect((await runTirion(config)).kind).toBe('failed');
    const other = await options(() => Promise.resolve(output(header(), { exitCode: 143 })));
    expect((await runTirion(other)).kind).toBe('failed');
    const aborted = await options(() => Promise.resolve(output([header(), event('run_outcome', { outcome: { status: 'cancelled' } })].join('\n'), { exitCode: 143, aborted: true })));
    expect((await runTirion(aborted)).kind).toBe('failed');
  });

  it.each([
    [false, 1234567, undefined, '1.234567'], [true, 1234567, 2000001, '3.234568'],
    [false, 1234567, 2000001, '1.234567'], [true, 1, 0, '0.000001'],
    [true, 1, undefined, '0.000001'], [false, 1_000_000_000_000, undefined, '1000000.000000'],
    [true, 1, 999_999_999_999, '1000000.000000'],
  ] as const)('sets the session cap on the child, resume=%s, max=%s, spent=%s', async (resume, maxMicros, spentMicros, cap) => {
    const config = await options(async execution => {
      expect(execution.env.TIRION_SESSION_COST_CAP_USD).toBe(cap);
      await resultFile(execution, { session_id: session, exit_classification: 'budget_cap' });
      return output('');
    });
    expect((await runTirion({ ...config, resume, maxMicros, ...(spentMicros === undefined ? {} : { spentMicros }) })).kind).toBe('budget');
  });

  it('reports a streamed session budget limit without a result file', async () => {
    const config = await options(() => Promise.resolve(output([header(), event('run_outcome', { outcome: { status: 'budget_cap' } })].join('\n'))));
    expect((await runTirion({ ...config, maxMicros: 1 })).kind).toBe('budget');
  });

  it.each([-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects an invalid cost cap %s before launching', async maxMicros => {
    const runner = vi.fn(() => Promise.resolve(output('')));
    const config = await options(runner);
    await expect(runTirion({ ...config, maxMicros })).rejects.toThrow('nonnegative safe integers');
    await expect(runTirion({ ...config, resume: true, maxMicros: 1, spentMicros: maxMicros })).rejects.toThrow('nonnegative safe integers');
    expect(runner).not.toHaveBeenCalled();
  });

  it.each([
    [false, 0, 0], [true, 0, 0], [true, 0, 1],
    [false, 1_000_000_000_001, 0], [true, 1, 1_000_000_000_000],
    [true, 1_000_000_000_000, 1],
  ] as const)('rejects an ignored session cap before launching: resume=%s, max=%s, spent=%s', async (resume, maxMicros, spentMicros) => {
    const runner = vi.fn(() => Promise.resolve(output('')));
    const config = await options(runner);
    await expect(runTirion({ ...config, resume, maxMicros, spentMicros })).rejects.toThrow('between 1 and 1000000000000');
    expect(runner).not.toHaveBeenCalled();
  });

  it('rejects a session cap whose sum would lose precision', async () => {
    const config = await options(() => Promise.resolve(output('')));
    await expect(runTirion({ ...config, resume: true, maxMicros: Number.MAX_SAFE_INTEGER, spentMicros: 1 })).rejects.toThrow('nonnegative safe integers');
  });

  it('redacts the command and workdir from guard audit records', () => {
    const records = guardCalls(JSON.stringify({ command: 'rg sensitive-value', workdir: 'sensitive-value' }), createRedactor(['sensitive-value']));
    expect(records).toEqual([{ command: 'rg [redacted]', workdir: '[redacted]' }]);
    const denial = { event: 'PreToolUse', tool: 'shell', target: [], decision: 'deny', command: 'rg sensitive-value', workdir: 'sensitive-value' };
    expect(guardDenials(JSON.stringify(denial), createRedactor(['sensitive-value']))).toEqual([
      { ...denial, command: 'rg [redacted]', workdir: '[redacted]' },
    ]);
  });
});
