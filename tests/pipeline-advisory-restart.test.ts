import { expect, it } from 'vitest';
import { advisoryHistory, knownAdvisoryIds } from '../src/changes/advisory-history.js';
import { Verdict } from '../src/durable/index.js';
import { compareAdvisories } from '../src/pipeline/advisories.js';
import { json, payload, value } from '../src/pipeline/state.js';
import type { AdvisoryComparison } from '../src/crew/types.js';
import { advisory } from './fixtures/advisories.js';
import { nightWorld } from './fixtures/night-world.js';
import { temporary } from './helpers.js';

it('replays a stored verdict after restart without repeating finished comparisons or losing proof', async () => {
  const root = await temporary();
  const entries = [1, 2, 3].map(index => advisory(index));
  const calls = new Map<string, number>();
  const quote = '+first whole changed line\n' + 'x'.repeat(180);
  const controller = new AbortController();
  const first = await nightWorld(root);
  try {
    const item = await first.addItem();
    const ledger = first.durable.ledger;
    ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
    first.tools.crew.matchAdvisory = entry => {
      calls.set(entry.ghsa_id, (calls.get(entry.ghsa_id) ?? 0) + 1);
      if (entry.ghsa_id === advisory(2).ghsa_id) throw new Verdict('Content refused');
      if (entry.ghsa_id === advisory(3).ghsa_id) {
        controller.abort(new Error('Interrupted'));
        controller.signal.throwIfAborted();
      }
      return Promise.resolve({ matches: [{ name: item.name, quote, why: 'Closes the flaw' }], unchecked: [] });
    };
    await expect(compareAdvisories(first.tools, ledger.requireShift('night'), 'survey', first.changes, entries, controller.signal))
      .rejects.toThrow('Interrupted');
    expect(knownAdvisoryIds(ledger, 'night')).toBeNull();
    expect(ledger.events(0, { kind: 'advisory-match' })).toEqual([]);
  } finally { await first.close(); }
  const resumed = await nightWorld(root);
  try {
    const ledger = resumed.durable.ledger;
    resumed.tools.crew.matchAdvisory = entry => {
      calls.set(entry.ghsa_id, (calls.get(entry.ghsa_id) ?? 0) + 1);
      return Promise.resolve({ matches: [], unchecked: [] });
    };
    await compareAdvisories(resumed.tools, ledger.requireShift('night'), 'survey', resumed.changes, entries);
    expect([...calls.values()]).toEqual([1, 1, 2]);
    expect(advisoryHistory(ledger, 'night').unchecked).toEqual([advisory(2).ghsa_id]);
    const name = resumed.changes[0]?.name ?? '';
    expect(payload(ledger.requireItem(`night/${name}`)).change).toMatchObject({ flaw: advisory().ghsa_id, flawFrom: 'crew' });
    const rows = await resumed.durable.journal.list({ taskId: 'night/advisories-survey', epochId: `advisory-${advisory().ghsa_id}` });
    expect(value<AdvisoryComparison>(rows[0]?.result).matches).toEqual([{ name, quote, why: 'Closes the flaw' }]);
    const proof = ledger.events(0, { kind: 'advisory-match' });
    expect(proof.map(event => event.message)).toEqual([
      `${name} fixed ${advisory().ghsa_id}: "${quote.replaceAll('\n', ' ').slice(0, 160)}"`,
    ]);
    expect(proof[0]?.data).toEqual({ word: 'ADVISORY' });
  } finally { await resumed.close(); }
});

it('can compare an old-format open comparison again in separate advisory epochs', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const ledger = world.durable.ledger;
    ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
    const comparison = ledger.addItem({ shift: 'night', name: 'advisories-survey', title: 'Compare advisories',
      payload: json({ changes: world.changes, advisories: [advisory()] }) });
    await world.durable.runSteps({ item: comparison.key, epoch: 'advisories', steps: [{ id: advisory().ghsa_id, run: () => [] }] });
    let calls = 0;
    world.tools.crew.matchAdvisory = () => {
      calls++;
      return Promise.resolve({ matches: [{ name: item.name, quote: '+whole changed source line', why: 'Closes the flaw' }], unchecked: [] });
    };
    await compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, [advisory()]);
    expect(calls).toBe(1);
    expect(ledger.requireItem(comparison.key).closed).not.toBeNull();
    expect(payload(ledger.requireItem(item.key))).toMatchObject({ advisoriesPending: false, change: { flaw: advisory().ghsa_id } });
  } finally { await world.close(); }
});
