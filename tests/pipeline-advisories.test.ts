import { expect, it, vi } from 'vitest';
import { scriptedModel } from '@future-agi/omega-core/testing';
import { crewWith, free } from './fixtures/crew-data.js';
import { compareAdvisories } from '../src/pipeline/advisories.js';
import { probeAndRank, survey } from '../src/pipeline/survey.js';
import { BadAdvisoryAnswer } from '../src/crew/errors.js';
import { Unavailable } from '../src/durable/index.js';
import { json, payload, value } from '../src/pipeline/state.js';
import type { AdvisoryComparison } from '../src/crew/types.js';
import { knownAdvisoryIds } from '../src/changes/advisory-history.js';
import { temporary } from './helpers.js';
import { nightWorld } from './fixtures/night-world.js';
import { advisory, advisoryDiff } from './fixtures/advisories.js';

async function pendingItem(world: Awaited<ReturnType<typeof nightWorld>>, index = 0) {
  const item = await world.addItem('night', index);
  world.durable.ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
  return world.durable.ledger.requireItem(item.key);
}

it('restarts after the third saved advisory without repeating it and commits evidence only at the end', async () => {
  const root = await temporary();
  const entries = [1, 2, 3, 4].map(index => advisory(index));
  const calls = new Map<string, number>();
  const controller = new AbortController();
  const first = await nightWorld(root);
  try {
    const item = await pendingItem(first);
    const shift = first.durable.ledger.requireShift('night');
    first.tools.crew.matchAdvisory = entry => {
      calls.set(entry.ghsa_id, (calls.get(entry.ghsa_id) ?? 0) + 1);
      if (entry.ghsa_id === entries[3]?.ghsa_id) { controller.abort(new Error('Interrupted')); controller.signal.throwIfAborted(); }
      return Promise.resolve({ matches: [{ name: item.name, quote: '+whole changed source line', why: 'Closes the flaw' }], unchecked: [] });
    };
    await expect(compareAdvisories(first.tools, shift, 'survey', first.changes, entries, controller.signal)).rejects.toThrow('Interrupted');
    expect(payload(first.durable.ledger.requireItem(item.key)).change.flaw).toBeNull();
    const rows = await first.durable.journal.list({ taskId: 'night/advisories-survey', status: 'succeeded' });
    expect(rows.map(row => row.stepId)).toEqual(entries.slice(0, 3).map(entry => entry.ghsa_id));
    for (const row of rows) expect(value<AdvisoryComparison>(row.result).matches).toEqual([
      { name: item.name, quote: '+whole changed source line', why: 'Closes the flaw' },
    ]);
    expect(knownAdvisoryIds(first.durable.ledger, 'night')).toBeNull();
  } finally { await first.close(); }
  const resumed = await nightWorld(root);
  try {
    const change = resumed.changes[0];
    if (!change) throw new Error('Missing fixture change');
    resumed.tools.crew.matchAdvisory = entry => {
      calls.set(entry.ghsa_id, (calls.get(entry.ghsa_id) ?? 0) + 1);
      return Promise.resolve({ matches: [{ name: change.name, quote: '+whole changed source line', why: 'Closes the flaw' }], unchecked: [] });
    };
    const shift = resumed.durable.ledger.requireShift('night');
    await compareAdvisories(resumed.tools, shift, 'survey', resumed.changes, entries);
    for (const entry of entries.slice(0, 3)) expect(calls.get(entry.ghsa_id)).toBe(1);
    const item = resumed.durable.ledger.requireItem('night/' + change.name);
    expect(payload(item).change).toMatchObject({ flaw: entries.map(entry => entry.ghsa_id).join(' or '), flawFrom: 'crew' });
    expect(resumed.durable.ledger.requireItem('night/advisories-survey').closed).not.toBeNull();
    expect(resumed.durable.ledger.events(0, { kind: 'advisory-match' }).map(event => event.message)).toEqual(
      entries.map(entry => `${change.name} fixed ${entry.ghsa_id}: "+whole changed source line"`));
    const before = [...calls];
    await compareAdvisories(resumed.tools, shift, 'survey', resumed.changes, entries);
    expect([...calls]).toEqual(before);
  } finally { await resumed.close(); }
});

