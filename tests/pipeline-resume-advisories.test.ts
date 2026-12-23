import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { baseEnv, runProcess } from '../src/process/run-process.js';
import { Unavailable, Verdict } from '../src/durable/index.js';
import { createRedactor } from '../src/redact.js';
import { resumeLog } from '../src/pipeline/resume.js';
import { json, payload } from '../src/pipeline/state.js';
import { compareAdvisories } from '../src/pipeline/advisories.js';
import { advisory } from './fixtures/advisories.js';
import { nightWorld } from './fixtures/night-world.js';
import { temporary } from './helpers.js';

async function child(root: string, killAt = '') {
  return runProcess({ command: process.execPath,
    args: ['--import', pathToFileURL(resolve('tests/fixtures/night-loader.ts')).href,
      resolve('tests/fixtures/advisory-resume-child.ts'), root, killAt],
    cwd: process.cwd(), env: baseEnv(process.env), redact: createRedactor([]), timeoutMs: 90000 });
}

it.each(['comparison', 'survey'])('logs the precise position after SIGKILL inside %s without repeating comparisons', async boundary => {
  const root = await temporary();
  const killed = await child(root, boundary);
  expect(killed.exitCode, killed.stdout + killed.stderr).not.toBe(0);
  const before = (await readdir(root)).filter(name => name.startsWith('compared-')).sort((a, b) => a.localeCompare(b));
  expect(before).toEqual(boundary === 'comparison' ? [1, 2, 3].map(index => `compared-${advisory(index).ghsa_id}`) : []);
  const resumed = await child(root);
  expect(resumed.exitCode, resumed.stdout + resumed.stderr).toBe(0);
  expect(resumed.stderr, resumed.stdout).not.toContain('Error:');
  expect(JSON.parse(await readFile(join(root, 'advisory-result.json'), 'utf8'))).toEqual(['ready']);
  expect((await readdir(root)).filter(name => name.startsWith('compared-')).sort((a, b) => a.localeCompare(b)))
    .toEqual([1, 2, 3, 4, 5].map(index => `compared-${advisory(index).ghsa_id}`));
  expect((await readFile(join(root, 'advisory-calls.txt'), 'utf8')).trimEnd().split('\n'))
    .toEqual([1, 2, 3, 4, 5].map(index => advisory(index).ghsa_id));
  const log = await readFile(join(root, 'shift.log'), 'utf8');
  expect(log).toContain('RESUMING INTERRUPTED SHIFT night');
  expect(log).not.toContain('step list unavailable');
  expect(log).not.toContain('EEXIST');
  expect(log).toContain(boundary === 'comparison'
    ? `advisories-survey continues with ${advisory(4).ghsa_id}, 3 of 5 advisories finished`
    : 'survey continues at step 4 of 5 (baseline) of survey, 3 finished steps will not run again');
}, 90000);

it.each(['exhausted', 'failed'])('skips %s advisories in the resume position and says nothing for an empty comparison', async terminal => {
  const root = await temporary();
  const world = await nightWorld(root);
  try {
    await world.addItem();
    const ledger = world.durable.ledger;
    const entries = [advisory(), advisory(2)];
    const comparison = ledger.addItem({ shift: 'night', name: 'advisories-survey', title: 'Compare advisories',
      payload: json({ changes: world.changes, advisories: entries, fetched: entries }) });
    ledger.addItem({ shift: 'night', name: 'advisories-empty', title: 'Nothing to compare',
      payload: json({ changes: [], advisories: [], fetched: [] }) });
    const id = advisory().ghsa_id;
    const exhausted = await world.durable.runSteps({ item: comparison.key, epoch: `advisory-${id}`,
      steps: [{ id, run: () => { throw terminal === 'failed' ? new Verdict('Invalid question') : new Error('Invalid question'); } }] });
    expect(exhausted.status).toBe(terminal === 'failed' ? 'failed' : 'poisoned');
    await world.durable.runSteps({ item: comparison.key, epoch: `advisory-${advisory(2).ghsa_id}`,
      steps: [{ id: advisory(2).ghsa_id, run: () => { throw new Unavailable('Try later'); } }] });
    await resumeLog(world.tools, ledger.requireShift('night'));
    const log = await readFile(join(root, 'shift.log'), 'utf8');
    expect(log).toContain(`advisories-survey continues with ${advisory(2).ghsa_id}, 1 of 2 advisories finished`);
    expect(log).not.toContain('advisories-empty');
  } finally { await world.close(); }
});

