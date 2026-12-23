import { expect, it, vi } from 'vitest';
import { advisoryHistory, knownAdvisoryIds } from '../src/changes/advisory-history.js';
import { checkUndoAdvisories } from '../src/cli/undo-advisories.js';
import { BudgetExceeded, Unavailable, Verdict } from '../src/durable/index.js';
import { compareAdvisories } from '../src/pipeline/advisories.js';
import { runShift } from '../src/pipeline/shift.js';
import { collectFacts } from '../src/report/collect.js';
import { renderMarkdown } from '../src/report/render.js';
import { json, payload } from '../src/pipeline/state.js';
import { advisory } from './fixtures/advisories.js';
import { terminal } from './fixtures/cli-world.js';
import { nightWorld } from './fixtures/night-world.js';
import { makeCard } from './fixtures/report-night.js';
import { temporary } from './helpers.js';

const empty = () => ({ matches: [], unchecked: [] });
async function pending(world: Awaited<ReturnType<typeof nightWorld>>, index = 0) {
  const item = await world.addItem('night', index);
  world.durable.ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
  return item;
}

it.each(['error', 'verdict'] as const)('takes changes and ends normally with a permanent advisory %s', async failure => {
  const world = await nightWorld(await temporary(), { durationHours: 1 });
  const entries = [1, 2, 3].map(index => advisory(index));
  const calls: string[] = [];
  try {
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    world.tools.crew.matchAdvisory = entry => {
      calls.push(entry.ghsa_id);
      if (entry.ghsa_id === advisory(2).ghsa_id) throw failure === 'verdict' ? new Verdict('Advisory refused') : new Error('Advisory refused');
      return Promise.resolve(empty());
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.stopped).toBe('time');
    expect(result.items.map(item => item.outcome)).toEqual(['ready']);
    expect(calls.filter(id => id === advisory().ghsa_id)).toHaveLength(1);
    expect(calls.filter(id => id === advisory(3).ghsa_id)).toHaveLength(1);
    expect(calls.filter(id => id === advisory(2).ghsa_id)).toHaveLength(failure === 'verdict' ? 1 : 5);
    expect(advisoryHistory(world.durable.ledger, result.shift.id).unchecked).toEqual([advisory(2).ghsa_id]);
    expect(world.durable.ledger.events(0, { kind: 'advisory-unchecked' })[0]?.message).toContain('Advisory refused');
  } finally { await world.close(); }
});

it('recovers from four plain errors without calling the advisory unchecked', async () => {
  const world = await nightWorld(await temporary());
  try {
    await pending(world);
    let calls = 0;
    world.tools.crew.matchAdvisory = () => {
      if (++calls <= 4) throw new Error('Temporary crew failure');
      return Promise.resolve(empty());
    };
    await compareAdvisories(world.tools, world.durable.ledger.requireShift('night'), 'survey', world.changes, [advisory()]);
    expect(calls).toBe(5);
    expect(advisoryHistory(world.durable.ledger, 'night').unchecked).toEqual([]);
  } finally { await world.close(); }
});

it.each([true, false])('bounds a lasting outage and recovers fully from a ten minute outage: lasting=%s', async lasting => {
  const world = await nightWorld(await temporary(), { durationHours: 1 });
  try {
    const started = world.clock.now().getTime();
    const calls: number[] = [];
    world.tools.github.securityAdvisories = () => Promise.resolve([advisory()]);
    world.tools.crew.matchAdvisory = () => {
      calls.push(world.clock.now().getTime() - started);
      if (lasting || world.clock.now().getTime() < started + 600_000) throw new Unavailable('Model service unavailable');
      return Promise.resolve(empty());
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(result.stopped).toBe('time');
    expect(result.items.map(item => item.outcome)).toEqual(['ready']);
    expect(calls.at(-1)).toBeGreaterThanOrEqual(lasting ? 1_800_000 : 600_000);
    expect(calls.at(-1)).toBeLessThan((lasting ? 35 : 15) * 60_000);
    expect(advisoryHistory(world.durable.ledger, result.shift.id).unchecked).toEqual(lasting ? [advisory().ghsa_id] : []);
  } finally { await world.close(); }
});

it('stops an outage pass after two calls, records nothing unfinished, and retries all pending advisories', async () => {
  const world = await nightWorld(await temporary());
  try {
    await pending(world);
    const entries = [1, 2, 3, 4].map(index => advisory(index));
    const ledger = world.durable.ledger, shift = ledger.requireShift('night');
    const down = vi.fn(() => Promise.reject(new Unavailable('Model service unavailable')));
    world.tools.crew.matchAdvisory = down;
    await expect(compareAdvisories(world.tools, shift, 'survey', world.changes, entries)).rejects.toBeInstanceOf(Unavailable);
    expect(down).toHaveBeenCalledTimes(2);
    expect(knownAdvisoryIds(ledger, 'night')).toBeNull();
    world.advance(600_000);
    const recovered = vi.fn(() => Promise.resolve(empty()));
    world.tools.crew.matchAdvisory = recovered;
    await compareAdvisories(world.tools, shift, 'survey', world.changes, entries);
    expect(recovered).toHaveBeenCalledTimes(4);
    expect(advisoryHistory(ledger, 'night').unchecked).toEqual([]);
    expect(knownAdvisoryIds(ledger, 'night')).toEqual(entries.map(entry => entry.ghsa_id));
  } finally { await world.close(); }
});

it.each([0, 2, 5])('counts only complete comparisons when %s of five advisories are unchecked', async unchecked => {
  const world = await nightWorld(await temporary());
  try {
    await pending(world);
    const entries = [1, 2, 3, 4, 5].map(index => advisory(index));
    world.tools.crew.matchAdvisory = entry => Promise.resolve({ matches: [],
      unchecked: entries.slice(0, unchecked).some(other => other.ghsa_id === entry.ghsa_id) ? ['No answer'] : [] });
    const ledger = world.durable.ledger;
    await compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, entries);
    const missing = unchecked ? `, ${String(unchecked)} could not be compared` : '';
    expect(ledger.events(0, { kind: 'advisories-complete' })[0]?.message).toContain(
      `${String(5 - unchecked)} published advisories compared with 1 change${missing}.`);
  } finally { await world.close(); }
});

