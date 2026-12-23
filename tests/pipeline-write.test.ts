import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { Unavailable } from '../src/durable/index.js';
import { write } from '../src/pipeline/write.js';
import { keptName } from '../src/pipeline/names.js';
import { testBase, noticingTest, execute, noFolders, step, withWorld, verdictOf } from './fixtures/pipeline-world.js';
import { source, writeUpdates } from './fixtures/repo.js';

it('writes candidate and final commits with real test undo and design trailers', async () => {
  await withWorld(async world => {
    const tirion = vi.spyOn(world.tools, 'tirion');
    const results = await execute(write(world.context));
    const reservation = world.tools.durable.ledger.reservations(world.context.item.key, `${world.context.item.key}/write-1/rewrite/`)[0];
    expect(tirion).toHaveBeenCalledWith(expect.objectContaining({ maxMicros: reservation?.reserved }));
    expect(results.rewrite).toMatchObject({ words: 'Removed the feature. Kept the old test.', sessionId: 'sess_aabbcc', toolCalls: 1, refused: 0, micros: 17 });
    const final = await world.tools.hub.kept(keptName(world.context.shift.id, world.context.change.commit, 'final', 1));
    expect(final).toBeTypeOf('string');
    const message = await world.tools.hub.git.run(['show', '-s', '--format=%B', final ?? '']);
    expect(message).toContain(`Ripcord-Change: ${world.context.change.commit}`);
    expect(message).toContain(`Ripcord-Base: ${world.context.base}`);
    expect(message).toContain('Ripcord-Attempt: 1\nTirion-Session: sess_aabbcc');
    expect(world.state.task[0]).not.toMatch(/git-undo|Git could|reverse patch/iu);
    expect(world.tools.durable.ledger.spentMicros(world.context.shift.id)).toBe(17);
    expect(world.tools.durable.ledger.events().filter(event => event.kind === 'tirion-start')).toMatchObject([
      { message: `${world.context.change.pr === null ? world.context.change.commit.slice(0, 10) : '#' + String(world.context.change.pr)} attempt 1: writes the rollback.`, data: { word: 'TIRION' } },
    ]);
    await noFolders(world);
  });
}, 90_000);

it.each(['candidate', 'final'] as const)('adopts %s after work was done but before the journal saved it', async kind => {
  await withWorld(async world => {
    const keep = world.tools.hub.keep.bind(world.tools.hub);
    vi.spyOn(world.tools.hub, 'keep').mockImplementation(async (name, commit) => {
      await keep(name, commit);
      if (name.includes(`-${kind}-`)) throw new Error('crash after keep');
    });
    const steps = write(world.context);
    await expect(execute(steps)).rejects.toThrow('crash after keep');
    const calls = world.state.calls;
    const saved = await step(steps, kind === 'candidate' ? 'rewrite' : 'tests').reconcile?.({});
    expect(saved).toMatchObject({ commit: await world.tools.hub.kept(keptName(world.context.shift.id, world.context.change.commit, kind, 1)) });
    expect(world.state.calls).toBe(calls);
    await noFolders(world);
  });
}, 90_000);

it('settles an older crashed reservation at its cap before another rewrite', async () => {
  await withWorld(async world => {
    const { ledger } = world.tools.durable;
    const id = `${world.context.item.key}/write-1/rewrite/1`;
    ledger.reserve({ id, item: world.context.item.key, source: 'tirion', capMicros: 91, budgetMicros: 15_000_000 });
    const steps = write(world.context);
    expect(await step(steps, 'rewrite').reconcile?.({})).toBeUndefined();
    expect(ledger.reservations(world.context.item.key, id)[0]).toMatchObject({ settled: 91 });
    await execute(steps);
    expect(ledger.spentMicros(world.context.shift.id)).toBe(108);
    await noFolders(world);
  });
}, 90_000);

it.each(['open', 'settled'] as const)('distinguishes an %s reservation from money already spent before Tirion starts', async state => {
  await withWorld(async world => {
    const { ledger } = world.tools.durable;
    const steps = write(world.context);
    const plan = await step(steps, 'plan').run({});
    const other = ledger.addItem({ shift: world.context.shift.id, name: 'other', title: 'Other work', payload: null });
    const budget = world.tools.config.maxUsdBudget * 1_000_000;
    ledger.reserve({ id: 'other-work', item: other.key, source: 'tirion', capMicros: budget, budgetMicros: budget });
    if (state === 'settled') ledger.settle('other-work', budget);
    const operation = step(steps, 'rewrite').run({ plan });
    if (state === 'open') await expect(operation).rejects.toMatchObject({ name: 'Unavailable', message: 'Other work has reserved the rest of the budget', retryAfterMs: 60000 });
    else await expect(operation).rejects.toMatchObject({ name: 'BudgetExceeded', message: 'The budget for this night is used up' });
    expect(world.state.calls).toBe(0);
    await noFolders(world);
  });
}, 90_000);

