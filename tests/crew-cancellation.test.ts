import { setImmediate } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelRequest } from '@future-agi/omega-core';
import { functionModel } from '@future-agi/omega-core/testing';
import { Unavailable } from '../src/durable/errors.js';
import type { Crew, CrewRunOptions } from '../src/crew/types.js';
import { change, crewWith, free, inspectionInput, planInput } from './fixtures/crew-data.js';

type Invoke = (crew: Crew, options: CrewRunOptions) => Promise<unknown>;
const roles: [string, number, Invoke][] = [
  ['planner', 5, (crew, options) => crew.planUndo(planInput, options)],
  ['inspector', 5, (crew, options) => crew.inspectUndo(inspectionInput, options)],
  ['ranking', 4, (crew, options) => crew.rankChanges([change()], options)],
  ['scribe', 2, (crew, options) => crew.writeHeadline({ counts: { ready: 1 }, names: [], hours: 8, restarts: 0 }, options)],
];

async function pendingCrew() {
  const started = Promise.withResolvers<ModelRequest>();
  const answer = Promise.withResolvers<string>();
  const provider = functionModel({ id: 'test', ...free, respond(request) {
    started.resolve(request);
    return answer.promise;
  } });
  return { crew: await crewWith(provider), provider, started: started.promise, answer };
}

afterEach(() => { vi.useRealTimers(); });

describe('Crew cancellation and deadlines', () => {
  it.each(roles)('bounds a never-settling %s provider to %i minutes', async (role, minutes, invoke) => {
    const pending = await pendingCrew();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let finished = false;
    const result = invoke(pending.crew, {}).finally(() => { finished = true; });
    const message = `The model did not answer in ${String(minutes)} min`;
    const assertion = role === 'ranking' || role === 'scribe'
      ? expect(result).resolves.toMatchObject({ source: role === 'ranking' ? 'newest first' : 'template', reason: message })
      : expect(result).rejects.toMatchObject({ name: 'Unavailable', message });
    const request = await pending.started;
    await vi.advanceTimersByTimeAsync(minutes * 60_000 - 1);
    expect(finished).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    expect(request.signal?.aborted).toBe(true);
    expect(request.signal?.reason).toBeInstanceOf(Unavailable);
    expect(pending.provider.calls).toBe(1);
    expect(pending.crew.spent().unknownCalls).toBe(1);
    expect(pending.crew.spentMicros()).toBeGreaterThan(0);
  });

  it.each(roles)('preserves the caller abort reason for %s', async (_role, _minutes, invoke) => {
    const pending = await pendingCrew();
    const controller = new AbortController();
    const reason = new Error('The shift was stopped by its caller');
    const assertion = expect(invoke(pending.crew, { signal: controller.signal })).rejects.toBe(reason);
    const request = await pending.started;
    controller.abort(reason);
    await assertion;
    expect(request.signal?.reason).toBe(reason);
    expect(pending.provider.calls).toBe(1);
  });

  it.each(roles)('does not start a pre-aborted %s call', async (_role, _minutes, invoke) => {
    const pending = await pendingCrew();
    const reason = new Error('Already stopped');
    await expect(invoke(pending.crew, { signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
    expect(pending.provider.calls).toBe(0);
    expect(pending.crew.spent()).toEqual({ microDollars: 0, unknownCalls: 0 });
  });

  it.each(['caller stopped', 17, { reason: 'shift closed' }])('preserves a non-Error abort reason: %j', async reason => {
    const pending = await pendingCrew();
    const controller = new AbortController();
    const assertion = expect(pending.crew.inspectUndo(inspectionInput, { signal: controller.signal })).rejects.toBe(reason);
    await pending.started;
    controller.abort(reason);
    await assertion;
  });

  it('ignores a late answer after cancellation and keeps its budget reservation', async () => {
    const pending = await pendingCrew();
    const controller = new AbortController();
    const reason = new Error('Shift closed');
    const assertion = expect(pending.crew.inspectUndo(inspectionInput, { signal: controller.signal })).rejects.toBe(reason);
    await pending.started;
    controller.abort(reason);
    await assertion;
    const reserved = pending.crew.spentMicros();
    pending.answer.resolve(JSON.stringify({ verdict: 'no_objection' }));
    await setImmediate();
    expect(pending.crew.spent()).toEqual({ microDollars: 0, unknownCalls: 1 });
    expect(pending.crew.spentMicros()).toBe(reserved);
    expect(pending.provider.calls).toBe(1);
  });
});