it('asks untouched advisories before two that time out on every pass', async () => {
  const world = await nightWorld(await temporary());
  try {
    await pending(world);
    const entries = [1, 2, 3, 4].map(index => advisory(index));
    const calls: string[] = [];
    world.tools.crew.matchAdvisory = entry => {
      calls.push(entry.ghsa_id);
      if (entries.slice(0, 2).some(other => other.ghsa_id === entry.ghsa_id)) throw new Unavailable('Timed out');
      return Promise.resolve(empty());
    };
    const shift = world.durable.ledger.requireShift('night');
    for (let pass = 0; pass < 2; pass++) {
      await expect(compareAdvisories(world.tools, shift, 'survey', world.changes, entries)).rejects.toBeInstanceOf(Unavailable);
      world.advance(60_000);
    }
    expect(calls).toEqual([1, 2, 3, 4, 1, 2].map(index => advisory(index).ghsa_id));
  } finally { await world.close(); }
});

it('gives a late short outage its own thirty minutes after the last finished advisory', async () => {
  const world = await nightWorld(await temporary());
  try {
    await pending(world);
    const entries = [advisory(), advisory(2)];
    world.tools.crew.matchAdvisory = entry => {
      if (entry.ghsa_id === advisory().ghsa_id) { world.advance(31 * 60_000); return Promise.resolve(empty()); }
      throw new Unavailable('Brief outage');
    };
    const ledger = world.durable.ledger, shift = ledger.requireShift('night');
    await expect(compareAdvisories(world.tools, shift, 'survey', world.changes, entries)).rejects.toBeInstanceOf(Unavailable);
    world.advance(60_000);
    await expect(compareAdvisories(world.tools, shift, 'survey', world.changes, entries)).rejects.toBeInstanceOf(Unavailable);
    world.advance(60_000);
    world.tools.crew.matchAdvisory = () => Promise.resolve(empty());
    await compareAdvisories(world.tools, shift, 'survey', world.changes, entries);
    expect(advisoryHistory(ledger, 'night').unchecked).toEqual([]);
  } finally { await world.close(); }
});

it('pauses and retries an old outage after reopening the ledger', async () => {
  const root = await temporary();
  const entries = [advisory(), advisory(2)];
  const first = await nightWorld(root);
  try {
    await pending(first);
    first.tools.crew.matchAdvisory = () => Promise.reject(new Unavailable('Service away'));
    await expect(compareAdvisories(first.tools, first.durable.ledger.requireShift('night'), 'survey', first.changes, entries))
      .rejects.toBeInstanceOf(Unavailable);
  } finally { await first.close(); }
  const resumed = await nightWorld(root);
  try {
    resumed.advance(2 * 60 * 60_000);
    const ledger = resumed.durable.ledger, shift = ledger.requireShift('night');
    resumed.tools.crew.matchAdvisory = () => Promise.reject(new Unavailable('Still away'));
    await expect(compareAdvisories(resumed.tools, shift, 'survey', resumed.changes, entries)).rejects.toBeInstanceOf(Unavailable);
    expect(ledger.requireItem('night/advisories-survey').closed).toBeNull();
    await resumed.clock.sleep(60_000);
    const recovered = vi.fn(() => Promise.resolve(empty()));
    resumed.tools.crew.matchAdvisory = recovered;
    await compareAdvisories(resumed.tools, shift, 'survey', resumed.changes, entries);
    expect(recovered).toHaveBeenCalledTimes(2);
    expect(advisoryHistory(ledger, 'night').unchecked).toEqual([]);
  } finally { await resumed.close(); }
});

