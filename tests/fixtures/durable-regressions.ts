import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  acquireInstanceLock, openDurable, sleep, ShiftLog, Unavailable, Verdict, type Step,
} from '../../src/durable/index.js';

type Core = Awaited<ReturnType<typeof openDurable>>;
interface Session { core: Core; item: string; directory: string; restart(): Promise<void> }
export const abortPhases = ['run', 'reconcile'] as const;
export const errorKinds = ['verdict', 'crash', 'unavailable'] as const;
export const resultStatuses = ['verified', 'exhausted', 'poisoned', 'unavailable'] as const;

export async function withSession(check: (session: Session) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'ripcord-regression-'));
  const lock = acquireInstanceLock(join(directory, 'lock.db'));
  const open = () => openDurable({ file: join(directory, 'state.db'), lock, outcomes: ['ready', 'not_checked'], sleep: () => Promise.resolve() });
  let core = await open();
  try {
    core.ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
    const item = core.ledger.addItem({ shift: 's', name: 'item', title: 'Item', payload: null }).key;
    await check({ get core() { return core; }, item, directory, restart: async () => { await core.close(); core = await open(); } });
  } finally {
    await core.close();
    lock.release();
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
  }
}

export async function checkCrashBackoff(): Promise<void> {
  await withSession(async ({ core, item }) => {
    const delays: number[] = [];
    let runs = 0;
    const result = await core.runSteps({ item, epoch: 'write-1',
      sleep: milliseconds => { delays.push(milliseconds); return Promise.resolve(); },
      steps: [{ id: 'rewrite', run: () => { runs += 1; throw new Error('locked'); } }] });
    assert.equal(result.status, 'poisoned');
    assert.equal(runs, 5);
    assert.deepEqual(delays, [1000, 5000, 15000, 30000]);
    assert.equal(core.ledger.events().some(event => event.message === 'write-1/rewrite crashed: locked. Next try in 5 s (2 of 5).'), true);
  });
}

export async function checkForeignAbort(phase: typeof abortPhases[number]): Promise<void> {
  await withSession(async ({ core, item }) => {
    let runs = 0;
    const crash = (): never => { runs += 1; throw new DOMException('foreign timeout', 'AbortError'); };
    if (phase === 'reconcile') await core.runSteps({ item, epoch: 'probe', steps: [{ id: 'tool', run: () => { throw new Unavailable('offline'); } }] });
    const step: Step = phase === 'run' ? { id: 'tool', run: crash } : { id: 'tool', run: () => null, reconcile: crash };
    const result = await core.runSteps({ item, epoch: 'probe', maxStarts: 2, steps: [step] });
    assert.equal(result.status, 'poisoned');
    assert.equal(core.ledger.startsOf(item, 'probe', 'tool'), 2);
    assert.equal(runs, phase === 'run' ? 2 : 5);
  });
}

export async function checkAbortDuringBackoff(): Promise<void> {
  await withSession(async ({ core, item }) => {
    const controller = new AbortController();
    let runs = 0;
    const promise = core.runSteps({ item, epoch: 'probe', signal: controller.signal,
      sleep: async (milliseconds, signal) => {
        assert.equal(milliseconds, 1000);
        assert.equal(signal, controller.signal);
        queueMicrotask(() => { controller.abort(); });
        await sleep(60000, signal);
      }, steps: [{ id: 'tool', run: () => { runs += 1; throw new Error('locked'); } }] });
    await assert.rejects(promise);
    assert.equal(runs, 1);
    assert.equal(core.ledger.startsOf(item, 'probe', 'tool'), 1);
    assert.equal((await core.journal.list({ taskId: item, status: 'failed' })).length, 0);
  });
}

