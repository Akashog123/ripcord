import { expect, it } from 'vitest';
import { advisoryHistory, advisoryHistoryEvent, knownAdvisoryIds } from '../src/changes/advisory-history.js';
import { survey } from '../src/pipeline/survey.js';
import { temporary } from './helpers.js';
import { advisory } from './fixtures/advisories.js';
import { nightWorld } from './fixtures/night-world.js';

function rememberAdvisories(...args: Parameters<typeof advisoryHistoryEvent>): void {
  const event = advisoryHistoryEvent(...args);
  if (event) args[0].appendEvent(event);
}

it('distinguishes an old night from a known empty list and persists ids over restarts', async () => {
  const root = await temporary();
  const first = await nightWorld(root);
  try {
    await first.addItem();
    const ledger = first.durable.ledger;
    expect(knownAdvisoryIds(ledger, 'night')).toBeNull();
    expect(advisoryHistory(ledger, 'night')).toEqual({ ids: null, unchecked: [], started: ledger.requireShift('night').started });
    rememberAdvisories(ledger, 'night', []);
    expect(knownAdvisoryIds(ledger, 'night')).toEqual([]);
    rememberAdvisories(ledger, 'night', [advisory(), advisory()]);
    rememberAdvisories(ledger, 'night', [advisory(2)]);
    rememberAdvisories(ledger, 'night', []);
    rememberAdvisories(ledger, 'night', [advisory(2)]);
    expect(ledger.events(0, { shift: 'night', kind: 'advisories-known' })).toHaveLength(3);
  } finally { await first.close(); }
  const resumed = await nightWorld(root);
  try {
    expect(knownAdvisoryIds(resumed.durable.ledger, 'night')).toEqual([advisory().ghsa_id, advisory(2).ghsa_id]);
  } finally { await resumed.close(); }
});

it('keeps unchecked ids for the whole shift without mixing in other nights', async () => {
  const world = await nightWorld(await temporary());
  try {
    await world.addItem();
    const ledger = world.durable.ledger;
    ledger.startShift({ id: 'other', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date('2030-01-02T00:00:00Z') });
    for (const shift of ['night', 'night', 'other']) ledger.appendEvent({ shift, kind: 'advisory-unchecked', level: 'WARN',
      message: 'Could not compare', data: { id: shift === 'night' ? advisory().ghsa_id : advisory(2).ghsa_id } });
    expect(advisoryHistory(ledger, 'night').unchecked).toEqual([advisory().ghsa_id]);
    expect(advisoryHistory(ledger, 'other').unchecked).toEqual([advisory(2).ghsa_id]);
  } finally { await world.close(); }
});

it('stores every fetched id even when an advisory is too old for crew comparison', async () => {
  const world = await nightWorld(await temporary());
  try {
    await world.addItem();
    const ledger = world.durable.ledger;
    const entries = [advisory(), advisory(2, { published_at: '2020-01-01T00:00:00Z' })];
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    await survey(world.tools, ledger.requireShift('night'));
    expect(knownAdvisoryIds(ledger, 'night')).toEqual(entries.map(entry => entry.ghsa_id));
    await survey(world.tools, ledger.requireShift('night'));
    expect(ledger.events(0, { shift: 'night', kind: 'advisories-known' })).toHaveLength(1);
  } finally { await world.close(); }
});
