import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setInterval, clearInterval } from 'node:timers';
import { pathToFileURL } from 'node:url';
import { BudgetExceeded, runSteps, ShiftLog, sleep, Unavailable, Verdict, type Step } from '../src/durable/index.js';
import { withSession } from './fixtures/durable-regressions.js';

async function permanentSaveFailure(status: 'started' | 'succeeded'): Promise<void> {
  await withSession(async ({ core, item }) => {
    const controller = new AbortController();
    let saves = 0;
    let runs = 0;
    let beats = 0;
    const pauses: number[] = [];
    const heartbeat = setInterval(() => { beats += 1; }, 1);
    const step: Step = { id: 'rewrite', run: () => { runs += 1; return 'commit'; },
      reconcile: () => runs > 0 ? 'commit' : undefined };
    const journal: typeof core.journal = { ...core.journal, save: record => {
      if (record.status === status) {
        saves += 1;
        if (saves > 6) controller.abort(new Error('Save loop exceeded its bound'));
        throw new Error(`save ${status} locked ${String(saves)}`);
      }
      return core.journal.save(record);
    } };
    try {
      const result = await runSteps({ ...core, journal, item, epoch: 'write-1', steps: [step], signal: controller.signal,
        sleep: async (ms, signal) => {
          pauses.push(ms);
          const before = beats;
          await sleep(20, signal);
          assert.ok(beats > before, 'heartbeat advances during each retry pause');
        } });
      assert.deepEqual(result, { status: 'poisoned', step: 'rewrite', evidence: `save ${status} locked 6` });
      assert.equal(saves, 6);
      assert.equal(runs, status === 'started' ? 0 : 1);
      assert.equal(core.ledger.startsOf(item, 'write-1', step.id), 6);
      assert.deepEqual(pauses, [1000, 5000, 15000, 30000]);
      assert.ok(beats >= pauses.length);
      assert.ok(core.ledger.events().length <= 40);
      assert.equal(core.ledger.events().filter(event => event.kind === 'poisoned').length, 1);
    } finally { clearInterval(heartbeat); }
  });
}

async function perStepRescue(): Promise<void> {
  await withSession(async ({ core, item }) => {
    const runs = new Map<string, number>();
    const steps: Step[] = ['rewrite', 'check'].map(id => ({ id,
      run: () => { runs.set(id, (runs.get(id) ?? 0) + 1); throw new Error(`interrupted ${id}`); },
      reconcile: () => runs.has(id) ? id : undefined,
    }));
    assert.equal((await core.runSteps({ item, epoch: 'write-1', maxStarts: 1, steps })).status, 'succeeded');
    assert.deepEqual([...runs], [['rewrite', 1], ['check', 1]]);
  });
}

async function reservedBudget(): Promise<void> {
  await withSession(async ({ core, item }) => {
    const other = core.ledger.addItem({ shift: 's', name: 'other', title: 'Other', payload: null }).key;
    core.ledger.reserve({ id: 'a', item: other, source: 'omega', capMicros: 2500000, budgetMicros: 3000000 });
    const reserve = () => { core.ledger.reserve({ id: 'b', item, source: 'tirion', capMicros: 1000000, budgetMicros: 3000000 }); };
    assert.throws(reserve, error => error instanceof Unavailable
      && error.message === 'Other work has reserved the rest of the budget' && error.retryAfterMs === 60000);
    const steps: Step[] = [{ id: 'rewrite', run: () => { reserve(); return 'commit'; } }];
    assert.deepEqual(await core.runSteps({ item, epoch: 'write-1', steps }), { status: 'unavailable', step: 'rewrite',
      evidence: 'Other work has reserved the rest of the budget', retryAfterMs: 60000 });
    assert.equal(core.ledger.startsOf(item, 'write-1', 'rewrite'), 0);
    core.ledger.settle('a', 300000);
    assert.equal((await core.runSteps({ item, epoch: 'write-1', steps })).status, 'succeeded');
    assert.equal(core.ledger.spentMicros('s'), 1300000);
  });
}

