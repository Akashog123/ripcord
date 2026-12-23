import { expect, it, vi } from 'vitest';
import { join, resolve } from 'node:path';
import { runTirion } from '../src/tirion/runner.js';
import { write } from '../src/pipeline/write.js';
import { keptName } from '../src/pipeline/names.js';
import { stepResultText } from '../src/pipeline/step-text.js';
import { execute, noFolders, step, verdictOf, withWorld } from './fixtures/pipeline-world.js';
import { source } from './fixtures/repo.js';

it('does not credit Tirion for Git edits left by a real modify/delete conflict', async () => {
  await withWorld(async world => {
    const feature = await world.repo.commit('Feature in two files', { 'src/a.mjs': source(2), 'src/b.mjs': source(2) }, [world.repo.initial]);
    world.context.change = await world.repo.change(feature);
    world.context.base = await world.repo.commit('Later deletion', { 'src/a.mjs': null });
    world.state.edit = () => Promise.resolve();
    const steps = write(world.context);
    const plan = await step(steps, 'plan').run({});
    expect(plan).toMatchObject({ conflicts: ['src/a.mjs'] });
    expect(await verdictOf(step(steps, 'rewrite').run({ plan }))).toMatchObject({ reason: 'Tirion changed nothing' });
    expect(world.state.calls).toBe(1);
    expect(await world.tools.hub.kept(keptName(world.context.shift.id, feature, 'candidate', 1))).toBeUndefined();
    await noFolders(world);
  });
}, 90_000);

it('does not save or adopt an aborted half edit when the runner returns failed', async () => {
  await withWorld(async world => {
    const controller = new AbortController();
    world.context.signal = controller.signal;
    const run = world.tools.tirion;
    world.tools.tirion = async options => {
      const result = await run(options);
      controller.abort(new Error('Ctrl+C'));
      return { ...result, kind: 'failed' };
    };
    const steps = write(world.context);
    await expect(execute(steps)).rejects.toThrow('Ctrl+C');
    expect(await step(steps, 'rewrite').reconcile?.({})).toBeUndefined();
    expect(await world.tools.hub.kept(keptName(world.context.shift.id, world.context.change.commit, 'candidate', 1))).toBeUndefined();
    await noFolders(world);
  });
}, 90_000);

it.each(['candidate', 'final'] as const)('recovers a %s receipt when killed before keeping its ref', async kind => {
  await withWorld(async world => {
    const keep = world.tools.hub.keep.bind(world.tools.hub);
    const mocked = vi.spyOn(world.tools.hub, 'keep').mockImplementation(async (name, commit) => {
      if (name.includes(`-${kind}-`)) throw new Error('Killed before keep');
      await keep(name, commit);
    });
    const steps = write(world.context);
    await expect(execute(steps)).rejects.toThrow('Killed before keep');
    const calls = world.state.calls;
    mocked.mockRestore();
    const saved = await step(steps, kind === 'candidate' ? 'rewrite' : 'tests').reconcile?.({});
    expect(saved).toMatchObject({ commit: await world.tools.hub.kept(keptName(world.context.shift.id, world.context.change.commit, kind, 1)) });
    expect(world.state.calls).toBe(calls);
    await noFolders(world);
  });
}, 90_000);

it.each(['no session', 'no work'] as const)('postpones a runner that cannot work: %s', async failure => {
  await withWorld(async world => {
    const run = world.tools.tirion;
    world.tools.tirion = async options => {
      const result = await run(options);
      return { ...result, kind: 'failed', sessionId: failure === 'no session' ? '' : result.sessionId,
        toolCalls: [], finalText: failure === 'no session' ? 'HTTP 401 fixture-secret' : '' };
    };
    world.tools.redact = text => text.replaceAll('fixture-secret', '[redacted]');
    const result = await world.tools.durable.runSteps({ item: world.context.item.key, epoch: 'write-1', steps: write(world.context) });
    expect(result).toMatchObject({ status: 'unavailable', step: 'rewrite' });
    if (result.status !== 'unavailable') throw new Error('Expected an unavailable run');
    expect(result.evidence).not.toContain('fixture-secret');
    expect(world.tools.durable.ledger.startsOf(world.context.item.key, 'write-1', 'rewrite')).toBe(0);
    await noFolders(world);
  });
}, 90_000);

it.each(['timeout', 'idle', 'failed'] as const)('records a usable edit as an attempt ended by %s', async kind => {
  await withWorld(async world => {
    world.state.kind = kind;
    const result = await execute(write(world.context));
    expect(result.rewrite).toMatchObject({ kind });
    expect(stepResultText('rewrite', result.rewrite)).toContain(`Tirion ended as ${kind}`);
    await noFolders(world);
  });
}, 90_000);

it('releases an unknown-price outage instead of spending the reservation', async () => {
  await withWorld(async world => {
    world.tools.tirion = options => runTirion({ ...options, command: process.execPath,
      commandArgs: [resolve('tests/fixtures/tools-tirion.mjs'), 'unpriced-empty'], stateRoot: join(world.repo.root, 'runner') });
    await expect(execute(write(world.context))).rejects.toThrow('The model server is overloaded');
    expect(world.tools.durable.ledger.reservations(world.context.item.key, '').map(row => row.settled)).toEqual([0]);
    expect(world.tools.durable.ledger.events(0, { kind: 'cost-unknown' })).toHaveLength(0);
  });
}, 90_000);