it.each([false, true])('leaves closed package changes immutable when advisories are present: %s', async published => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'not_checked'] });
  try {
    const open = await pendingItem(world, 0);
    const skipped = await pendingItem(world, 1);
    const ledger = world.durable.ledger;
    ledger.closeItem(skipped.key, 'not_checked', 'Not checked: this undo changes installed packages.');
    const before = ledger.requireItem(skipped.key);
    world.tools.crew.matchAdvisory = (_entry, changes) => Promise.resolve({ matches: changes.map(change => ({
      name: change.name, quote: '+whole changed source line', why: 'Closes the flaw',
    })), unchecked: [] });
    await compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, published ? [advisory()] : []);
    expect(ledger.requireItem(skipped.key)).toEqual(before);
    expect(() => { ledger.updateItem(skipped.key, { payload: null }); }).toThrow('Closed item is immutable');
    expect(payload(ledger.requireItem(open.key))).toMatchObject({ advisoriesPending: false,
      change: { flaw: published ? advisory().ghsa_id : null } });
    expect(ledger.requireItem(open.key).closed).toBeNull();
    expect(ledger.requireItem('night/advisories-survey').closed).not.toBeNull();
    const completed = ledger.events(0, { kind: 'advisories-complete' });
    expect(completed).toHaveLength(1);
    expect(completed[0]?.message).toContain('compared with 1 change.');
    expect(ledger.events(0, { kind: 'advisory-unchecked' })).toEqual([]);
  } finally { await world.close(); }
});

it('retries only the atomic completion after its event cannot be saved', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await pendingItem(world);
    const shift = world.durable.ledger.requireShift('night');
    const ledger = world.durable.ledger;
    const match = vi.fn(() => Promise.resolve({ matches: [{ name: item.name, quote: '+whole changed source line', why: 'Closes the flaw' }], unchecked: [] }));
    world.tools.crew.matchAdvisory = match;
    ledger.database.exec("CREATE TRIGGER refuse_advisories BEFORE INSERT ON event WHEN NEW.kind='advisories-complete' BEGIN SELECT RAISE(ABORT,'advisories refused'); END");
    await expect(compareAdvisories(world.tools, shift, 'survey', world.changes, [advisory()])).rejects.toThrow('advisories refused');
    expect(payload(ledger.requireItem(item.key)).change.flaw).toBeNull();
    expect(ledger.requireItem('night/advisories-survey').closed).toBeNull();
    expect(ledger.events(0, { item: 'night/advisories-survey', kind: 'closed' })).toEqual([]);
    expect(knownAdvisoryIds(ledger, 'night')).toBeNull();
    expect(ledger.events(0, { kind: 'advisory-match' })).toEqual([]);
    ledger.database.exec('DROP TRIGGER refuse_advisories');
    await compareAdvisories(world.tools, shift, 'survey', world.changes, [advisory()]);
    expect(match).toHaveBeenCalledOnce();
    expect(payload(ledger.requireItem(item.key)).change).toMatchObject({ flaw: advisory().ghsa_id, flawFrom: 'crew' });
    expect(payload(ledger.requireItem(item.key)).advisoriesPending).toBe(false);
    expect(ledger.requireItem('night/advisories-survey').closed).not.toBeNull();
    expect(ledger.events(0, { kind: 'advisories-complete' })).toHaveLength(1);
  } finally { await world.close(); }
});

it('preserves existing evidence and compares new changes in later epochs with hub source diffs', async () => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready'] });
  try {
    const old = await pendingItem(world, 0);
    const stored = payload(old);
    world.durable.ledger.updateItem(old.key, { payload: json({ ...stored, change: { ...stored.change, flaw: 'CVE-2020-8192', flawFrom: 'message' } }) });
    const later = await pendingItem(world, 1);
    const git = vi.spyOn(world.tools.hub.git, 'run').mockResolvedValue(advisoryDiff);
    world.tools.crew.matchAdvisory = async (_entry, changes, read) => {
      const name = changes[0]?.name ?? '';
      expect(await read(name)).toBe(advisoryDiff);
      return { matches: [{ name, quote: '+const url = validateUrl(request.url);', why: 'Closes the flaw' }], unchecked: [] };
    };
    const shift = world.durable.ledger.requireShift('night');
    await compareAdvisories(world.tools, shift, 'survey', world.changes.slice(0, 1), [advisory()]);
    await compareAdvisories(world.tools, shift, 'fetch-1', world.changes.slice(1), [advisory()]);
    expect(payload(world.durable.ledger.requireItem(old.key)).change).toMatchObject({ flaw: 'CVE-2020-8192', flawFrom: 'message' });
    expect(payload(world.durable.ledger.requireItem(later.key)).change).toMatchObject({ flaw: advisory().ghsa_id, flawFrom: 'crew' });
    expect(git.mock.calls.every(([args]) => args.includes('--literal-pathspecs') && args.at(-1) === 'src/a.mjs')).toBe(true);
    expect(world.durable.ledger.events(0, { kind: 'advisories-complete' })).toHaveLength(2);
  } finally { await world.close(); }
});

