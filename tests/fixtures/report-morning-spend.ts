import assert from 'node:assert/strict';
import { collectFacts } from '../../src/report/collect.js';
import { withDirectory } from './repo.js';
import { nightWorld } from './night-world.js';

export async function checkCollectedSpend(): Promise<void> {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const ledger = world.durable.ledger;
      for (const [id, source, cap, actual] of [
        ['priced', 'tirion', 2_000_000, 1_000_000], ['omega', 'omega', 1_000_000, 520_000],
        ['open', 'tirion', 10_200_000, null], ['unknown', 'omega', 300_000, 300_000],
      ] as const) {
        ledger.reserve({ id, item: item.key, source, capMicros: cap, budgetMicros: 30_000_000 });
        if (actual !== null) ledger.settle(id, actual);
      }
      for (let index = 0; index < 2; index++) ledger.appendEvent({ shift: 'night', item: item.key,
        kind: 'cost-unknown', level: 'WARN', message: 'Call ended without a price.', data: { reservation: 'unknown', costKnown: false } });
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      assert.equal(facts.spend.tirionMicros, 1_000_000);
      assert.equal(facts.spend.omegaMicros, 820_000);
      assert.equal(facts.spend.reservedMicros, 10_200_000);
      assert.equal(facts.spend.unknownCalls, 1);
      ledger.settle('open', 0);
      const settled = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      assert.equal(settled.spend.reservedMicros, 0);
      assert.equal(settled.spend.tirionMicros, 1_000_000);
    } finally { await world.close(); }
  });
}
