import { expect, it } from 'vitest';
import { runShift } from '../src/pipeline/shift.js';
import { collectFacts } from '../src/report/collect.js';
import { renderHtml, renderMarkdown } from '../src/report/render.js';
import { nightWorld } from './fixtures/night-world.js';
import { temporary } from './helpers.js';

it('counts every interrupted reservation in both reports once across two resumed shifts', async () => {
  const root = await temporary();
  const first = await nightWorld(root);
  let itemKey = '';
  try {
    const item = await first.addItem();
    itemKey = item.key;
    for (const [id, source, capMicros] of [['crew-cut-off', 'omega', 30], ['tirion-cut-off', 'tirion', 70]] as const) {
      first.durable.ledger.reserve({ id, item: item.key, source, capMicros, budgetMicros: 1000 });
    }
  } finally { await first.close(); }
  for (let restart = 0; restart < 2; restart++) {
    const resumed = await nightWorld(root);
    try {
      const controller = new AbortController();
      const result = await runShift({ ...resumed.tools, tools: resumed.tools, steps: resumed.steps,
        resumeShiftId: 'night', signal: controller.signal, releaseLock: false,
        onShift: () => { controller.abort(new Error('Stop after resuming')); } });
      expect(result.stopped).toBe('interrupted');
      const ledger = resumed.durable.ledger;
      const events = ledger.events(0, { kind: 'cost-unknown' });
      expect(events).toHaveLength(2);
      expect(events.map(event => event.data)).toEqual([{ reservation: 'crew-cut-off' }, { reservation: 'tirion-cut-off' }]);
      for (const event of events) {
        expect(event.item).toBe(itemKey);
        expect(event.message).toBe('This run was cut off before it reported its cost.');
      }
      expect(ledger.spentMicros('night')).toBe(100);
      expect(ledger.reservations(itemKey, '').map(row => row.settled)).toEqual([30, 70]);
      const facts = await collectFacts({ ...resumed.durable, evidence: resumed.tools.evidence,
        git: resumed.tools.hub.git, shift: 'night' });
      expect(facts.spend).toMatchObject({ omegaMicros: 30, tirionMicros: 70, reservedMicros: 0, unknownCalls: 2 });
      for (const render of [renderHtml, renderMarkdown]) {
        const output = render(facts);
        expect(output).toContain('2 runs reported no cost and count with an upper estimate each.');
        expect(output).toContain('2 calls had no known price and count with an upper estimate each');
      }
    } finally { await resumed.close(); }
  }
});
