import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { statusLines } from '../src/cli/status.js';
import { unfinishedReason, untouchedReason } from '../src/durable/untouched.js';
import { runShift } from '../src/pipeline/shift.js';
import { collectFacts } from '../src/report/collect.js';
import { summarize } from '../src/report/summarize.js';
import { nightWorld } from './fixtures/night-world.js';
import { withDirectory } from './fixtures/repo.js';

it.each([false, true])('groups only untouched changes, including an expired restart: %s', async expired => {
  await withDirectory(async root => {
    const world = await nightWorld(root, { scenarios: ['ready', 'ready', 'ready', 'ready'] });
    try {
      const items = [];
      for (let index = 0; index < 4; index++) {
        const item = await world.addItem('night', index);
        items.push(item);
        await world.durable.runSteps({ item: item.key, epoch: 'probe', steps: [
          { id: 'revert', run: () => ({ state: 'clean', conflicts: { source: [], tests: [], other: [] }, commit: null }) },
        ] });
      }
      const first = items[0];
      if (!first) throw new Error('Missing started change');
      await world.durable.runSteps({ item: first.key, epoch: 'probe', steps: [{ id: 'witness', run: () => null }] });
      if (expired) world.advance(3_600_001);
      await runShift({ ...world.tools, tools: world.tools, steps: world.steps, resumeShiftId: 'night', releaseLock: false,
        onShift: () => { if (!expired) world.advance(3_600_001); } });
      const log = await readFile(join(root, 'shift.log'), 'utf8');
      expect(log.match(/3 changes: the night ended before their turn\. The report lists them\./gu)).toHaveLength(1);
      expect(log).toContain('#100: ' + unfinishedReason);
      expect(log).not.toContain('#101: ' + untouchedReason);
      const outcomes = world.durable.ledger.events(0, { shift: 'night', kind: 'outcome' });
      expect(outcomes).toHaveLength(4);
      expect(world.durable.ledger.events(0, { shift: 'night', kind: 'untouched-summary' })).toMatchObject([
        { data: { count: 3, word: 'SKIPPED' } },
      ]);
      expect(outcomes.filter(event => event.message.includes(untouchedReason))).toHaveLength(3);
      expect(outcomes.filter(event => event.message.includes(unfinishedReason))).toHaveLength(1);
      expect(new Set(outcomes.map(event => event.item))).toEqual(new Set(items.map(item => item.key)));
      const live = statusLines(world.durable.ledger, world.durable.ledger.requireShift('night')).join('\n');
      expect(live).toContain('SKIPPED  3 changes: the night ended before their turn. The report lists them.');
      expect(live).toContain('#100: ' + unfinishedReason);
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      expect(facts.cards.map(card => card.sentence)).toEqual([unfinishedReason, untouchedReason, untouchedReason, untouchedReason]);
      expect(summarize(facts).outcomes.not_checked).toBe(4);
    } finally { await world.close(); }
  });
});