it('logs the same untouched advisory that is asked first after a restart', async () => {
  const root = await temporary();
  const first = await nightWorld(root);
  const entries = [advisory(), advisory(2), advisory(3)];
  try {
    const item = await first.addItem();
    first.durable.ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
    first.tools.crew.matchAdvisory = () => Promise.reject(new Unavailable('Service away'));
    await expect(compareAdvisories(first.tools, first.durable.ledger.requireShift('night'), 'survey', first.changes, entries))
      .rejects.toBeInstanceOf(Unavailable);
  } finally { await first.close(); }
  const resumed = await nightWorld(root);
  try {
    const ledger = resumed.durable.ledger;
    await resumeLog(resumed.tools, ledger.requireShift('night'));
    expect(await readFile(join(root, 'shift.log'), 'utf8')).toContain(
      `advisories-survey continues with ${advisory(3).ghsa_id}, 0 of 3 advisories finished`);
    const calls: string[] = [];
    resumed.tools.crew.matchAdvisory = entry => {
      calls.push(entry.ghsa_id);
      return Promise.resolve({ matches: [], unchecked: [] });
    };
    await compareAdvisories(resumed.tools, ledger.requireShift('night'), 'survey', resumed.changes, entries);
    expect(calls).toEqual([advisory(3).ghsa_id, advisory().ghsa_id, advisory(2).ghsa_id]);
  } finally { await resumed.close(); }
});

it('gives a restarted comparison a fresh outage clock after a 35 minute stop', async () => {
  const root = await temporary();
  const first = await nightWorld(root);
  const entries = [advisory(), advisory(2)];
  try {
    const item = await first.addItem();
    first.durable.ledger.updateItem(item.key, { payload: json({ ...payload(item), advisoriesPending: true }) });
    first.tools.crew.matchAdvisory = () => Promise.reject(new Unavailable('Service away'));
    await expect(compareAdvisories(first.tools, first.durable.ledger.requireShift('night'), 'survey', first.changes, entries))
      .rejects.toBeInstanceOf(Unavailable);
  } finally { await first.close(); }
  const resumed = await nightWorld(root);
  try {
    resumed.advance(35 * 60_000);
    let calls = 0;
    resumed.tools.crew.matchAdvisory = () => { calls++; throw new Unavailable('Service still away'); };
    for (let pass = 0; pass < 2; pass++) {
      await expect(compareAdvisories(resumed.tools, resumed.durable.ledger.requireShift('night'), 'survey', resumed.changes, entries))
        .rejects.toBeInstanceOf(Unavailable);
      resumed.advance(30_000);
    }
    expect(calls).toBe(4);
    expect(resumed.durable.ledger.requireItem('night/advisories-survey').closed).toBeNull();
    expect(resumed.durable.ledger.events(0, { kind: 'advisory-unchecked' })).toEqual([]);
  } finally { await resumed.close(); }
});

it('keeps comparison lists scoped to their item and does not close saved comparisons before committing their evidence', async () => {
  const root = await temporary();
  const world = await nightWorld(root);
  try {
    const ledger = world.durable.ledger;
    const change = await world.addItem();
    ledger.updateItem(change.key, { payload: json({ ...payload(change), advisoriesPending: true }) });
    const entries = [1, 2, 3, 4, 5].map(index => advisory(index));
    const first = ledger.addItem({ shift: 'night', name: 'advisories-survey', title: 'Compare advisories',
      payload: json({ changes: world.changes, advisories: entries, fetched: entries }) });
    const later = ledger.addItem({ shift: 'night', name: 'advisories-fetch-1', title: 'Compare later advisories',
      payload: json({ changes: [], advisories: [advisory(5)], fetched: entries }) });
    await world.durable.runSteps({ item: first.key, epoch: `advisory-${advisory().ghsa_id}`,
      steps: [{ id: advisory().ghsa_id, run: () => ({ matches: [], unchecked: [] }) }] });
    await world.durable.runSteps({ item: later.key, epoch: `advisory-${advisory(5).ghsa_id}`,
      steps: [{ id: advisory(5).ghsa_id, run: () => ({ matches: [], unchecked: [] }) }] });
    const shift = ledger.requireShift('night');
    await resumeLog(world.tools, shift);
    const log = await readFile(join(root, 'shift.log'), 'utf8');
    expect(log).toContain(`advisories-survey continues with ${advisory(2).ghsa_id}, 1 of 5 advisories finished`);
    expect(log).toContain('advisories-fetch-1 continues with saved results, 1 of 1 advisory finished');
    expect(log).not.toContain('step list unavailable');
    expect(ledger.requireItem(first.key).closed).toBeNull();
    expect(ledger.requireItem(later.key).closed).toBeNull();
    await compareAdvisories(world.tools, shift, 'survey', world.changes, entries);
    expect(ledger.requireItem(first.key).closed).not.toBeNull();
    expect(payload(ledger.requireItem(change.key)).advisoriesPending).toBe(false);
  } finally { await world.close(); }
});
