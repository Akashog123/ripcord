import { expect, it } from 'vitest';
import { Unavailable, Verdict } from '../src/durable/index.js';
import { compareAdvisories } from '../src/pipeline/advisories.js';
import { runShift } from '../src/pipeline/shift.js';
import { outagePause } from '../src/pipeline/survey-retry.js';
import { collectFacts } from '../src/report/collect.js';
import { renderMarkdown } from '../src/report/render.js';
import { json, payload } from '../src/pipeline/state.js';
import { advisory } from './fixtures/advisories.js';
import { nightWorld } from './fixtures/night-world.js';
import { temporary } from './helpers.js';

it.each([2, 4])('compares a night merge after %s failed calls and over ninety minutes of other work', async failedCalls => {
  const world = await nightWorld(await temporary(), { scenarios: ['ready', 'ready', 'ready'], durationHours: 4 });
  try {
    const [fix] = world.changes;
    if (!fix) throw new Error('Missing change');
    let merged = false;
    const delayed = new Set<string>();
    const busy: number[] = [];
    const started = world.clock.now().getTime();
    world.tools.workspace.hub.fetch = () => {
      if (delayed.size === 2) { merged = true; }
      return Promise.resolve();
    };
    const git = world.tools.hub.git.run.bind(world.tools.hub.git);
    world.tools.hub.git.run = args => args.includes('rev-parse') && merged ? Promise.resolve('e'.repeat(40)) : git(args);
    world.tools.changes.listChanges = () => Promise.resolve({ changes: merged ? world.changes : world.changes.slice(1), excluded: {} });
    const entries = [advisory(), advisory(2)];
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    let failures = 0;
    const recovered: number[] = [];
    world.tools.crew.matchAdvisory = (entry, changes) => {
      if (!changes.some(change => change.name === fix.name)) return Promise.resolve({ matches: [], unchecked: [] });
      if (++failures <= failedCalls) {
        world.advance(world.tools.config.pollCooldownSeconds * 1000 + 1000);
        throw new Unavailable('Brief model outage');
      }
      recovered.push(world.clock.now().getTime() - started);
      return Promise.resolve({ matches: entry.ghsa_id === entries[0]?.ghsa_id
        ? [{ name: fix.name, quote: 'protect request', why: 'The guard fixes this flaw' }] : [], unchecked: [] });
    };
    const write = world.steps.writeSteps;
    world.steps.writeSteps = (context, attempt) => write(context, attempt).map(step => step.id !== 'rewrite' || context.change.name === fix.name
      ? step : { ...step, run: (prior, signal) => {
        if (!delayed.has(context.change.name)) {
          delayed.add(context.change.name);
          throw new Unavailable('Waiting for local service');
        }
        busy.push(world.clock.now().getTime() - started);
        world.advance(50 * 60_000);
        return step.run(prior, signal);
      } });
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(busy).toHaveLength(2);
    expect(recovered).toHaveLength(2);
    expect(recovered[0]).toBeGreaterThan(90 * 60_000);
    expect(result.items.find(item => item.name === fix.name)?.outcome).toBe('brings_back');
    expect(world.durable.ledger.events(0, { kind: 'advisory-unchecked' })).toEqual([]);
  } finally { await world.close(); }
});

it('asks every advisory after a two-hour sleep during one question and protects the last match', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 4 });
  try {
    const entries = [1, 2, 3, 4].map(index => advisory(index));
    const asked: string[] = [];
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    world.tools.crew.matchAdvisory = (entry, changes) => {
      asked.push(entry.ghsa_id);
      if (asked.length === 1) world.advance(2 * 60 * 60_000);
      return Promise.resolve({ matches: entry.ghsa_id === entries.at(-1)?.ghsa_id
        ? changes.map(change => ({ name: change.name, quote: 'protect request', why: 'The guard fixes this flaw' })) : [], unchecked: [] });
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(asked).toEqual(entries.map(entry => entry.ghsa_id));
    expect(result.items.map(item => item.outcome)).toEqual(['brings_back']);
    expect(world.durable.ledger.events(0, { kind: 'advisory-unchecked' })).toEqual([]);
  } finally { await world.close(); }
});

