import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Unavailable } from '../src/durable/index.js';
import { undoChange } from '../src/pipeline/change.js';
import { editWithTirion } from '../src/pipeline/tirion-step.js';
import { evidenceName, json } from '../src/pipeline/state.js';
import { collectFacts } from '../src/report/collect.js';
import { renderHtml, renderMarkdown } from '../src/report/render.js';
import { runTirion } from '../src/tirion/runner.js';
import { withWorld } from './fixtures/pipeline-world.js';
import { source, withFolder } from './fixtures/repo.js';

it('closes resumed unfinished work without wrapping its reason twice', async () => {
  await withWorld(async world => {
    const { context, tools } = world;
    const ledger = tools.durable.ledger;
    const baseline = await tools.evidence.write(evidenceName(context.shift.id, 'survey', 'baseline'), json(context.baseline));
    ledger.updateItem(context.item.key, { payload: json({ change: context.change, base: context.base, baseline }) });
    const finished = tools.tirion;
    for (const succeeds of [false, true, false, false]) {
      tools.tirion = options => succeeds ? finished(options) : Promise.reject(new Unavailable('Provider error'));
      await withFolder(world.repo, context.base, async folder => {
        const run = editWithTirion(context, folder, 'Undo', ['src/a.mjs'], 'rewrite', context.base);
        if (succeeds) expect((await run).kind).toBe('finished');
        else await expect(run).rejects.toThrow('Provider error');
      });
    }
    expect(ledger.events(0, { item: context.item.key, kind: 'tirion-unfinished' })).toHaveLength(3);
    const result = await undoChange({ item: ledger.requireItem(context.item.key), tools, canary: 'rejected' });
    expect(result.status).toBe('closed');
    expect(result.decision).toMatchObject({ outcome: 'not_checked',
      sentence: 'Tirion broke off 3 times on this change: Provider error' });
    expect(world.state.calls).toBe(1);
  }, repo => repo.commit('later source change', { 'src/a.mjs': source(3) }));
}, 90_000);

it.each(['unpriced-text', 'unpriced-tool', 'unpriced-result-text', 'unpriced-result-tool'])('bounds real provider failures with unknown cost after %s', async mode => {
  await withWorld(async world => {
    const { context, tools } = world;
    const ledger = tools.durable.ledger;
    const baseline = await tools.evidence.write(evidenceName(context.shift.id, 'survey', 'baseline'), json(context.baseline));
    ledger.updateItem(context.item.key, { payload: json({ change: context.change, base: context.base, baseline }) });
    const run = vi.fn<typeof runTirion>(options => runTirion({ ...options, command: process.execPath,
      commandArgs: [resolve('tests/fixtures/tools-tirion.mjs'), mode], stateRoot: join(world.repo.root, 'runner') }));
    tools.tirion = run;
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (ledger.requireItem(context.item.key).closed !== null) continue;
      const result = await undoChange({ item: ledger.requireItem(context.item.key), tools, canary: 'rejected' });
      expect(result.status).toBe(attempt === 3 ? 'closed' : 'postponed');
    }
    expect(run).toHaveBeenCalledTimes(3);
    const closed = ledger.requireItem(context.item.key);
    expect(closed.outcome).toBe('not_checked');
    expect(closed.reason).toContain('Tirion broke off 3 times on this change');
    const held = ledger.reservations(context.item.key, '').filter(row => row.settled !== null && row.settled > 0);
    expect(held).toHaveLength(3);
    for (const row of held) {
      expect(row.reserved).toBeGreaterThan(0);
      expect(row.settled).toBe(row.reserved);
    }
    expect(ledger.events(0, { kind: 'tirion-unfinished' })).toHaveLength(3);
    expect(ledger.events(0, { kind: 'cost-unknown' })).toHaveLength(3);
    const facts = await collectFacts({ ...tools.durable, evidence: tools.evidence, git: tools.hub.git, shift: context.shift.id });
    const total = held.reduce((sum, row) => sum + row.reserved, 0);
    expect(facts.spend).toMatchObject({ tirionMicros: total, reservedMicros: 0, unknownCalls: 3 });
    expect(ledger.spentMicros(context.shift.id)).toBe(total);
    const report = renderMarkdown(facts);
    expect(report).toContain(`$${(total / 1_000_000).toFixed(2)} estimated`);
    expect(report).toContain('3 calls had no known price and count with an upper estimate each');
    for (const render of [renderHtml, renderMarkdown]) {
      expect(render(facts)).toContain('3 runs reported no cost and count with an upper estimate each.');
    }
  });
}, 90_000);
