import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runTirion, type TirionOptions } from '../src/tirion/runner.js';
import type { ProcessResult } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { temporary } from './helpers.js';

const session = 'sess_af67d0bbec0b2df0';
const alias = 'night-shift-alias';
const text = '`src/a.js` contains `const a = 1;`, and the latest commit is `ef365b12c8666bf01afda751ebfbc37586619d5c probe`.';
function wrap(value: object, stream = 'stdout'): string { return JSON.stringify({ stream, line: JSON.stringify(value) }); }
function header(id = session): string { return wrap({ type: 'stream_header', data: { session_id: id } }); }
function event(type: string, data: unknown): string { return wrap({ type, data }); }
function output(stdout: string, truncated = false): ProcessResult {
  return { stdout, stderr: '', exitCode: 0, signal: null, timedOut: false, aborted: false, truncated, lingering: false, durationMs: 1 };
}
async function options(): Promise<TirionOptions> {
  const root = await temporary();
  const folder = join(root, 'target');
  await mkdir(folder);
  return { folder, stateRoot: join(root, 'state'), sessionId: alias, edit: [], task: 'Inspect the source',
    timeoutMs: 4000, idleMs: 2000, redact: createRedactor([]), command: process.execPath };
}

describe('Recorded Tirion protocol', () => {
  it.each([
    ['file', false, alias], ['stream', false, alias], ['file', true, alias],
    ['stream', true, alias], ['file', true, session], ['stream', true, session],
  ] as const)('replays the real %s for resume=%s using %s', async (mode, resume, requested) => {
    const onUsage = vi.fn<(micros: number | null) => void>();
    const config = await options();
    const result = await runTirion({ ...config, sessionId: requested, resume, onUsage,
      commandArgs: [resolve('tests/fixtures/tools-replay.mjs'), mode, resume ? '--resume' : '--session-id', requested] });
    expect(result.kind).toBe('finished');
    expect(result.sessionId).toBe(session);
    expect(result.finalText).toBe(text);
    expect(result.usage).toEqual({ run: { tokens: 28682, microDollars: 7065 }, session: { tokens: 28682, microDollars: 7065 } });
    expect(onUsage).toHaveBeenCalledExactlyOnceWith(7065);
    expect(result.toolCalls).toEqual([
      expect.objectContaining({ name: 'read_slice', arguments: { path: 'src/a.js' } }),
      expect.objectContaining({ name: 'shell', arguments: { command: 'git log -1 --format=oneline', description: 'Read the latest commit' } }),
    ]);
    expect(result.lingering).toBe(false);
  });

  it('keeps live stream evidence when the captured process output loses its header', async () => {
    const recorded = await readFile(resolve('tests/fixtures/tools-recorded/stream.jsonl'), 'utf8');
    const lines = recorded.trim().split(/\r?\n/u).map(line => JSON.stringify({ stream: 'stdout', line }));
    const config = await options();
    const result = await runTirion({ ...config, runner: execution => {
      for (const line of lines) execution.onLine?.(line);
      return Promise.resolve(output(lines.slice(-2).join('\n'), true));
    } });
    expect(result).toMatchObject({ kind: 'finished', sessionId: session, finalText: text });
    expect(result.usage.run.microDollars).toBe(7065);
  });

  it.each(['header only', 'prefix', 'partial line', 'foreign header'])('prefers the live parser over captured output cut at %s', async cut => {
    const recorded = await readFile(resolve('tests/fixtures/tools-recorded/stream.jsonl'), 'utf8');
    const lines = recorded.trim().split(/\r?\n/u).map(line => JSON.stringify({ stream: 'stdout', line }));
    const captured: Record<string, string> = {
      'header only': lines.slice(0, 1).join('\n'),
      prefix: lines.slice(0, 5).join('\n'),
      'partial line': `${lines.slice(0, 1).join('\n')}\n${(lines[1] ?? '').slice(0, 20)}`,
      'foreign header': header('sess_deadbeef'),
    };
    const config = await options();
    const result = await runTirion({ ...config, runner: execution => {
      for (const line of lines) execution.onLine?.(line);
      return Promise.resolve(output(captured[cut] ?? '', true));
    } });
    expect(result).toMatchObject({ kind: 'finished', sessionId: session, finalText: text });
    expect(result.toolCalls).toHaveLength(2);
    expect(result.usage.run.microDollars).toBe(7065);
  });

  it('does not replace live incomplete evidence with a captured successful run', async () => {
    const config = await options();
    const result = await runTirion({ ...config, runner: execution => {
      execution.onLine?.(header());
      execution.onLine?.(event('text_delta', 'live'));
      const captured = [header('sess_deadbeef'), event('text_delta', 'captured'),
        event('run_outcome', { outcome: { status: 'completed' } })].join('\n');
      return Promise.resolve(output(captured, true));
    } });
    expect(result).toMatchObject({ kind: 'failed', sessionId: session, finalText: 'live' });
  });

  it.each(['missing', 'stderr', 'invalid'])('requires a valid stdout stream header (%s)', async mode => {
    const id = mode === 'invalid' ? alias : session;
    const stream = mode === 'stderr' ? 'stderr' : 'stdout';
    const first = mode === 'missing' ? '' : wrap({ type: 'stream_header', data: { session_id: id } }, stream);
    const stdout = [first, event('text_delta', 'untrusted'), event('completed', { cost: { estimated_usd_micros: 999 }, outcome: { status: 'completed' } })].join('\n');
    const config = await options();
    const result = await runTirion({ ...config, runner: () => Promise.resolve(output(stdout)) });
    expect(result).toMatchObject({ kind: 'failed', sessionId: null, finalText: '' });
    expect(result.usage.run.microDollars).toBeNull();
  });

  it('joins text_delta data, rejecting foreign events and stderr instead of using completed.text', async () => {
    const stdout = [header(), event('text_delta', 'hello '),
      wrap({ type: 'text_delta', session_id: 'sess_deadbeef', data: 'wrong' }),
      wrap({ type: 'text_delta', data: 'also wrong' }, 'stderr'), event('text_delta', 'world'),
      event('completed', { session_id: 'sess_deadbeef', cost: { estimated_usd_micros: 999 } }),
      event('completed', { text: 'not the deltas', outcome: { status: 'completed' } }),
    ].join('\n');
    const result = await runTirion({ ...await options(), runner: () => Promise.resolve(output(stdout)) });
    expect(result).toMatchObject({ kind: 'finished', sessionId: session, finalText: 'hello world' });
    expect(result.usage.run.microDollars).toBeNull();
  });

  it('pins the first header rather than accepting a second session', async () => {
    const stdout = [header(), event('text_delta', 'ours'), header('sess_deadbeef'),
      event('text_delta', 'foreign'), event('completed', { cost: { estimated_usd_micros: 999 }, outcome: { status: 'completed' } }),
    ].join('\n');
    const result = await runTirion({ ...await options(), runner: () => Promise.resolve(output(stdout)) });
    expect(result).toMatchObject({ kind: 'failed', sessionId: session, finalText: 'ours' });
    expect(result.usage.run.microDollars).toBeNull();
  });

  it.each([
    ['completed', false, 17, 17, null], ['session_usage', false, 900, 900, 900],
    ['session_usage', true, 900, null, 900], ['completed', true, 0, 0, null],
    ['completed', false, undefined, null, null],
  ] as const)('reads %s.data.cost, resume=%s, cost=%s', async (type, resume, cost, runCost, sessionCost) => {
    const stdout = [header(), event(type, { cost: { estimated_usd_micros: cost }, outcome: { status: 'completed' } }),
      event('run_outcome', { outcome: { status: 'completed' } })].join('\n');
    const onUsage = vi.fn<(micros: number | null) => void>();
    const result = await runTirion({ ...await options(), resume, onUsage, runner: () => Promise.resolve(output(stdout)) });
    expect(result.usage.run.microDollars).toBe(runCost);
    expect(result.usage.session.microDollars).toBe(sessionCost);
    expect(onUsage).toHaveBeenCalledExactlyOnceWith(runCost);
  });
});
