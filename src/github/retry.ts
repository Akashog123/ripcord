import { setTimeout as delay } from 'node:timers/promises';
import { Unavailable } from '../durable/errors.js';

export interface RetryOptions {
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  random?: () => number;
  retryMs?: number;
}
export class Retryable extends Error {
  readonly afterMs: number | undefined;
  constructor(message: string, afterMs?: number) {
    super(message);
    this.afterMs = afterMs;
  }
}
export const sleep = async (ms: number, signal?: AbortSignal): Promise<void> => {
  await delay(ms, undefined, signal ? { signal } : {});
};

export async function withRetry<T>(operation: () => Promise<T>, options: RetryOptions, signal?: AbortSignal): Promise<T> {
  const now = options.now ?? Date.now;
  const budget = Math.min(options.retryMs ?? 300_000, 300_000);
  const started = now();
  let waited = 0;
  let attempt = 0;
  for (;;) {
    signal?.throwIfAborted();
    try { return await operation(); }
    catch (error) {
      if (!(error instanceof Retryable)) throw error;
      const remaining = budget - Math.max(now() - started, waited);
      const wait = Math.max(error.afterMs ?? 0, Math.min(1000 * 2 ** Math.min(attempt++, 6), 30_000) * (0.75 + (options.random ?? Math.random)() / 2));
      if (wait > remaining) throw new Unavailable(error.message, error.afterMs);
      await (options.sleep ?? sleep)(wait, signal);
      waited += wait;
    }
  }
}

export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? undefined : Math.max(0, timestamp - now);
}
