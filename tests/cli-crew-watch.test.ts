import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { watch } from '../src/cli/crew-watch.js';
function crew() {
  const events = new EventEmitter();
  const kill = vi.fn(() => { events.emit('exit', null, 'SIGKILL'); events.emit('disconnect'); return true; });
  return { events, kill, child: Object.assign(events, { connected: true, kill }) as unknown as ChildProcess };
}
afterEach(() => { vi.useRealTimers(); });
it('waits for both exit and disconnect so a late ended message prevents a restart', async () => {
  vi.useFakeTimers();
  const { events, child } = crew(), shift = vi.fn(), hung = vi.fn(), finished = vi.fn();
  const result = watch(child, shift, hung).then(value => { finished(value); return value; });
  events.emit('message', { type: 'shift', id: 'stored' });
  events.emit('exit', 0, null);
  await Promise.resolve();
  expect(finished).not.toHaveBeenCalled();
  events.emit('message', { type: 'ended', code: 0 });
  events.emit('disconnect');
  expect(await result).toEqual({ code: 0, signal: null, clean: 0 });
  expect(shift).toHaveBeenCalledWith('stored');
  expect(hung).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
it.each([true, false])('handles disconnect before exit or a lost disconnect within five seconds: %s', async disconnectFirst => {
  vi.useFakeTimers();
  const { events, child } = crew();
  const result = watch(child, vi.fn(), vi.fn());
  if (disconnectFirst) events.emit('disconnect');
  events.emit('exit', 7, null);
  if (!disconnectFirst) await vi.advanceTimersByTimeAsync(5000);
  expect(await result).toEqual({ code: 7, signal: null, clean: null });
  expect(events.listenerCount('message')).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});
it('treats a spawn error as a crash rather than rejecting', async () => {
  vi.useFakeTimers();
  const { events, child } = crew();
  const result = watch(child, vi.fn(), vi.fn());
  events.emit('error', new Error('EAGAIN'));
  expect(await result).toEqual({ code: null, signal: null, clean: null });
  expect(vi.getTimerCount()).toBe(0);
});
it.each([0, 130])('keeps ended code %s when ten silent minutes require killing the process', async clean => {
  vi.useFakeTimers();
  const { events, child, kill } = crew();
  const result = watch(child, vi.fn(), vi.fn());
  events.emit('message', { type: 'ended', code: clean });
  await vi.advanceTimersByTimeAsync(599_999);
  expect(kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
  expect(await result).toEqual({ code: null, signal: 'SIGKILL', clean });
});
it('counts its own ticks, resets on alive during long work and ignores wall-clock jumps', async () => {
  vi.useFakeTimers();
  const { events, child, kill } = crew(), hung = vi.fn();
  const result = watch(child, vi.fn(), hung);
  vi.setSystemTime(Date.now() + 86_400_000);
  expect(kill).not.toHaveBeenCalled();
  for (let count = 0; count < 4; count++) {
    await vi.advanceTimersByTimeAsync(570_000);
    events.emit('message', { type: 'alive' });
  }
  expect(kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(599_999);
  expect(kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
  expect(hung).toHaveBeenCalledOnce();
  expect(await result).toEqual({ code: null, signal: 'SIGKILL', clean: null });
});