export const resumeCases = ['complete', 'verdict', 'missing', 'interrupted', 'next-epoch'] as const;
export async function checkResumeBanner(kind: typeof resumeCases[number]): Promise<void> {
  await withSession(async ({ core, item, directory }) => {
    const write = ['plan', 'rewrite', 'tests'].map(id => ({ id, run: () => {
      if (id === 'tests' && (kind === 'interrupted' || kind === 'missing')) throw new Unavailable('offline');
      return id;
    } }));
    await core.runSteps({ item, epoch: 'write-1', steps: write });
    if (kind === 'verdict' || kind === 'next-epoch') {
      await core.runSteps({ item, epoch: 'prove-1', steps: [{ id: 'trace', run: () => 'traced' }, { id: 'suite', run: () => {
        if (kind === 'verdict') throw new Verdict('red');
        throw new Unavailable('offline');
      } }] });
    }
    const log = new ShiftLog(join(directory, 'resume.log'));
    await log.resume({ ...core, shift: 's', maxAttempts: 3, epochs: kind === 'missing' ? {} : { 'write-1': ['plan', 'rewrite', 'tests'], 'prove-1': ['trace', 'suite'] } });
    const expected = {
      complete: 'continues after write-1, 3 finished steps will not run again',
      verdict: 'continues with the next attempt after prove-1',
      missing: 'continues in write-1, step list unavailable',
      interrupted: 'continues at step 3 of 3 (tests) of write-1, 2 finished steps will not run again',
      'next-epoch': 'continues at step 2 of 2 (suite) of prove-1, 1 finished steps will not run again',
    }[kind];
    const lines = (await readFile(log.file, 'utf8')).trimEnd().split('\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0]?.endsWith('RESUME   RESUMING INTERRUPTED SHIFT s'));
    assert.ok(lines[1]?.endsWith(`RESUME   item ${expected}`));
  });
}

function failure(kind: typeof errorKinds[number]): Error {
  if (kind === 'verdict') return new Verdict('interrupted work is not a verdict');
  if (kind === 'unavailable') return new Unavailable('offline');
  return new Error('interrupted work crashed');
}

export async function checkAbortDominates(phase: typeof abortPhases[number], kind: typeof errorKinds[number]): Promise<void> {
  await withSession(async session => {
    const { item } = session;
    if (phase === 'reconcile') {
      const outage = await session.core.runAttempts({ item, max: 1,
        write: () => [{ id: 'write', run: () => { throw new Unavailable('offline'); } }], prove: () => [] });
      assert.equal(outage.status, 'unavailable');
    }
    const controller = new AbortController();
    const reason = new Error('Shift stopped');
    const interrupt = (): never => { controller.abort(reason); throw failure(kind); };
    const step: Step = phase === 'run' ? { id: 'write', run: interrupt } : {
      id: 'write', reconcile: interrupt, run: () => { throw new Error('Reconciliation must interrupt first'); },
    };
    await assert.rejects(session.core.runAttempts({ item, max: 1, signal: controller.signal,
      write: () => [step], prove: () => [] }));
    const records = await session.core.journal.list({ taskId: item, epochId: 'write-1' });
    assert.equal(records.some(record => record.status === 'failed' || record.status === 'succeeded'), false);
    assert.equal(session.core.ledger.startsOf(item, 'write-1', 'write'), 0);
    await session.restart();
    const attempts: number[] = [];
    const resumed = await session.core.runAttempts({ item, max: 1, write: attempt => {
      attempts.push(attempt);
      return [{ id: 'write', run: () => 'fresh commit' }];
    }, prove: () => [{ id: 'proof', run: () => 'green' }] });
    assert.equal(resumed.status, 'verified');
    assert.equal(resumed.attempts, 1);
    assert.deepEqual(attempts, [1]);
  });
}

export async function checkAttemptResults(status: typeof resultStatuses[number]): Promise<void> {
  await withSession(async session => {
    const run = () => session.core.runAttempts({ item: session.item, max: 2, maxStarts: 1,
      write: attempt => {
        if (attempt === 1) return [{ id: 'old-write', run: () => 'old commit' }];
        if (status === 'verified') return [{ id: 'current-write', run: () => 'verified commit' }];
        return [{ id: 'partial-write', run: () => 'unverified commit' }, { id: 'write', run: () => {
          if (status === 'exhausted') throw new Verdict('write rejected');
          if (status === 'unavailable') throw new Unavailable('offline');
          throw new Error('write crashed');
        } }];
      },
      prove: attempt => attempt === 1 ? [
        { id: 'old-proof', run: () => 'partial proof' },
        { id: 'check', run: () => { throw new Verdict('proof rejected'); } },
      ] : [{ id: 'current-proof', run: () => 'green' }],
    });
    const first = await run();
    assert.equal(first.status, status);
    assert.deepEqual(first.results, status === 'verified' ? { 'current-write': 'verified commit', 'current-proof': 'green' } : {});
    await session.restart();
    assert.deepEqual(await run(), first);
  });
}
