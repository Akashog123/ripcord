import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as durable from '../../src/durable/index.js';
import { withSession } from './durable-regressions.js';

async function journalFailure(status: 'started' | 'succeeded', event = false): Promise<void> {
  await withSession(async ({ core, item }) => {
    let runs = 0;
    let reconciles = 0;
    const delays: number[] = [];
    const step: durable.Step = { id: 'rewrite', run: () => { runs += 1; return 'commit'; },
      reconcile: () => { reconciles += 1; return runs > 0 ? 'commit' : undefined; } };
    if (status === 'started') {
      await core.runSteps({ item, epoch: 'write-1', steps: [{ id: step.id, run: () => { throw new durable.Unavailable('offline'); } }] });
    }
    let failed = false;
    const reason = event ? 'event disk I/O error' : 'database is locked';
    const journal: typeof core.journal = { ...core.journal, save: record => {
      if (!event && !failed && record.status === status) { failed = true; throw new Error(reason); }
      return core.journal.save(record);
    } };
    const append = core.ledger.appendEvent.bind(core.ledger);
    core.ledger.appendEvent = input => {
      if (event && !failed && input.kind === 'finished') { failed = true; throw new Error(reason); }
      return append(input);
    };
    const result = await durable.runSteps({ ...core, journal, item, epoch: 'write-1', steps: [step],
      sleep: ms => { delays.push(ms); return Promise.resolve(); } });
    assert.equal(result.status, 'succeeded');
    assert.equal(runs, 1);
    assert.equal(reconciles, event ? 0 : 1);
    assert.equal(core.ledger.startsOf(item, 'write-1', step.id), event ? 1 : 2 - Number(status === 'succeeded'));
    assert.deepEqual(delays, [1000]);
    assert.equal(core.ledger.events().some(row => row.kind === 'crashed' && row.message.includes(reason)), true);
    assert.equal(core.ledger.events().some(row => row.kind === 'verdict'), false);
    assert.equal((await core.journal.list({ taskId: item, status: 'failed' })).length, 0);
  });
}

async function fullDisk(): Promise<void> {
  await withSession(({ core }) => {
    const db = core.ledger.database;
    db.exec('CREATE TABLE too_large(value BLOB)');
    const pages = Number(db.prepare('PRAGMA page_count').get()?.page_count);
    db.exec(`PRAGMA max_page_count = ${String(pages)}`);
    assert.throws(() => { core.ledger.transaction(() => {
      db.prepare('INSERT INTO too_large VALUES(zeroblob(?))').run(4 * 1024 * 1024);
    }); }, /database or disk is full/u);
    assert.equal(db.isTransaction, false);
    core.ledger.transaction(() => undefined);
    return Promise.resolve();
  });
}

async function budget(attempts: boolean): Promise<void> {
  await withSession(async ({ core, item }) => {
    let calls = 0;
    const delays: number[] = [];
    const steps: durable.Step[] = [{ id: 'rewrite', run: () => {
      calls += 1;
      core.ledger.reserve({ id: `r${String(calls)}`, item, source: 'omega', capMicros: 1, budgetMicros: 0 });
      return null;
    } }];
    const sleep: durable.Sleep = ms => { delays.push(ms); return Promise.resolve(); };
    const result = attempts ? await core.runAttempts({ item, max: 3, sleep, write: () => steps, prove: () => [{ id: 'proof', run: () => true }] })
      : await core.runSteps({ item, epoch: 'write-1', steps, sleep });
    assert.equal(result.status, 'poisoned');
    assert.equal('evidence' in result && result.evidence, 'The budget for this night is used up');
    assert.equal(calls, 1);
    assert.deepEqual(delays, []);
    assert.equal(core.ledger.events().some(row => row.kind === 'crashed' || row.kind === 'verdict'), false);
    assert.ok('BudgetExceeded' in durable);
    assert.throws(() => { core.ledger.reserve({ id: 'typed', item, source: 'omega', capMicros: 1, budgetMicros: 0 }); },
      { name: 'BudgetExceeded', message: 'The budget for this night is used up' });
  });
}

async function poisonEvidence(): Promise<void> {
  await withSession(async ({ core, item }) => {
    const run = () => core.runAttempts({ item, max: 3, maxStarts: 2,
      write: () => [{ id: 'rewrite', run: () => { throw new Error('real final reason'); } }], prove: () => [{ id: 'proof', run: () => true }] });
    const result = await run();
    assert.equal(result.status, 'poisoned');
    assert.equal(result.evidence, 'real final reason');
    assert.deepEqual(await run(), result);
    const warnings = core.ledger.events().filter(row => row.kind === 'poisoned');
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]?.level, 'WARN');
    assert.deepEqual(warnings[0].data, { epoch: 'write-1', step: 'rewrite', starts: 2, reason: 'real final reason' });
  });
}