it('holds the cap for a completed Tirion run with work but no reported cost', async () => {
  await withWorld(async world => {
    world.state.micros = null;
    const ledger = world.tools.durable.ledger;
    const settle = ledger.settle.bind(ledger);
    const settlement = vi.spyOn(ledger, 'settle').mockImplementation((id, micros) => {
      expect(ledger.events(0, { item: world.context.item.key, kind: 'cost-unknown' }).map(event => event.data))
        .toContainEqual({ reservation: id, costKnown: false });
      expect(ledger.reservations(world.context.item.key, id)[0]?.settled).toBeNull();
      settle(id, micros);
    });
    await execute(write(world.context));
    expect(settlement).toHaveBeenCalledOnce();
    const reservations = world.tools.durable.ledger.reservations(world.context.item.key, `${world.context.item.key}/write-1/rewrite/`);
    expect(reservations).toHaveLength(1);
    expect(reservations[0]?.settled).toBe(reservations[0]?.reserved);
    expect(world.tools.durable.ledger.events(0, { item: world.context.item.key, kind: 'cost-unknown' })).toHaveLength(1);
    expect(reservations[0]?.reserved).toBeGreaterThan(0);
    await noFolders(world);
  });
}, 90_000);

it.each([
  { name: 'unauthorized file', updates: { 'src/a.mjs': source(1), 'hidden.txt': 'not mentioned' }, reason: 'Files changed without permission' },
  { name: 'conflict markers', updates: { 'src/a.mjs': '<<<<<<< ours\none\n=======\ntwo\n>>>>>>> theirs\n' }, reason: 'Conflict markers remain' },
  { name: 'no change', updates: {}, reason: 'Tirion changed nothing' },
])('finds $name from the snapshot, not the last message', async ({ updates, reason }) => {
  await withWorld(async world => {
    world.state.edit = options => writeUpdates(options.folder, updates);
    const failure = await verdictOf(execute(write(world.context)));
    expect(failure.reason).toBe(reason);
    if (typeof failure.evidence !== 'string') throw new Error('Missing evidence path');
    expect(await world.tools.evidence.read(failure.evidence)).toMatchObject({ reason });
    await noFolders(world);
  });
}, 90_000);

it.each(['refused', 'timeout', 'idle'] as const)('rejects %s without an edit and accepts a usable edit', async kind => {
  await withWorld(async world => {
    world.state.kind = kind;
    world.state.edit = () => Promise.resolve();
    expect(await verdictOf(execute(write(world.context)))).toMatchObject({ reason: 'Tirion changed nothing', facts: { kind } });
    world.state.edit = options => writeUpdates(options.folder, { 'src/a.mjs': source(1) });
    const results = await execute(write(world.context));
    expect(results.rewrite).toMatchObject({ sessionId: 'sess_aabbcc' });
    await noFolders(world);
  });
}, 90_000);

it('does not consume an attempt when the planner is unavailable', async () => {
  await withWorld(async world => {
    world.tools.crew.planUndo = vi.fn().mockRejectedValue(new Unavailable('model down', 7000));
    const result = await world.tools.durable.runSteps({ item: world.context.item.key, epoch: 'write-1', steps: write(world.context) });
    expect(result).toMatchObject({ status: 'unavailable', step: 'plan', retryAfterMs: 7000 });
    expect(world.tools.durable.ledger.startsOf(world.context.item.key, 'write-1', 'plan')).toBe(0);
    expect(world.state.calls).toBe(0);
    await noFolders(world);
  });
}, 90_000);

it('keeps conflicting tests out of rewrite and restricts their repair to the listed files', async () => {
  await withWorld(async world => {
    const planner = vi.spyOn(world.tools.crew, 'planUndo');
    const laterTests = testBase + noticingTest.replace('value, 2', 'value, 3');
    const base = await world.repo.commit('Later source and tests', { 'src/a.mjs': source(3), 'test/a.mjs': laterTests });
    world.context.base = base;
    world.state.edit = async options => {
      if (options.edit.includes('src/a.mjs')) {
        expect(await readFile(join(options.folder, 'src/a.mjs'), 'utf8')).toContain('<<<<<<<');
        expect(await readFile(join(options.folder, 'test/a.mjs'), 'utf8')).toBe(laterTests);
        await writeUpdates(options.folder, { 'src/a.mjs': source(1) });
      } else {
        expect(options.edit).toEqual(['test/a.mjs']);
        expect(options.task).toContain('Test edit permissions:');
        expect(options.task).toContain('"name":"notices feature"');
        expect(await readFile(join(options.folder, 'test/a.mjs'), 'utf8')).toContain('<<<<<<<');
        await writeUpdates(options.folder, { 'hidden.txt': 'not allowed in a test repair' });
      }
    };
    const failure = await verdictOf(execute(write(world.context)));
    expect(failure).toMatchObject({ reason: 'Files changed without permission', facts: { files: ['hidden.txt'] } });
    expect(world.state.calls).toBe(2);
    expect(planner).toHaveBeenCalledWith(expect.objectContaining({ laterCommits: [expect.objectContaining({ commit: base })] }), {});
    await noFolders(world);
  });
}, 90_000);

