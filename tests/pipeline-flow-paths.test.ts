import { expect, it, vi } from 'vitest';
import { probe } from '../src/pipeline/probe.js';
import { write } from '../src/pipeline/write.js';
import { prove } from '../src/pipeline/prove.js';
import { execute, noticingTest, testBase, withWorld, written, step } from './fixtures/pipeline-world.js';
import { source, writeUpdates } from './fixtures/repo.js';

it.each(['source', 'test'] as const)('keeps a renamed %s from the probe through the final commit', async kind => {
  const sourceFile = kind === 'source' ? 'src/b.mjs' : 'src/a.mjs';
  const testFile = kind === 'test' ? 'test/b.mjs' : 'test/a.mjs';
  const currentTests = (testBase + noticingTest).replace('../src/a.mjs', kind === 'source' ? '../src/b.mjs' : '../src/a.mjs');
  await withWorld(async world => {
    const probed = await execute(probe(world.context));
    expect(probed.witness).toMatchObject({ noticedCount: 1 });
    world.state.edit = options => writeUpdates(options.folder, { [sourceFile]: source(1) });
    const result = await execute(write(world.context));
    expect(world.state.edits[0]).toEqual([sourceFile]);
    const final = result.tests;
    if (!final || typeof final !== 'object' || Array.isArray(final) || typeof final.commit !== 'string') throw new Error('Missing final');
    expect(await world.tools.changes.readVersion(world.tools.hub, final.commit, sourceFile)).toBe(source(1));
    expect(await world.tools.changes.readVersion(world.tools.hub, final.commit, testFile)).toBe(currentTests.replace(noticingTest, ''));
    expect(await step(prove(world.context, result), 'suite').run({})).toMatchObject({ noticedCount: 1 });
  }, repo => repo.commit('Rename after the change', kind === 'source'
    ? { 'src/a.mjs': null, 'src/b.mjs': source(2), 'test/a.mjs': currentTests }
    : { 'test/a.mjs': null, 'test/b.mjs': currentTests }));
}, 90_000);

it.each(['person', 'older Ripcord'] as const)('checks the owner of an existing branch: %s', async owner => {
  await withWorld(async world => {
    const input = await written(world);
    world.state.head = await world.repo.commit(owner === 'person' ? 'Existing branch'
      : `Older night\n\nRipcord-Change: ${world.context.change.commit}`, { 'note.txt': owner });
    const push = vi.spyOn(world.tools.github, 'pushBranch');
    const operation = step(prove(world.context, input), 'publish').run({ suite: { noticed: [], noticedCount: 0 } });
    if (owner === 'person') {
      await expect(operation).rejects.toThrow(`Not checked: a person pushed to ripcord/undo-${world.context.change.commit.slice(0, 10)}.`);
      expect(push).not.toHaveBeenCalled();
    } else { await operation; expect(push).toHaveBeenCalledOnce(); }
  });
}, 90_000);
