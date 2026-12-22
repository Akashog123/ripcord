import { expect, it, vi } from 'vitest';
import { Workspace } from '../src/target/workspace.js';
import { createTools } from '../src/pipeline/tools.js';
import { Unavailable } from '../src/durable/index.js';
import { waitForTools } from '../src/cli/night-open.js';
import { withRecoveryNight } from './fixtures/pipeline-recovery.js';

it('retries the first clone beyond five network failures until it succeeds', async () => {
  await withRecoveryNight(async world => {
    const workspace = Object.assign(Object.create(Workspace.prototype) as Workspace, world.tools.workspace);
    let calls = 0;
    const open = vi.spyOn(Workspace, 'open').mockImplementation(() => ++calls <= 7
      ? Promise.reject(new Unavailable('Network connection lost')) : Promise.resolve(workspace));
    try {
      const { config, target, durable, github, sonar, crew, lessons, clock, log } = world.tools;
      const tools = await waitForTools(() => createTools(config, target, { durable, github, sonar, crew, lessons, clock, log }),
        new AbortController().signal, vi.fn(), clock.now().getTime() + 7_200_000, clock);
      expect(tools.workspace).toBe(workspace);
      expect(calls).toBe(8);
      expect(world.clock.now().getTime()).toBeGreaterThan(Date.parse('2030-01-01T00:10:00Z'));
    } finally { open.mockRestore(); }
  });
});
it('passes through errors that Hub did not classify as unavailable', async () => {
  const error = new Error('network is a file name, not an outage'), open = vi.fn(() => Promise.reject(error));
  await expect(waitForTools(open, new AbortController().signal, vi.fn(), Date.now() + 1000)).rejects.toBe(error);
  expect(open).toHaveBeenCalledOnce();
});
it('clamps the last wait to the planned end and does not start another clone', async () => {
  await withRecoveryNight(async world => {
    const start = world.clock.now().getTime(), open = vi.fn(() => Promise.reject(new Unavailable('offline')));
    await expect(waitForTools(open, new AbortController().signal, vi.fn(), start + 35_000, world.clock))
      .rejects.toThrow('GitHub was not reachable until the planned end.');
    expect(world.clock.now().getTime()).toBe(start + 35_000);
    expect(open).toHaveBeenCalledTimes(2);
  });
});
it('stops an outage wait on Ctrl+C', async () => {
  const controller = new AbortController(), open = vi.fn(() => Promise.reject(new Unavailable('offline')));
  await expect(waitForTools(open, controller.signal, () => { controller.abort(new Error('stopped')); }, Date.now() + 60_000)).rejects.toThrow('stopped');
  expect(open).toHaveBeenCalledOnce();
});