async function settledBudget(): Promise<void> {
  await withSession(({ core, item }) => {
    core.ledger.reserve({ id: 'a', item, source: 'omega', capMicros: 2500000, budgetMicros: 3000000 });
    core.ledger.settle('a', 2500000);
    assert.throws(() => { core.ledger.reserve({ id: 'b', item, source: 'tirion', capMicros: 1000000, budgetMicros: 3000000 }); }, BudgetExceeded);
    assert.throws(() => { core.ledger.reserve({ id: 'zero', item, source: 'tirion', capMicros: 0, budgetMicros: 3000000 }); }, RangeError);
    return Promise.resolve();
  });
}

async function requiredResumeLimit(): Promise<void> {
  await withSession(async ({ core, item, directory }) => {
    await core.runSteps({ item, epoch: 'prove-3', steps: [{ id: 'check', run: () => { throw new Verdict('red'); } }] });
    const log = new ShiftLog(join(directory, 'resume.log'));
    const options = { ...core, shift: 's', epochs: { 'prove-3': ['check'] } };
    await assert.rejects(async () => { await Reflect.apply(log.resume.bind(log), undefined, [options]); }, /Invalid maxAttempts/u);
    for (const maxAttempts of [-1, Number.NaN, Infinity]) {
      await assert.rejects(() => log.resume({ ...options, maxAttempts }), /Invalid maxAttempts/u);
    }
    for (const maxAttempts of [0, 3]) {
      await log.resume({ ...options, maxAttempts });
      assert.ok((await readFile(log.file, 'utf8')).trimEnd().endsWith('no attempts left after prove-3'));
    }
    await log.resume({ ...options, maxAttempts: 4 });
    assert.ok((await readFile(log.file, 'utf8')).includes('continues with the next attempt after prove-3'));
  });
}

const checks = [
  { name: 'bounded started save failure with heartbeat', check: () => permanentSaveFailure('started') },
  { name: 'bounded adopted succeeded save failure with heartbeat', check: () => permanentSaveFailure('succeeded') },
  { name: 'one rescue pass per step', check: perStepRescue },
  { name: 'open reservations are temporarily unavailable', check: reservedBudget },
  { name: 'settled budget and zero cap', check: settledBudget },
  { name: 'settle open reservations after restart', check: settleOpen },
  { name: 'required resume maximum', check: requiredResumeLimit },
];

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  for (const { name, check } of checks) {
    try { await check(); process.stdout.write(`PASS ${name}\n`); }
    catch (error) { process.exitCode = 1; process.stderr.write(`FAIL ${name}: ${String(error)}\n`); }
  }
} else {
  const { describe, it } = await import('vitest');
  describe('fourth durable review', () => { for (const { name, check } of checks) it(name, check); });
}

async function settleOpen(): Promise<void> {
  await withSession(async session => {
    const { core, item } = session;
    core.ledger.startShift({ id: 'other', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-02' });
    const other = core.ledger.addItem({ shift: 'other', name: 'other', title: 'Other', payload: null }).key;
    for (const [id, key, cap] of [['a', item, 80], ['b', item, 20], ['c', item, 10], ['d', other, 70]] as const) {
      core.ledger.reserve({ id, item: key, source: 'omega', capMicros: cap, budgetMicros: 200 });
    }
    core.ledger.settle('c', 3);
    await session.restart();
    assert.deepEqual(session.core.ledger.settleOpen('s'), { count: 2, micros: 100 });
    assert.deepEqual(session.core.ledger.settleOpen('s'), { count: 0, micros: 0 });
    assert.equal(session.core.ledger.spentMicros('s'), 103);
    assert.throws(() => { session.core.ledger.settle('a', 1); }, /already settled/u);
    session.core.ledger.settle('d', 7);
    assert.equal(session.core.ledger.spentMicros('other'), 7);
    await session.restart();
    assert.deepEqual(session.core.ledger.settleOpen('s'), { count: 0, micros: 0 });
  });
}
