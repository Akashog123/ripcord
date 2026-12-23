import { expect, it, vi } from 'vitest';

function hasRef(value: unknown): value is { hasRef(): boolean } {
  return typeof value === 'object' && value !== null && 'hasRef' in value && typeof value.hasRef === 'function';
}

it.skipIf(!process.channel)('keeps the test worker channel referenced after unref and mock restoration', () => {
  const channel = process.channel;
  if (!channel) throw new Error('Missing test worker channel');
  let handle: unknown = channel;
  if (!hasRef(handle)) {
    const key = Object.getOwnPropertySymbols(process).find(symbol => symbol.description === 'kChannelHandle');
    if (key !== undefined) handle = Reflect.get(process, key);
  }
  if (!hasRef(handle)) throw new Error('Test worker IPC handle must expose hasRef');
  vi.restoreAllMocks();
  channel.unref();
  expect(handle.hasRef()).toBe(true);
});