it('reopens the outage window after answers in the last pass and protects a later match', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 3 });
  try {
    const entries = Array.from({ length: 8 }, (_, index) => advisory(index + 1));
    let initialFailures = 0, answers = 0, shortFailures = 0;
    const asked: string[] = [];
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    world.tools.crew.matchAdvisory = (entry, changes) => {
      asked.push(entry.ghsa_id);
      if (initialFailures < 8) {
        initialFailures++; world.advance(4 * 60_000);
        throw new Unavailable('Long model outage');
      }
      if (answers >= 2 && shortFailures < 2) {
        shortFailures++; world.advance(60_000);
        throw new Unavailable('Brief model outage');
      }
      answers++;
      return Promise.resolve({ matches: entry.ghsa_id === entries.at(-1)?.ghsa_id
        ? changes.map(change => ({ name: change.name, quote: 'protect request', why: 'The guard fixes this flaw' })) : [], unchecked: [] });
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(initialFailures).toBe(8);
    expect(shortFailures).toBe(2);
    expect(new Set(asked)).toEqual(new Set(entries.map(entry => entry.ghsa_id)));
    expect(result.items.map(item => item.outcome)).toEqual(['brings_back']);
    expect(world.durable.ledger.events(0, { kind: 'advisory-unchecked' })).toEqual([]);
  } finally { await world.close(); }
});

it.each([false, true])('retries an earlier unavailable advisory after later answers, starting as last=%s', async startsAsLast => {
  const world = await nightWorld(await temporary(), { durationHours: 2 });
  try {
    const entries = [1, 2, 3].map(index => advisory(index));
    const asked: string[] = [];
    let outageCalls = 0, failedOnce = false;
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    world.tools.crew.matchAdvisory = (entry, changes) => {
      asked.push(entry.ghsa_id);
      if (startsAsLast && outageCalls < 12) {
        outageCalls++; world.advance(90_000);
        throw new Unavailable('Long model outage');
      }
      if (entry.ghsa_id === entries[0]?.ghsa_id && !failedOnce) {
        failedOnce = true;
        throw new Unavailable('One more failed question');
      }
      return Promise.resolve({ matches: entry.ghsa_id === entries[0]?.ghsa_id
        ? changes.map(change => ({ name: change.name, quote: 'protect request', why: 'The guard fixes this flaw' })) : [], unchecked: [] });
    };
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(outageCalls).toBe(startsAsLast ? 12 : 0);
    expect(asked.slice(outageCalls)).toEqual([...entries, entries[0]].map(entry => entry?.ghsa_id));
    expect(result.items.map(item => item.outcome)).toEqual(['brings_back']);
    expect(world.durable.ledger.events(0, { kind: 'advisory-unchecked' })).toEqual([]);
  } finally { await world.close(); }
});

it('names a persistently unavailable advisory in the report and then takes the first change', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 1 });
  try {
    const entries = [1, 2, 3].map(index => advisory(index));
    const asked: string[] = [];
    const started = world.clock.now().getTime();
    const taken: number[] = [];
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    world.tools.crew.matchAdvisory = entry => {
      asked.push(entry.ghsa_id);
      if (entry.ghsa_id === entries[0]?.ghsa_id) throw new Unavailable('This advisory service stays unavailable');
      return Promise.resolve({ matches: [], unchecked: [] });
    };
    const probe = world.steps.probeSteps;
    world.steps.probeSteps = context => probe(context).map(step => step.id !== 'revert' ? step : { ...step,
      run: (prior, signal) => {
        taken.push(world.clock.now().getTime() - started);
        return step.run(prior, signal);
      } });
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, releaseLock: false });
    expect(taken).toEqual([33.5 * 60_000]);
    expect(result.items.map(item => item.outcome)).toEqual(['ready']);
    for (const entry of entries.slice(1)) expect(asked.filter(id => id === entry.ghsa_id)).toHaveLength(1);
    expect(world.durable.ledger.events(0, { kind: 'advisory-unchecked' }).map(event => event.message)).toEqual([
      `${advisory().ghsa_id} could not be compared with the changes: This advisory service stays unavailable`,
    ]);
    const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: result.shift.id });
    const report = renderMarkdown(facts);
    expect(report).toContain(advisory().ghsa_id);
    expect(report).toContain('This advisory service stays unavailable');
    expect(world.durable.ledger.events(0, { kind: 'advisories-complete' })[0]?.message)
      .toContain('2 published advisories compared with 1 change, 1 could not be compared');
  } finally { await world.close(); }
});

