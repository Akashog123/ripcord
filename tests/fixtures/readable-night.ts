import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runShift } from '../../src/pipeline/shift.js';
import { nightWorld } from './night-world.js';

export async function readableNight(root: string): Promise<string> {
  const world = await nightWorld(root, { durationHours: 1 / 3,
    scenarios: ['ready', 'unwitnessed', 'tangled', 'brings_back', 'gave_up', 'not_checked', 'ready'], controls: [6],
    onStep: () => { world.advance(1000); } });
  const list = world.tools.changes.listChanges;
  world.tools.changes.listChanges = async input => ({ ...await list(input), excluded: { title: 21, 'no-source': 12, limit: 4 } });
  try {
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    assert.equal(result.stopped, 'time');
    assert.equal(result.items.length, 7);
    assert.equal(world.durable.ledger.events().some(event => ['crashed', 'poisoned', 'shift-error'].includes(event.kind)), false);
    return await readFile(join(root, 'shift.log'), 'utf8');
  } finally { await world.close(); }
}