it.each(['check', 'evidence'] as const)('reuses a paid test edit after its %s fails and the steps restart', async stage => {
  await withWorld(async world => {
    world.context.base = await world.repo.commit('Later test edit', {
      'test/a.mjs': testBase + noticingTest.replace('value, 2', 'value, 3'),
    });
    world.state.edit = options => writeUpdates(options.folder, options.edit.includes('src/a.mjs')
      ? { 'src/a.mjs': source(1) } : { 'test/a.mjs': testBase });
    const steps = write(world.context);
    const plan = await step(steps, 'plan').run({});
    const rewrite = await step(steps, 'rewrite').run({ plan });
    const check = world.tools.checkTests;
    const evidence = world.tools.evidence.write.bind(world.tools.evidence);
    world.tools.checkTests = input => stage === 'check' ? Promise.reject(new Error('EPERM check')) : check(input);
    world.tools.evidence.write = (path, content) => stage === 'evidence' && path.endsWith('/tests-1.json')
      ? Promise.reject(new Error('ENOSPC evidence')) : evidence(path, content);
    await expect(step(steps, 'tests').run({ rewrite })).rejects.toThrow(stage === 'check' ? 'EPERM check' : 'ENOSPC evidence');
    expect(world.state.calls).toBe(2);
    expect(await world.tools.hub.kept(keptName(world.context.shift.id, world.context.change.commit, 'test-edit', 1))).toBeTypeOf('string');
    world.tools.checkTests = check;
    world.tools.evidence.write = evidence;
    await step(write(world.context), 'tests').run({ rewrite });
    expect(world.state.calls).toBe(2);
    await noFolders(world);
  });
}, 90_000);

it('recovers a paid test edit without a kept ref when composition time changes', async () => {
  await withWorld(async world => {
    world.context.base = await world.repo.commit('Later test conflict', {
      'test/a.mjs': testBase + noticingTest.replace('value, 2', 'value, 3'),
    });
    world.state.edit = options => writeUpdates(options.folder, options.edit.includes('src/a.mjs')
      ? { 'src/a.mjs': source(1) } : { 'test/a.mjs': testBase });
    const steps = write(world.context);
    const plan = await step(steps, 'plan').run({});
    const rewrite = await step(steps, 'rewrite').run({ plan });
    const keep = world.tools.hub.keep.bind(world.tools.hub);
    const interrupted = vi.spyOn(world.tools.hub, 'keep').mockImplementation((name, commit) => {
      if (name.includes('-test-edit-')) throw new Error('Killed before keep');
      return keep(name, commit);
    });
    const commits: string[] = [];
    const compose = world.tools.hub.compose.bind(world.tools.hub);
    vi.spyOn(world.tools.hub, 'compose').mockImplementation(async input => {
      const result = await compose(input);
      commits.push(result.commit);
      return result;
    });
    await expect(step(steps, 'tests').run({ rewrite })).rejects.toThrow('Killed before keep');
    expect(await world.tools.hub.kept(keptName(world.context.shift.id, world.context.change.commit, 'test-edit', 1))).toBeUndefined();
    interrupted.mockRestore();
    await delay(1100);
    await step(write(world.context), 'tests').run({ rewrite });
    expect(commits[1]).not.toBe(commits[0]);
    expect(world.state.calls).toBe(2);
    await noFolders(world);
  });
}, 90_000);

it('supplies the first rewrite with at most 300 traced lines and keeps later feedback', async () => {
  await withWorld(async world => {
    const left = Array.from({ length: 305 }, (_, index) => ({ file: 'src/a.mjs', line: index + 1, text: `feature-${String(index)}` }));
    const trace = await world.tools.traceOf({ hub: world.tools.hub, base: world.context.base,
      candidate: world.context.base, change: world.context.change });
    const traced = vi.spyOn(world.tools, 'traceOf').mockResolvedValue({ ...trace, left });
    world.context.feedback = { trace: { left: left.slice(0, 1) } };
    await execute(write(world.context));
    expect(traced).toHaveBeenCalledWith(expect.objectContaining({ base: world.context.base, candidate: world.context.base }));
    expect(world.state.task[0]).toContain(JSON.stringify({ lines: left.slice(0, 300), omitted: 5 }));
    expect(world.state.task[0]).toContain(JSON.stringify(world.context.feedback));
    expect(world.state.task[0]).not.toContain('feature-300');
  });
}, 90_000);

it('reports test validation problems as a verdict with evidence', async () => {
  await withWorld(async world => {
    world.tools.checkTests = vi.fn().mockResolvedValue({ problems: ['test/a.mjs: independent test removed'], added: [] });
    const failure = await verdictOf(execute(write(world.context)));
    expect(failure).toMatchObject({ reason: 'Test edits are not allowed', facts: { problems: ['test/a.mjs: independent test removed'] } });
    await noFolders(world);
  });
}, 90_000);