it('ends an outage when an advisory answers with a permanent refusal', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 4 });
  try {
    const item = await world.addItem();
    const ledger = world.durable.ledger;
    ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
    const entries = [advisory(), advisory(2), advisory(3)];
    let calls = 0;
    world.tools.crew.matchAdvisory = () => {
      calls++;
      if (calls === 13) throw new Verdict('No affected code');
      world.advance(calls <= 12 ? 90_000 : 60_000);
      throw new Unavailable('Service away');
    };
    for (let pass = 0; pass < 8; pass++) {
      await expect(compareAdvisories(world.tools, ledger.requireShift('night'), 'survey', world.changes, entries))
        .rejects.toBeInstanceOf(Unavailable);
      world.advance(outagePause(pass));
    }
    expect(calls).toBe(17);
    expect(ledger.requireItem('night/advisories-survey').closed).toBeNull();
  } finally { await world.close(); }
});

it('keeps each unavailable advisory own reason when the last pass ends', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 1 });
  try {
    const entries = [advisory(), advisory(2)];
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    world.tools.crew.matchAdvisory = entry => {
      throw new Unavailable(entry.ghsa_id === entries[0]?.ghsa_id ? 'First advisory timed out' : 'Second advisory disconnected');
    };
    await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    expect(world.durable.ledger.events(0, { kind: 'advisory-unchecked' }).map(event => event.message)).toEqual([
      `${advisory().ghsa_id} could not be compared with the changes: First advisory timed out`,
      `${advisory(2).ghsa_id} could not be compared with the changes: Second advisory disconnected`,
    ]);
  } finally { await world.close(); }
});

it('counts every slow plain-error start toward the ninety-minute comparison limit', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 3, retrySleepMs: 0 });
  try {
    const entries = Array.from({ length: 12 }, (_, index) => advisory(index + 1));
    const asked: string[] = [];
    const started = world.clock.now().getTime();
    const taken: number[] = [];
    world.tools.github.securityAdvisories = () => Promise.resolve(entries);
    world.tools.crew.matchAdvisory = entry => {
      asked.push(entry.ghsa_id); world.advance(4 * 60_000);
      throw new Error('Slow provider failure');
    };
    const probe = world.steps.probeSteps;
    world.steps.probeSteps = context => probe(context).map(step => step.id !== 'revert' ? step : { ...step,
      run: (prior, signal) => { taken.push(world.clock.now().getTime() - started); return step.run(prior, signal); } });
    const result = await runShift({ ...world.tools, tools: world.tools, steps: world.steps, releaseLock: false });
    expect(asked).toEqual(entries.slice(0, 5).flatMap(entry => Array<string>(5).fill(entry.ghsa_id)));
    expect(taken).toEqual([100 * 60_000]);
    expect(result.items.map(item => item.outcome)).toEqual(['ready']);
    const warnings = world.durable.ledger.events(0, { kind: 'advisory-unchecked' });
    expect(warnings.filter(event => event.message.includes('the comparison was stopped after 90 minutes'))).toHaveLength(7);
  } finally { await world.close(); }
});

it('keeps a permanently refused advisory reason when the comparison limit closes open ones', async () => {
  const world = await nightWorld(await temporary(), { durationHours: 4 });
  try {
    const item = await world.addItem();
    const ledger = world.durable.ledger;
    ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
    const entries = Array.from({ length: 26 }, (_, index) => advisory(index + 1));
    const calls: string[] = [];
    world.tools.crew.matchAdvisory = entry => {
      calls.push(entry.ghsa_id);
      if (entry.ghsa_id === entries[0]?.ghsa_id) throw new Verdict('The advisory has no affected code');
      if (entries.slice(1, 22).some(healthy => healthy.ghsa_id === entry.ghsa_id)) {
        world.advance(4 * 60_000);
        return Promise.resolve({ matches: [], unchecked: [] });
      }
      world.advance(2 * 60_000);
      throw new Unavailable('Temporary model outage');
    };
    const shift = ledger.requireShift('night');
    await expect(compareAdvisories(world.tools, shift, 'survey', world.changes, entries)).rejects.toBeInstanceOf(Unavailable);
    world.advance(6 * 60_000);
    await compareAdvisories(world.tools, shift, 'survey', world.changes, entries);
    expect(calls).toEqual(entries.slice(0, 24).map(entry => entry.ghsa_id));
    const warnings = ledger.events(0, { kind: 'advisory-unchecked' });
    expect(warnings).toHaveLength(5);
    expect(warnings[0]?.message).toBe(`${advisory().ghsa_id} could not be compared with the changes: The advisory has no affected code`);
    expect(warnings.slice(1).map(event => event.message)).toEqual(entries.slice(22).map(entry =>
      `${entry.ghsa_id} could not be compared with the changes: the comparison was stopped after 90 minutes`));
  } finally { await world.close(); }
});
