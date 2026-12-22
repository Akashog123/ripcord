import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { killPoints, startWorker } from './durable-process.js';
import { acquireInstanceLock, openDurable, Unavailable, Ledger, Lessons, Verdict, type DurableEvent } from '../../src/durable/index.js';
import { createRedactor } from '../../src/redact.js';

const root = await mkdtemp(join(tmpdir(), 'ripcord-durable-check-'));
const redact = createRedactor([]);
try {
  checkListeners();
  const baseline = join(root, 'baseline');
  const reference = await startWorker(baseline).result;
  assert.equal(reference.code, 0, reference.output);
  const expected: unknown = JSON.parse(await readFile(join(baseline, 'summary.json'), 'utf8'));
  for (let offset = 0; offset < killPoints.length; offset += 4) {
    await Promise.all(killPoints.slice(offset, offset + 4).map(async point => {
      const directory = join(root, point.replaceAll('/', '-'));
      const killed = await startWorker(directory, point).result;
      assert.equal(killed.checkpoint, true, `${point}: ${killed.output}`);
      const resumed = await startWorker(directory).result;
      assert.equal(resumed.code, 0, `${point}: ${resumed.output}`);
      const actual: unknown = JSON.parse(await readFile(join(directory, 'summary.json'), 'utf8'));
      assert.deepEqual(actual, expected, point);
    }));
  }
  await smoke();
  process.stdout.write(redact(`Passed ${String(killPoints.length)} kill/restart cases and core smoke checks.\n`));
} finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }

function checkListeners(): void {
  const file = join(root, 'listeners.db');
  const snapshots: { event: DurableEvent; stored: unknown; outcome: unknown }[] = [];
  let fail = false;
  const ledger = new Ledger(file, { outcomes: ['ready'], redact: createRedactor(['secret-value']), onEvent: event => {
    ledger.assertOutsideTransaction();
    const reader = new DatabaseSync(file);
    try {
      snapshots.push({ event, stored: reader.prepare('SELECT message FROM event WHERE sequence=?').get(event.sequence)?.message,
        outcome: reader.prepare('SELECT outcome FROM work_item WHERE key=?').get(event.item ?? '')?.outcome });
    } finally { reader.close(); }
    if (fail) throw new Error('Listener failed');
  } });
  try {
    ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
    const item = ledger.addItem({ shift: 's', name: 'one', title: 'One', payload: null }).key;
    ledger.appendEvent({ shift: 's', item, level: 'INFO', kind: 'test', message: 'secret-value' });
    ledger.closeItem(item, 'ready', 'secret-value');
    assert.equal(snapshots.length, 2);
    assert.equal(snapshots[0]?.stored, '[redacted]');
    assert.equal(snapshots[1]?.outcome, 'ready');
    fail = true;
    const second = ledger.addItem({ shift: 's', name: 'two', title: 'Two', payload: null }).key;
    ledger.appendEvent({ shift: 's', level: 'INFO', kind: 'test', message: 'no item' });
    ledger.closeItem(second, 'ready', 'done');
    assert.equal(snapshots.length, 4);
    assert.equal(ledger.requireItem(second).outcome, 'ready');
    assert.deepEqual(ledger.events().map(event => event.level), ['INFO', 'INFO', 'INFO', 'WARN', 'INFO', 'WARN']);
  } finally { ledger.close(); }
}

async function smoke(): Promise<void> {
  const lock = acquireInstanceLock(join(root, 'smoke-lock.db'));
  const core = await openDurable({ lock, file: join(root, 'smoke.db'), outcomes: ['ready'], sleep: () => Promise.resolve() });
  try {
    core.ledger.startShift({ id: 'smoke', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
    const item = core.ledger.addItem({ shift: 'smoke', name: 'item', title: 'Item', payload: null }).key;
    const result = await core.runSteps({ item, epoch: 'outage', maxStarts: 1,
      steps: [{ id: 'tool', run: () => { throw new Unavailable('offline'); } }] });
    assert.equal(result.status, 'unavailable');
    assert.equal(core.ledger.startsOf(item, 'outage', 'tool'), 0);
    let effect = false;
    const adopted = await core.runSteps({ item, epoch: 'adoption', maxStarts: 1, steps: [{
      id: 'write', reconcile: () => effect ? 'commit' : undefined,
      run: () => { effect = true; throw new Error('interrupted'); },
    }] });
    assert.equal(adopted.status, 'succeeded');
    const poisoned = await core.runSteps({ item, epoch: 'poison', maxStarts: 2,
      steps: [{ id: 'tool', run: () => { throw new Error('broken'); } }] });
    assert.equal(poisoned.status, 'poisoned');
    const verdict = await core.runSteps({ item, epoch: 'verdict',
      steps: [{ id: 'tool', run: () => { throw new Verdict({ rejected: true }); } }] });
    assert.equal(verdict.status, 'failed');
    const lessons = await Lessons.open(join(root, 'lessons.db'));
    try {
      const first = await lessons.remember({ key: 'key', files: ['a.ts'], text: 'lesson\ntext' });
      const second = await lessons.remember({ key: 'key', files: ['a.ts'], text: 'other' });
      assert.equal(first.id, second.id);
      assert.equal((await lessons.recall(['a.ts']))[0]?.text, 'lessontext');
    } finally { await lessons.close(); }
  } finally { await core.close(); lock.release(); }
}
