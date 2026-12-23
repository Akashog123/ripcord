import { expect, it, vi } from 'vitest';
import { Verdict, Unavailable } from '../src/durable/index.js';
import { probe } from '../src/pipeline/probe.js';
import { keptName } from '../src/pipeline/names.js';
import { execute, noFolders, step, withWorld } from './fixtures/pipeline-world.js';
import { source } from './fixtures/repo.js';

it('keeps a real Git undo, adopts it after a crash and measures the witness', async () => {
  await withWorld(async world => {
    const { context, tools } = world;
    const steps = probe(context);
    const results = await execute(steps);
    expect(results.revert).toMatchObject({ state: 'clean' });
    expect(results.witness).toMatchObject({ verdict: 'exact', noticedCount: 1, same: 1, noticed: [{ file: 'test/a.mjs', name: 'notices feature' }] });
    const kept = await tools.hub.kept(keptName(context.shift.id, context.change.commit, 'git-undo'));
    expect(kept).toBeTypeOf('string');
    expect(await step(steps, 'revert').reconcile?.({})).toEqual(results.revert);
    expect(await tools.hub.git.run(['show', '-s', '--format=%an <%ae>', kept ?? ''])).toBe('Ripcord <ripcord@ripcord.invalid>\n');
    await noFolders(world);
  });
}, 90_000);

it('records actual source conflicts and does not run a witness', async () => {
  await withWorld(async world => {
    const later = await world.repo.commit('independent edit', { 'src/a.mjs': source(3) });
    const runWitness = vi.spyOn(world.tools.suite, 'runWitness');
    const context = { ...world.context, base: later };
    const results = await execute(probe(context));
    expect(results.revert).toEqual({ state: 'conflict', conflicts: { source: ['src/a.mjs'], tests: [], other: [] }, documents: [], commit: null });
    expect(results.witness).toBeNull();
    expect(runWitness).not.toHaveBeenCalled();
    expect(await step(probe(context), 'revert').reconcile?.({})).toBeUndefined();
    await noFolders(world);
  });
}, 90_000);

it('accepts an explained source-only conflict after tracing it', async () => {
  await withWorld(async world => {
    const base = await world.repo.commit('tests already undone and independent source edit', { 'src/a.mjs': source(3),
      'test/a.mjs': await world.tools.changes.readVersion(world.repo.hub, world.context.change.parent, 'test/a.mjs') });
    const run = vi.spyOn(world.tools.hub.git, 'run');
    const results = await execute(probe({ ...world.context, base }));
    expect(results.revert).toEqual({ state: 'conflict', conflicts: { source: ['src/a.mjs'], tests: [], other: [] }, documents: [], commit: null });
    expect(results.witness).toBeNull();
    expect(run.mock.calls.some(([args]) => args.includes('--ancestry-path'))).toBe(true);
    await noFolders(world);
  });
}, 90_000);

it('records a change that is already gone and skips the witness', async () => {
  await withWorld(async world => {
    const base = await world.repo.commit('already undone', { 'src/a.mjs': source(1),
      'test/a.mjs': await world.tools.changes.readVersion(world.repo.hub, world.context.change.parent, 'test/a.mjs') });
    expect((await execute(probe({ ...world.context, base }))).revert).toMatchObject({ state: 'gone', commit: null });
    await noFolders(world);
  });
}, 90_000);

it('closes its folder on a Git error and propagates service outages unchanged', async () => {
  await withWorld(async world => {
    world.tools.gitUndo = vi.fn().mockRejectedValue(new Unavailable('offline', 1234));
    await expect(step(probe(world.context), 'revert').run({})).rejects.toMatchObject({ retryAfterMs: 1234 });
    await noFolders(world);
  });
}, 90_000);

it('rejects a snapshot which hides a file of the change and stores evidence', async () => {
  await withWorld(async world => {
    const snapshot = world.tools.hub.snapshot.bind(world.tools.hub);
    vi.spyOn(world.tools.hub, 'snapshot').mockImplementation(async (...args) => ({ ...await snapshot(...args), ignored: ['src/a.mjs'] }));
    const operation = step(probe(world.context), 'revert').run({});
    await expect(operation).rejects.toBeInstanceOf(Verdict);
    await noFolders(world);
  });
}, 90_000);

it('treats an incomplete ignored-file list as a verdict even when the returned list is empty', async () => {
  await withWorld(async world => {
    const snapshot = world.tools.hub.snapshot.bind(world.tools.hub);
    vi.spyOn(world.tools.hub, 'snapshot').mockImplementation(async (...args) => ({ ...await snapshot(...args), ignored: [], ignoredComplete: false }));
    await expect(step(probe(world.context), 'revert').run({})).rejects.toMatchObject({ evidence: { reason: 'Git could not list all ignored files' } });
    await noFolders(world);
  });
}, 90_000);

it('refuses a witness when final changes source, before running tests', async () => {
  await withWorld(async world => {
    const final = await world.repo.commit('source mismatch', { 'src/a.mjs': source(8) });
    await expect(world.tools.suite.runWitness({ hub: world.repo.hub, base: world.context.base, candidate: world.context.base,
      final, change: world.context.change, root: world.context.prepared.root, target: world.tools.target, baseline: world.context.baseline }))
      .rejects.toMatchObject({ evidence: { reason: 'Candidate and final differ outside the change test files', files: ['src/a.mjs'] } });
    await noFolders(world);
  });
}, 90_000);