it('blocks newly enqueued changes through an outage until their advisory comparison commits', async () => {
  const world = await nightWorld(await temporary());
  try {
    await pendingItem(world);
    const shift = world.durable.ledger.requireShift('night');
    const change = world.changes[0];
    if (!change) throw new Error('Missing fixture change');
    world.changes.push({ ...change, name: 'c-1234567890', pr: 123 });
    world.tools.github.securityAdvisories = () => Promise.resolve([advisory()]);
    world.tools.crew.matchAdvisory = () => Promise.reject(new Unavailable('Model server unavailable'));
    await expect(survey(world.tools, shift, 'survey-later')).rejects.toBeInstanceOf(Unavailable);
    const key = 'night/c-1234567890';
    expect(payload(world.durable.ledger.requireItem(key)).advisoriesPending).toBe(true);
    await probeAndRank(world.tools, shift, 'survey-later', world.steps);
    expect(await world.durable.journal.list({ taskId: key })).toEqual([]);
    world.tools.crew.matchAdvisory = () => Promise.resolve({ matches: [], unchecked: [] });
    await survey(world.tools, shift, 'survey-later');
    expect(payload(world.durable.ledger.requireItem(key)).advisoriesPending).toBe(false);
  } finally { await world.close(); }
});

it('uses singular counts when one change already says it fixes one advisory', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await pendingItem(world);
    const ledger = world.durable.ledger;
    const stored = payload(item);
    ledger.updateItem(item.key, { payload: json({ ...stored, change: { ...stored.change, flaw: advisory().ghsa_id, flawFrom: 'message' } }) });
    await compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, [advisory()]);
    expect(ledger.events(0, { kind: 'advisories-complete' })[0]?.message).toBe(
      '1 published advisory compared with 1 change. 1 change fixed one: 1 says so, 0 matched by the crew, 0 by their dates.');
  } finally { await world.close(); }
});

it('contains a poisoned advisory rather than blocking the night', async () => {
  const world = await nightWorld(await temporary());
  try {
    await pendingItem(world);
    const ledger = world.durable.ledger;
    world.tools.crew.matchAdvisory = () => Promise.reject(new Error('Unknown agent: advisory reader'));
    await compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, [advisory()]);
    const warnings = ledger.events(0, { kind: 'advisory-unchecked' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.data).toEqual({ id: advisory().ghsa_id });
    expect(warnings[0]?.message).toContain('Unknown agent');
    expect(ledger.requireItem('night/advisories-survey').closed).not.toBeNull();
  } finally { await world.close(); }
});

it.each([400, 422])('leaves HTTP %s unchecked and compares the next advisory before closing the item', async status => {
  const world = await nightWorld(await temporary());
  try {
    const item = await pendingItem(world);
    const ledger = world.durable.ledger;
    const failure = Object.assign(new Error('Question refused'), { response: { status } });
    const rejected = await crewWith(scriptedModel({ id: 'test', ...free, turns: [failure, failure] }));
    const provider = scriptedModel({ id: 'test', ...free, turns: [JSON.stringify({ names: [item.name] }),
      JSON.stringify({ changes: [{ name: item.name, fixes: true, quote: '+const url = validateUrl(request.url);', why: 'Closes the flaw' }] })] });
    const accepted = await crewWith(provider);
    world.tools.crew.matchAdvisory = (entry, changes, read, options) => (entry.ghsa_id === advisory().ghsa_id ? rejected : accepted)
      .matchAdvisory(entry, changes, read, options);
    vi.spyOn(world.tools.hub.git, 'run').mockResolvedValue(advisoryDiff);
    await compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, [advisory(), advisory(2)]);
    expect(provider.calls).toBe(2);
    expect(payload(ledger.requireItem(item.key)).change).toMatchObject({ flaw: advisory(2).ghsa_id, flawFrom: 'crew' });
    expect(ledger.requireItem('night/advisories-survey').closed).not.toBeNull();
    const warnings = ledger.events(0, { kind: 'advisory-unchecked' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ level: 'WARN', data: { id: advisory().ghsa_id } });
    expect(warnings[0]?.message).toContain(`${advisory().ghsa_id} could not be compared with the changes:`);
    const rows = await world.durable.journal.list({ taskId: 'night/advisories-survey', status: 'succeeded' });
    expect(rows.map(row => row.stepId)).toEqual([advisory().ghsa_id, advisory(2).ghsa_id]);
  } finally { await world.close(); }
});

it('warns about a bad answer, keeps its id, and never swallows a temporary model failure', async () => {
  const world = await nightWorld(await temporary());
  try {
    await pendingItem(world);
    const shift = world.durable.ledger.requireShift('night');
    world.tools.crew.matchAdvisory = () => Promise.reject(new Unavailable('Model server unavailable'));
    await expect(compareAdvisories(world.tools, shift, 'survey', world.changes, [advisory()])).rejects.toBeInstanceOf(Unavailable);
    world.tools.crew.matchAdvisory = () => Promise.reject(new BadAdvisoryAnswer('Bad reply after retries'));
    await compareAdvisories(world.tools, shift, 'survey', world.changes, [advisory()]);
    const warnings = world.durable.ledger.events(0, { kind: 'advisory-unchecked' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ level: 'WARN', data: { id: advisory().ghsa_id } });
    expect(warnings[0]?.message).toContain(`${advisory().ghsa_id} could not be compared with the changes:`);
  } finally { await world.close(); }
});
