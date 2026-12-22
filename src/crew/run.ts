import { AsyncLocalStorage } from 'node:async_hooks';
import { Unavailable } from '../durable/errors.js';
import type { CrewRunOptions } from './types.js';

const active = new AsyncLocalStorage<AbortSignal>();
export function runOptions(): CrewRunOptions {
  const signal = active.getStore();
  return signal === undefined ? {} : { signal };
}

export async function bounded<T>(minutes: number, options: CrewRunOptions, work: (signal: AbortSignal) => Promise<T>,
  onDeadline?: (error: Unavailable) => T): Promise<T> {
  options.signal?.throwIfAborted();
  const controller = new AbortController();
  const onCallerAbort = () => { controller.abort(options.signal?.reason); };
  options.signal?.addEventListener('abort', onCallerAbort, { once: true });
  const deadline = new Unavailable(`The model did not answer in ${String(minutes)} min`);
  const timer = setTimeout(() => { controller.abort(deadline); }, minutes * 60_000);
  const stopped = Promise.withResolvers<never>();
  const onAbort = () => { stopped.reject(controller.signal.reason); };
  controller.signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await active.run(controller.signal, () => Promise.race([
      Promise.resolve().then(() => { controller.signal.throwIfAborted(); return work(controller.signal); }), stopped.promise,
    ]));
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error === deadline && onDeadline) return onDeadline(deadline);
    throw error;
  } finally {
    clearTimeout(timer);
    controller.signal.removeEventListener('abort', onAbort);
    options.signal?.removeEventListener('abort', onCallerAbort);
    controller.abort(new Error('Crew call ended'));
  }
}

export function throwIfStopped(): void { active.getStore()?.throwIfAborted(); }
