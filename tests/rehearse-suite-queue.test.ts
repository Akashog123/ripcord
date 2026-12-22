import { expect, it, vi } from 'vitest';
import { SuiteQueue } from '../src/rehearse/suite-queue.js';

it('starts at most four suites in FIFO order after widening', async () => {
  const queue = new SuiteQueue();
  queue.widen(4);
  const gates = Array.from({ length: 9 }, () => Promise.withResolvers<undefined>());
  const order: number[] = [];
  let active = 0;
  let peak = 0;
  const results = gates.map((gate, index) => queue.run(async () => {
    order.push(index);
    active++;
    peak = Math.max(peak, active);
    try { await gate.promise; return index; }
    finally { active--; }
  }));
  await Promise.resolve();
  expect(order).toEqual([0, 1, 2, 3]);
  expect(active).toBe(4);
  gates[0]?.resolve(undefined);
  await results[0];
  await Promise.resolve();
  expect(order).toEqual([0, 1, 2, 3, 4]);
  expect(active).toBe(4);
  for (const gate of gates) gate.resolve(undefined);
  expect(await Promise.all(results)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(peak).toBe(4);
  expect(active).toBe(0);
});

it('uses newly available places immediately when widened with work waiting', async () => {
  const queue = new SuiteQueue();
  const gate = Promise.withResolvers<undefined>();
  const starts: number[] = [];
  const results = Array.from({ length: 4 }, (_, index) => queue.run(async () => {
    starts.push(index);
    await gate.promise;
  }));
  await Promise.resolve();
  expect(starts).toEqual([0]);
  queue.widen(4);
  await Promise.resolve();
  expect(starts).toEqual([0, 1, 2, 3]);
  gate.resolve(undefined);
  await Promise.all(results);
});

it('removes an aborted waiter immediately and gives a failed suite place to the next waiter', async () => {
  const queue = new SuiteQueue();
  queue.widen(4);
  const gate = Promise.withResolvers<undefined>();
  const failedGate = Promise.withResolvers<undefined>();
  const failed = queue.run(() => failedGate.promise);
  const rejection = expect(failed).rejects.toThrow('suite failed');
  const running = Array.from({ length: 3 }, () => queue.run(() => gate.promise));
  const controller = new AbortController();
  const skipped = vi.fn(() => Promise.resolve('not run'));
  const cancelled = queue.run(skipped, controller.signal);
  const cancelledResult = expect(cancelled).rejects.toThrow('cancel waiter');
  const next = vi.fn(() => Promise.resolve('next'));
  const waiting = queue.run(next);
  await Promise.resolve();
  controller.abort(new Error('cancel waiter'));
  await cancelledResult;
  expect(skipped).not.toHaveBeenCalled();
  expect(next).not.toHaveBeenCalled();
  failedGate.reject(new Error('suite failed'));
  await rejection;
  expect(await waiting).toBe('next');
  expect(next).toHaveBeenCalledOnce();
  gate.resolve(undefined);
  await Promise.all(running);
});

it('frees a place when an operation throws synchronously', async () => {
  const queue = new SuiteQueue();
  const failed = queue.run(() => { throw new Error('cannot start'); });
  const next = queue.run(() => Promise.resolve('next'));
  await expect(failed).rejects.toThrow('cannot start');
  expect(await next).toBe('next');
});

it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid width %s without changing the default', async width => {
  const queue = new SuiteQueue();
  expect(() => { queue.widen(width); }).toThrow(RangeError);
  const gate = Promise.withResolvers<undefined>();
  const first = queue.run(() => gate.promise);
  const operation = vi.fn(() => Promise.resolve('next'));
  const second = queue.run(operation);
  await Promise.resolve();
  expect(operation).not.toHaveBeenCalled();
  gate.resolve(undefined);
  await first;
  expect(await second).toBe('next');
});