it('stops slow comparisons mid-pass and takes a change before minute 125', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 2 });
  try {
    const started = world.clock.now().getTime();
    const entries = Array.from({ length: 30 }, (_, index) => advisory(index + 1));
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    const asked: string[] = [];
    world.tools.crew.matchAdvisory = entry => {
      asked.push(entry.ghsa_id);
      world.advance(4 * 60_000);
      return Promise.resolve(empty());
    };
    const taken: number[] = [];
    const prepare = world.steps.probeSteps;
    world.steps.probeSteps = context => { taken.push(world.clock.now().getTime() - started); return prepare(context); };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, releaseLock: false });
    expect(asked).toEqual(entries.slice(0, 23).map(entry => entry.ghsa_id));
    expect(taken[0]).toBeLessThan(125 * 60_000);
    const open = entries.slice(23).map(entry => entry.ghsa_id);
    expect(advisoryHistory(world.durable.ledger, result.shift.id).unchecked).toEqual(open);
    const report = renderMarkdown(await collectFacts({ ...world.durable, evidence: world.tools.evidence,
      git: world.tools.hub.git, shift: result.shift.id }));
    for (const id of open) expect(report).toContain(id);
    expect(report).toContain('the comparison was stopped after 90 minutes');
  } finally { await world.close(); }
});

it('passes the night budget on instead of recording an unchecked advisory', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await pending(world);
    const ledger = world.durable.ledger;
    world.tools.crew.matchAdvisory = () => Promise.reject(new BudgetExceeded());
    await expect(compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, [advisory()]))
      .rejects.toBeInstanceOf(BudgetExceeded);
    expect(payload(ledger.requireItem(item.key)).advisoriesPending).toBe(true);
    expect(knownAdvisoryIds(ledger, 'night')).toBeNull();
    expect(ledger.events(0, { kind: 'advisory-unchecked' })).toEqual([]);
  } finally { await world.close(); }
});

it.each([false, true])('names new advisories not compared with older changes, with new pending work=%s', async newWork => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready'] });
  try {
    const old = await pending(world);
    const ledger = world.durable.ledger, shift = ledger.requireShift('night');
    const compared: string[][] = [];
    world.tools.crew.matchAdvisory = (_advisory, changes) => {
      compared.push(changes.map(change => change.name));
      return Promise.resolve(empty());
    };
    await compareAdvisories(world.tools, shift, 'survey', world.changes.slice(0, 1), [advisory()]);
    ledger.closeItem(old.key, 'ready', 'Tested rollback.');
    const before = ledger.requireItem(old.key);
    const later = newWork ? await pending(world, 1) : undefined;
    await compareAdvisories(world.tools, shift, 'fetch-1', newWork ? world.changes : world.changes.slice(0, 1), [advisory(), advisory(2)]);
    expect(compared).toEqual(later ? [[old.name], [later.name], [later.name]] : [[old.name]]);
    expect(ledger.requireItem(old.key)).toEqual(before);
    expect(ledger.events(0, { kind: 'advisories-complete' })).toHaveLength(newWork ? 2 : 1);
    expect(ledger.events(0, { kind: 'advisory-unchecked' }).map(event => event.message)).toEqual([
      `${advisory(2).ghsa_id} was published during the night; the changes listed before were not compared with it`,
    ]);
    const io = terminal([old.name], true);
    const services = { advisoryHistory: () => advisoryHistory(ledger, 'night'), publishedAdvisories: () => Promise.resolve([advisory(), advisory(2)]) };
    await expect(checkUndoAdvisories(makeCard(1, 'ready'), true, services, io.output)).rejects.toMatchObject({ exitCode: 3 });
    expect(io.lines).toContain(advisory(2).ghsa_id);
  } finally { await world.close(); }
});

it('does not record a new advisory as known while the second comparison is unfinished', async () => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready'] });
  try {
    const old = await pending(world);
    const ledger = world.durable.ledger, shift = ledger.requireShift('night');
    await compareAdvisories(world.tools, shift, 'survey', world.changes.slice(0, 1), [advisory()]);
    ledger.closeItem(old.key, 'ready', 'Tested rollback.');
    await pending(world, 1);
    world.tools.crew.matchAdvisory = () => Promise.reject(new Unavailable('Model service unavailable'));
    await expect(compareAdvisories(world.tools, shift, 'fetch-1', world.changes, [advisory(), advisory(2)]))
      .rejects.toBeInstanceOf(Unavailable);
    expect(knownAdvisoryIds(ledger, 'night')).toEqual([advisory().ghsa_id]);
    const io = terminal();
    const services = { advisoryHistory: () => advisoryHistory(ledger, 'night'), publishedAdvisories: () => Promise.resolve([advisory(), advisory(2)]) };
    await expect(checkUndoAdvisories(makeCard(1, 'ready'), true, services, io.output)).rejects.toMatchObject({ exitCode: 3 });
    expect(io.lines).toContain('Published since that night:');
    expect(io.lines).toContain(`${advisory(2).ghsa_id} ${advisory(2).summary}`);
    expect(io.lines).not.toContain('Published advisories: none since that night');
  } finally { await world.close(); }
});
