import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { probe } from '../src/pipeline/probe.js';
import { prove } from '../src/pipeline/prove.js';
import { write } from '../src/pipeline/write.js';
import { collectFacts } from '../src/report/collect.js';
import { json } from '../src/pipeline/state.js';
import { documentCase, errorDocument, errorSource, errorTests } from './fixtures/document-case.js';
import { execute, noFolders, step, verdictOf, withWorld, type World } from './fixtures/pipeline-world.js';
import { writeUpdates } from './fixtures/repo.js';

async function prepare(world: World, later = true): Promise<void> {
  const scenario = await documentCase(world.repo, later);
  Object.assign(world.context, scenario);
  world.context.baseline = await world.tools.suite.measureBaseline({ hub: world.repo.hub, base: scenario.base,
    root: world.context.prepared.root, target: world.tools.target });
}

it('carries Git documents through a conflicting counter repair, witness, source-only trace and card', async () => {
  await withWorld(async world => {
    await prepare(world);
    const { tools, context } = world;
    const undo = await execute(probe(context));
    expect(undo.revert).toMatchObject({ state: 'conflict', documents: ['docs/Errors.md'], conflicts: { tests: ['test/a.mjs'] } });
    world.state.edit = async options => {
      expect(await readFile(join(options.folder, 'docs/Errors.md'), 'utf8')).toBe(errorDocument(false, true));
      if (options.edit.includes('src/a.mjs')) {
        expect(await readFile(join(options.folder, 'src/a.mjs'), 'utf8')).toBe(errorSource(true, true));
        expect(options.task).toContain('Git already took back these documents. Do not edit them:');
        expect(options.edit).not.toContain('docs/Errors.md');
        await writeUpdates(options.folder, { 'src/a.mjs': errorSource(false, true) });
      } else await writeUpdates(options.folder, { 'test/a.mjs': errorTests(96, false) });
    };
    const written = await execute(write(context));
    expect(written.tests).toMatchObject({ recounted: [{ file: 'test/a.mjs', old: 'const expectedErrors = 97;', new: 'const expectedErrors = 96;' }] });
    const trace = vi.spyOn(tools, 'traceOf');
    const proven = await execute(prove(context, written), written);
    expect(proven.suite).toMatchObject({ verdict: 'exact', damage: [], checks: [] });
    expect(proven.trace).toMatchObject({ left: [], dropped: [], added: [] });
    expect(trace).toHaveBeenCalled();
    const baseline = await tools.evidence.write('shift-1/survey/baseline.json', context.baseline);
    tools.durable.ledger.updateItem(context.item.key, { payload: json({ change: context.change, base: context.base, baseline }) });
    await tools.durable.runSteps({ item: context.item.key, epoch: 'write-1', steps: [
      { id: 'rewrite', run: () => written.rewrite ?? null }, { id: 'tests', run: () => written.tests ?? null },
    ] });
    const facts = await collectFacts({ ...tools.durable, evidence: tools.evidence, git: tools.hub.git, shift: context.shift.id });
    expect(facts.pendingCards?.[0]?.kept).toEqual(['CHANGELOG.md']);
    await noFolders(world);
  });
}, 90_000);

it('a conflicting document stays at today in the final commit and the card kept list', async () => {
  await withWorld(async world => {
    await prepare(world, false);
    const today = errorDocument(true, false).replace('ERR_OWN', 'ERR_OWN with later explanation');
    world.context.base = await world.repo.commit('later document conflict', { 'docs/Errors.md': today });
    world.state.edit = options => writeUpdates(options.folder, { 'src/a.mjs': errorSource(false, false) });
    const { context, tools } = world;
    const results = await execute(write(context));
    const baseline = await tools.evidence.write('shift-1/survey/baseline.json', context.baseline);
    tools.durable.ledger.updateItem(context.item.key, { payload: json({ change: context.change, base: context.base, baseline }) });
    await tools.durable.runSteps({ item: context.item.key, epoch: 'write-1', steps: [
      { id: 'rewrite', run: () => results.rewrite ?? null }, { id: 'tests', run: () => results.tests ?? null },
    ] });
    const facts = await collectFacts({ ...tools.durable, evidence: tools.evidence, git: tools.hub.git, shift: context.shift.id });
    const card = facts.pendingCards?.[0];
    expect(card?.kept).toEqual(['CHANGELOG.md', 'docs/Errors.md']);
    expect(await tools.changes.readVersion(tools.hub, card?.final ?? '', 'docs/Errors.md')).toBe(today);
    await noFolders(world);
  });
}, 90_000);

it('probe recovery derives documents from the saved commit and uses them in the witness candidate', async () => {
  await withWorld(async world => {
    await prepare(world, false);
    const steps = probe(world.context);
    const reverted = await step(steps, 'revert').run({});
    const recovered = await step(probe(world.context), 'revert').reconcile?.({});
    expect(recovered).toEqual(reverted);
    expect(recovered).toMatchObject({ documents: ['docs/Errors.md'] });
    const result = await step(steps, 'witness').run({ revert: recovered ?? null });
    expect(result).toMatchObject({ verdict: 'exact', damage: [], checks: [] });
    await noFolders(world);
  });
}, 90_000);

it.each(['document edit', 'nothing'] as const)('does not count prepared documents as Tirion edits: %s', async mode => {
  await withWorld(async world => {
    await prepare(world, false);
    world.state.edit = async options => {
      expect(await readFile(join(options.folder, 'docs/Errors.md'), 'utf8')).toBe(errorDocument(false, false));
      if (mode === 'document edit') await writeUpdates(options.folder, {
        'src/a.mjs': errorSource(false, false), 'docs/Errors.md': 'Tirion wrote this\n',
      });
    };
    expect(await verdictOf(execute(write(world.context)))).toMatchObject(mode === 'document edit'
      ? { reason: 'Files changed without permission', facts: { files: ['docs/Errors.md'] } }
      : { reason: 'Tirion changed nothing' });
    await noFolders(world);
  });
}, 90_000);

it('prepares clean documents again on each attempt even with a source conflict', async () => {
  await withWorld(async world => {
    await prepare(world, false);
    world.context.base = await world.repo.commit('later source conflict', {
      'src/a.mjs': errorSource(true, false).replace('const own = true;', 'const own = Boolean(1);'),
    });
    world.state.edit = async options => {
      expect(options.edit).toEqual(['src/a.mjs']);
      expect(await readFile(join(options.folder, 'src/a.mjs'), 'utf8')).toContain('<<<<<<<');
      expect(await readFile(join(options.folder, 'docs/Errors.md'), 'utf8')).toBe(errorDocument(false, false));
      await writeUpdates(options.folder, { 'src/a.mjs': errorSource(false, false) });
    };
    for (const attempt of [1, 2]) await execute(write({ ...world.context, attempt }));
    expect(world.state.calls).toBe(2);
    await noFolders(world);
  });
}, 90_000);