async function verdictEvidence(): Promise<void> {
  const cases: readonly [unknown, durable.Json][] = [
    [{ keep: 1, drop: undefined, list: [undefined] }, { keep: 1, list: [null] }],
    [undefined, 'null'], [() => undefined, 'null'], [1n, 'null'],
  ];
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  for (const [input, expected] of [...cases, [cycle, 'null'] as const]) {
    const error = new durable.Verdict(input);
    assert.deepEqual(error.evidence, expected);
    await withSession(async ({ core, item }) => {
      const result = await core.runSteps({ item, epoch: 'write-1', steps: [{ id: 'rewrite', run: () => { throw error; } }] });
      assert.equal(result.status, 'failed');
      assert.deepEqual('evidence' in result && result.evidence, expected);
    });
  }
  let serializations = 0;
  const error = new durable.Verdict({ toJSON: () => { serializations += 1; return { ok: true }; } });
  assert.deepEqual(error.evidence, { ok: true });
  assert.equal(serializations, 1);
}

async function resumeLimit(attempts: boolean, remaining = false): Promise<void> {
  await withSession(async ({ core, item, directory }) => {
    const epoch = attempts ? 'prove-3' : 'write-1';
    await core.runSteps({ item, epoch, maxStarts: 1, steps: [{ id: 'rewrite', run: () => {
      if (attempts) throw new durable.Verdict('red');
      throw new Error('locked');
    } }] });
    const log = new durable.ShiftLog(join(directory, 'resume.log'));
    await log.resume({ ...core, shift: 's', epochs: { [epoch]: ['rewrite'] }, maxAttempts: remaining ? 4 : 3, maxStarts: 1 });
    const text = await readFile(log.file, 'utf8');
    const attemptPosition = remaining ? 'continues with the next attempt after prove-3' : 'no attempts left after prove-3';
    assert.ok(text.includes(attempts ? attemptPosition : 'no starts left for rewrite'));
    assert.equal(text.includes('continues'), remaining);
  });
}

async function closedItem(): Promise<void> {
  await withSession(({ core, item }) => {
    core.ledger.closeItem(item, 'ready', 'first');
    const closed = core.ledger.requireItem(item);
    core.ledger.closeItem(item, 'ready', 'same');
    assert.equal(core.ledger.events().length, 1);
    core.ledger.closeItem(item, 'not_checked', 'other');
    assert.deepEqual(core.ledger.requireItem(item), closed);
    const warnings = core.ledger.events().filter(row => row.kind === 'already-closed');
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]?.level, 'WARN');
    assert.deepEqual(warnings[0].data, { outcome: 'ready', requestedOutcome: 'not_checked' });
    return Promise.resolve();
  });
}

async function emptySteps(kind: 'steps' | 'write' | 'prove'): Promise<void> {
  await withSession(async ({ core, item }) => {
    const run = () => kind === 'steps' ? core.runSteps({ item, epoch: 'write-1', steps: [] })
      : core.runAttempts({ item, max: 2, write: () => kind === 'write' ? [] : [{ id: 'rewrite', run: () => true }], prove: () => [] });
    await assert.rejects(run, error => error instanceof Error && error.constructor === Error && /empty/iu.test(error.message));
    assert.equal((await core.journal.list({ taskId: item, status: 'failed' })).length, 0);
  });
}

export const thirdReviewChecks = [
  { name: 'succeeded save failure', check: () => journalFailure('succeeded') },
  { name: 'takeover started save failure', check: () => journalFailure('started') },
  { name: 'finished event failure', check: () => journalFailure('succeeded', true) },
  { name: 'full disk keeps original error', check: fullDisk },
  { name: 'step budget terminal', check: () => budget(false) },
  { name: 'attempt budget terminal', check: () => budget(true) },
  { name: 'poison evidence and one warning', check: poisonEvidence },
  { name: 'exhausted reconciliation retries', check: () => reconcileRetries(false) },
  { name: 'exhausted reconciliation adopts', check: () => reconcileRetries(true) },
  { name: 'verdict JSON normalization', check: verdictEvidence },
  { name: 'resume attempt limit', check: () => resumeLimit(true) },
  { name: 'resume start limit', check: () => resumeLimit(false) },
  { name: 'resume leaves next attempt', check: () => resumeLimit(true, true) },
  { name: 'closed outcome conflict', check: closedItem },
  ...(['steps', 'write', 'prove'] as const).map(kind => ({ name: `empty ${kind}`, check: () => emptySteps(kind) })),
];

async function reconcileRetries(adopt: boolean): Promise<void> {
  await withSession(async ({ core, item }) => {
    let checks = 0;
    const delays: number[] = [];
    const result = await core.runSteps({ item, epoch: 'write-1', maxStarts: 1,
      sleep: ms => { delays.push(ms); return Promise.resolve(); }, steps: [{ id: 'rewrite',
        run: () => { throw new Error('died after effect'); }, reconcile: () => {
          checks += 1;
          if (adopt && checks === 3) return 'commit';
          throw new Error(`reconcile locked ${String(checks)}`);
        } }] });
    assert.equal(result.status, adopt ? 'succeeded' : 'poisoned');
    assert.equal(checks, 3);
    assert.deepEqual(delays, [1000, 5000]);
    assert.equal(core.ledger.startsOf(item, 'write-1', 'rewrite'), 1);
    const crashes = core.ledger.events().filter(row => row.kind === 'crashed');
    assert.equal(crashes.length, adopt ? 3 : 4);
    if (!adopt) assert.equal('evidence' in result && result.evidence, 'reconcile locked 3');
  });
}
