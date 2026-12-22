import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  acquireInstanceLock, AlreadyRunningError, Ledger, Lessons, openDurable, ShiftLog,
  Unavailable, Verdict, type DurableEvent, type Json, type RunStepsOptions, type Step,
} from '../src/durable/index.js';
import { createRedactor } from '../src/redact.js';

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const dispose of cleanup.splice(0).reverse()) await dispose(); });
async function folder(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'ripcord-durable-'));
  cleanup.push(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }));
  return directory;
}
async function setup() {
  const directory = await folder();
  const lock = acquireInstanceLock(join(directory, 'lock.sqlite'));
  cleanup.push(() => { lock.release(); return Promise.resolve(); });
  const core = await openDurable({ file: join(directory, 'state.db'), lock, outcomes: ['ready', 'not_checked'], sleep: () => Promise.resolve(),
    redact: createRedactor(['secret-value']), clock: () => new Date('2030-01-01T00:00:00Z') });
  cleanup.push(() => core.close());
  core.ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01T08:00:00Z' });
  const item = core.ledger.addItem({ shift: 's', name: 'change', title: 'Change', payload: null });
  return { core, item: item.key, directory };
}
const success: Step = { id: 'a', run: () => ({ commit: 'abc' }) };

describe('epochs', () => {
  it('replays results and keeps verdicts final with redacted evidence', async () => {
    const { core, item } = await setup();
    let calls = 0;
    const steps: Step[] = [success, { id: 'b', run: prior => {
      expect(prior.a).toEqual({ commit: 'abc' });
      calls += 1;
      throw new Verdict({ reason: 'secret-value' });
    } }];
    expect(await execute(core, item, steps)).toMatchObject({ status: 'failed', evidence: { reason: '[redacted]' } });
    expect(await execute(core, item, steps)).toMatchObject({ status: 'failed', replayed: true });
    expect(calls).toBe(1);
    expect(await core.journal.list({ taskId: item, status: 'failed' })).toHaveLength(1);
  });
  it('retries crashes, poisons at the limit, and adopts an effect done on the last start', async () => {
    const { core, item } = await setup();
    let calls = 0;
    const crash: Step = { id: 'crash', run: () => { calls += 1; throw new Error('crash'); } };
    expect(await execute(core, item, [crash], { maxStarts: 2 })).toEqual({ status: 'poisoned', step: 'crash', evidence: 'crash' });
    expect(calls).toBe(2);
    expect(await core.journal.list({ taskId: item, status: 'failed' })).toHaveLength(0);
    let effect = false;
    const adopt: Step = { id: 'effect', reconcile: () => effect ? { commit: 'kept' } : undefined,
      run: () => { effect = true; throw new Error('died after effect'); } };
    expect(await execute(core, item, [adopt], { epoch: 'adopt', maxStarts: 1 })).toMatchObject({ status: 'succeeded', results: { effect: { commit: 'kept' } } });
    expect(core.ledger.startsOf(item, 'adopt', 'effect')).toBe(1);
    expect(core.ledger.events().some(event => event.kind === 'adopted')).toBe(true);
  });
  it('does not charge an outage or abort as a start, and reconciles either on resume', async () => {
    const { core, item } = await setup();
    const outage: Step = { id: 'a', run: () => { throw new Unavailable('secret-value service', 12); } };
    expect(await execute(core, item, [outage], { maxStarts: 1 })).toMatchObject({ status: 'unavailable', retryAfterMs: 12, evidence: '[redacted] service' });
    expect(core.ledger.startsOf(item, 'probe', 'a')).toBe(0);
    const controller = new AbortController();
    const abort: Step = { id: 'a', run: () => { controller.abort(); controller.signal.throwIfAborted(); return null; } };
    await expect(execute(core, item, [abort], { signal: controller.signal, maxStarts: 1 })).rejects.toThrow();
    expect(core.ledger.startsOf(item, 'probe', 'a')).toBe(0);
    const adopted: Step = { id: 'a', reconcile: () => 'finished', run: () => { throw new Error('must not rerun'); } };
    expect(await execute(core, item, [adopted], { maxStarts: 1 })).toMatchObject({ status: 'succeeded', results: { a: 'finished' } });
    expect(core.ledger.startsOf(item, 'probe', 'a')).toBe(0);
  });
  it.each([new Date(), new Error('not JSON'), Number.NaN, undefined, new Map(), Array(2)])('rejects non-JSON result %#', async invalid => {
    const { core, item } = await setup();
    const step: Step = { id: 'invalid', run: () => invalid as Json };
    expect(await execute(core, item, [step], { maxStarts: 1 })).toMatchObject({ status: 'poisoned' });
  });
  it('isolates simultaneous items and the same name in another shift', async () => {
    const { core, item } = await setup();
    core.ledger.startShift({ id: 'next', mode: 'live', baseCommit: 'new-base', plannedEnd: '2030-01-02' });
    const other = core.ledger.addItem({ shift: 'next', name: 'change', title: 'Change', payload: null });
    let calls = 0;
    const steps: Step[] = [{ id: 'a', run: async () => { await Promise.resolve(); calls += 1; return calls; } }];
    expect((await Promise.all([execute(core, item, steps), execute(core, other.key, steps)])).map(result => result.status)).toEqual(['succeeded', 'succeeded']);
    expect(calls).toBe(2);
    const replay = await execute(core, item, steps);
    expect(replay).toMatchObject({ status: 'succeeded', replayed: true });
    expect(calls).toBe(2);
    expect(core.ledger.events().some(event => event.kind === 'skipped')).toBe(true);
  });
});

function execute(core: Awaited<ReturnType<typeof openDurable>>, item: string, steps: readonly Step[], extra: Partial<RunStepsOptions> = {}) {
  return core.runSteps({ item, epoch: 'probe', steps, ...extra });
}

describe('attempts', () => {
  it('uses only journal verdicts for attempt numbers and feedback', async () => {
    const { core, item } = await setup();
    const seen: { attempt: number; feedback: Json | undefined }[] = [];
    const events: string[] = [];
    const run = () => core.runAttempts({ item, max: 3, onTreeEvent: event => { events.push(event.kind); },
      write: (attempt, feedback) => {
        seen.push({ attempt, feedback });
        return [success];
      },
      prove: attempt => [{ id: 'check', run: () => {
        if (attempt < 3) throw new Verdict({ red: attempt });
        return 'green';
      } }],
    });
    expect(await run()).toMatchObject({ status: 'verified', attempts: 3, results: { check: 'green' } });
    expect(seen).toEqual([{ attempt: 1, feedback: undefined }, { attempt: 2, feedback: { red: 1 } }, { attempt: 3, feedback: { red: 2 } }]);
    expect(events).toContain('verified');
    seen.length = 0;
    expect(await run()).toMatchObject({ status: 'verified', attempts: 3 });
    expect(seen).toEqual([{ attempt: 3, feedback: { red: 2 } }]);
  });
  it('does not enter the tree with no attempts left', async () => {
    const { core, item } = await setup();
    let calls = 0;
    const run = () => core.runAttempts({ item, max: 1, write: () => [{ id: 'bad', run: () => {
      calls += 1;
      throw new Verdict('red');
    } }], prove: () => [] });
    expect(await run()).toMatchObject({ status: 'exhausted', attempts: 1, evidence: 'red' });
    expect(await run()).toMatchObject({ status: 'exhausted', attempts: 1 });
    expect(calls).toBe(1);
    expect(await core.runAttempts({ item, max: 0, write: () => { throw new Error('no tree'); }, prove: () => [] }))
      .toEqual({ status: 'exhausted', attempts: 0, evidence: null, results: {} });
  });
  it.each(['poisoned', 'unavailable'] as const)('ends the tree on %s without spending an attempt', async status => {
    const { core, item } = await setup();
    let calls = 0;
    const outcome = await core.runAttempts({ item, max: 3, maxStarts: 2, write: () => [{ id: 'tool', run: () => {
      calls += 1;
      if (status === 'unavailable') throw new Unavailable('offline');
      throw new Error('crash');
    } }], prove: () => [] });
    expect(outcome).toMatchObject({ status, attempts: 0 });
    expect(calls).toBe(status === 'poisoned' ? 2 : 1);
    expect(await core.journal.list({ taskId: item, status: 'failed' })).toHaveLength(0);
  });
  it('waits for a running epoch before aborting the tree', async () => {
    const { core, item } = await setup();
    const controller = new AbortController();
    let start: () => void = () => undefined;
    let finish: () => void = () => undefined;
    const started = new Promise<void>(resolve => { start = resolve; });
    const finished = new Promise<void>(resolve => { finish = resolve; });
    let settled = false;
    const promise = core.runAttempts({ item, max: 1, signal: controller.signal,
      write: () => [{ id: 'slow', run: async () => { start(); await finished; return 'done'; } }], prove: () => [] });
    const observed = promise.then(() => { settled = true; }, () => { settled = true; });
    await started;
    controller.abort();
    await new Promise<void>(resolve => { setImmediate(resolve); });
    expect(settled).toBe(false);
    finish();
    await expect(promise).rejects.toThrow();
    await observed;
    expect(core.ledger.startsOf(item, 'write-1', 'slow')).toBe(0);
  });
});

describe('derived log and lessons', () => {
  it('escapes forged lines, redacts text, and terminates a torn line without rewriting', async () => {
    const { core, item, directory } = await setup();
    const file = join(directory, 'runs', 'night-shift.log');
    const log = new ShiftLog(file, createRedactor(['secret-value']));
    const event = core.ledger.appendEvent({ shift: 's', item, kind: 'test', level: 'INFO',
      message: 'secret-value\nINFO forged\u001b[2J' });
    log.append(event, 'title\nINFO fake');
    const first = await readFile(file, 'utf8');
    expect(first.split('\n')).toHaveLength(2);
    expect(first).toContain('title\\u000aINFO fake');
    expect(first).not.toContain('secret-value');
    await writeFile(file, first + 'torn');
    log.append(event, 'normal');
    const after = await readFile(file, 'utf8');
    expect(after.startsWith(first + 'torn\n')).toBe(true);
    expect(after.split('\n')).toHaveLength(4);
  });
  it('builds resume numbers from the journal, not from log text', async () => {
    const { core, item, directory } = await setup();
    await execute(core, item, [success, { id: 'b', run: () => { throw new Unavailable('offline'); } }]);
    const log = new ShiftLog(join(directory, 'resume.log'));
    await log.resume({ ...core, shift: 's', epochs: { probe: ['a', 'b'] }, maxAttempts: 3 });
    const lines = (await readFile(log.file, 'utf8')).trimEnd().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('RESUME   RESUMING INTERRUPTED SHIFT s');
    expect(lines[1]).toContain('RESUME   change continues at step 2 of 2 (b) of probe, 1 finished step will not run again');
  });
  it.each([{ pr: 7095, label: '#7095' }, { pr: null, label: 'abcdef0123' }])('names a resumed change by its public reference: $label', async ({ pr, label }) => {
    const { core, directory } = await setup();
    const item = core.ledger.addItem({ shift: 's', name: 'c-abcdef0123', title: 'Change',
      payload: { change: { pr, commit: 'abcdef0123'.repeat(4) } } }).key;
    await execute(core, item, [success, { id: 'b', run: () => { throw new Unavailable('offline'); } }]);
    const log = new ShiftLog(join(directory, 'references.log'));
    await log.resume({ ...core, shift: 's', epochs: { probe: ['a', 'b'] }, maxAttempts: 3 });
    expect(await readFile(log.file, 'utf8')).toContain(`RESUME   ${label} continues at step 2`);
  });
  it('deduplicates lessons after reopen and recalls only shared files with strict limits', async () => {
    const directory = await folder();
    const file = join(directory, 'lessons.sqlite');
    const lessons = await Lessons.open(file);
    const original = await lessons.remember({ key: 'one', files: ['a.ts'], text: 'remember\nthis\u0000' });
    expect((await Promise.all([1, 2].map(() => lessons.remember({ key: 'one', files: ['a.ts'], text: 'changed' })))).map(lesson => lesson.id))
      .toEqual([original.id, original.id]);
    for (let n = 0; n < 4; n += 1) await lessons.remember({ key: `lesson-${String(n)}`, files: ['a.ts'], text: 'x'.repeat(500) });
    await lessons.remember({ key: 'other', files: ['b.ts'], text: 'unrelated' });
    await lessons.close();
    const reopened = await Lessons.open(file);
    try {
      expect((await reopened.remember({ key: 'one', files: [], text: 'changed' })).id).toBe(original.id);
      const recalled = await reopened.recall(['a.ts'], 99);
      expect(recalled).toHaveLength(3);
      expect(recalled.every(lesson => lesson.text.length <= 400 && lesson.files.includes('a.ts'))).toBe(true);
      expect(await reopened.recall(['missing'])).toEqual([]);
      expect(await reopened.recall(['a.ts'], 0)).toEqual([]);
      expect(original.text).toBe('rememberthis');
    } finally { await reopened.close(); }
  });
});

describe('ledger event listeners', () => {
  it('rolls back a closure when its outcome insert fails and closes exactly once after reopening', async () => {
    const file = join(await folder(), 'closure.db');
    const outcome = { level: 'INFO' as const, message: 'Checked.', data: { word: 'READY' } };
    const ledger = new Ledger(file, { outcomes: ['ready', 'not_checked'] });
    const notified: DurableEvent[] = [];
    ledger.onEvent(event => { notified.push(event); });
    try {
      ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
      ledger.addItem({ shift: 's', name: 'change', title: 'Change', payload: null });
      ledger.database.exec("CREATE TRIGGER refuse_outcome BEFORE INSERT ON event WHEN NEW.kind='outcome' BEGIN SELECT RAISE(ABORT,'outcome refused'); END");
      expect(() => { ledger.closeItem('s/change', 'ready', 'Checked.', outcome); }).toThrow('outcome refused');
      expect(ledger.requireItem('s/change').closed).toBeNull();
      expect(ledger.events()).toEqual([]);
      expect(notified).toEqual([]);
    } finally { ledger.close(); }
    const reopened = new Ledger(file, { outcomes: ['ready', 'not_checked'] });
    try {
      expect(reopened.requireItem('s/change').closed).toBeNull();
      reopened.database.exec('DROP TRIGGER refuse_outcome');
      reopened.closeItem('s/change', 'ready', 'Checked.', outcome);
      reopened.closeItem('s/change', 'ready', 'Repeated.', outcome);
      reopened.closeItem('s/change', 'not_checked', 'Different.', outcome);
      expect(reopened.requireItem('s/change')).toMatchObject({ outcome: 'ready', reason: 'Checked.' });
      expect(reopened.requireItem('s/change').closed).not.toBeNull();
      expect(reopened.events(0, { kind: 'closed' })).toHaveLength(1);
      expect(reopened.events(0, { kind: 'outcome' })).toMatchObject([{ message: 'Checked.', data: { word: 'READY' } }]);
    } finally { reopened.close(); }
  });
  it('commits completion payloads and events with the closure, or rolls them all back', async () => {
    const ledger = new Ledger(join(await folder(), 'completion.db'), { outcomes: ['not_checked'] });
    try {
      ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
      ledger.addItem({ shift: 's', name: 'change', title: 'Change', payload: { pending: true } });
      ledger.addItem({ shift: 's', name: 'comparison', title: 'Comparison', payload: null });
      const snapshots: { kind: string; payload: unknown; outcome: string | null; events: string[] }[] = [];
      ledger.onEvent(event => {
        ledger.assertOutsideTransaction();
        snapshots.push({ kind: event.kind, payload: ledger.requireItem('s/change').payload,
          outcome: ledger.requireItem('s/comparison').outcome, events: ledger.events().map(row => row.kind) });
      });
      const completion = { updates: [{ key: 's/change', payload: { pending: false } }],
        events: [{ shift: 's', item: 's/comparison', kind: 'compared', level: 'INFO' as const, message: 'Compared.' }] };
      ledger.database.exec("CREATE TRIGGER refuse_comparison BEFORE INSERT ON event WHEN NEW.kind='compared' BEGIN SELECT RAISE(ABORT,'comparison refused'); END");
      expect(() => { ledger.closeItem('s/comparison', 'not_checked', 'Done.', undefined, completion); }).toThrow('comparison refused');
      expect(ledger.requireItem('s/change').payload).toEqual({ pending: true });
      expect(ledger.requireItem('s/comparison').closed).toBeNull();
      expect(ledger.events()).toEqual([]);
      expect(snapshots).toEqual([]);
      ledger.database.exec('DROP TRIGGER refuse_comparison');
      ledger.closeItem('s/comparison', 'not_checked', 'Done.', undefined, completion);
      expect(snapshots).toEqual(['closed', 'compared'].map(kind => ({ kind, payload: { pending: false },
        outcome: 'not_checked', events: ['closed', 'compared'] })));
      ledger.closeItem('s/comparison', 'not_checked', 'Repeated.', undefined,
        { ...completion, updates: [{ key: 's/change', payload: { pending: true } }] });
      expect(ledger.requireItem('s/change').payload).toEqual({ pending: false });
      expect(snapshots).toHaveLength(2);
    } finally { ledger.close(); }
  });
  it('commits both closure events before notifying listeners, closed first and outcome second', async () => {
    const file = join(await folder(), 'closure-events.db');
    const snapshots: { kind: string; stored: unknown[]; outcome: unknown }[] = [];
    const ledger = new Ledger(file, { outcomes: ['ready'], redact: createRedactor(['secret-value']) });
    try {
      ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
      ledger.addItem({ shift: 's', name: 'change', title: 'Change', payload: null });
      ledger.onEvent(event => {
        ledger.assertOutsideTransaction();
        const reader = new DatabaseSync(file);
        try {
          snapshots.push({ kind: event.kind, stored: reader.prepare('SELECT kind FROM event ORDER BY sequence').all().map(row => row.kind),
            outcome: reader.prepare('SELECT outcome FROM work_item WHERE key=?').get('s/change')?.outcome });
        } finally { reader.close(); }
      });
      ledger.closeItem('s/change', 'ready', 'secret-value', { level: 'INFO', message: 'secret-value', data: { text: 'secret-value' } });
      expect(snapshots).toEqual([
        { kind: 'closed', stored: ['closed', 'outcome'], outcome: 'ready' },
        { kind: 'outcome', stored: ['closed', 'outcome'], outcome: 'ready' },
      ]);
      expect(ledger.events(0, { kind: 'outcome' })).toMatchObject([{ shift: 's', item: 's/change', message: '[redacted]', data: { text: '[redacted]' } }]);
    } finally { ledger.close(); }
  });
  it('notifies after event and closure commits, with redacted values', async () => {
    const file = join(await folder(), 'events.db');
    const snapshots: { event: DurableEvent; stored: unknown; closed: unknown }[] = [];
    const ledger = new Ledger(file, { outcomes: ['ready'], redact: createRedactor(['secret-value']), onEvent: event => {
      ledger.transaction(() => undefined);
      const reader = new DatabaseSync(file);
      try {
        snapshots.push({ event,
          stored: reader.prepare('SELECT message FROM event WHERE sequence=?').get(event.sequence)?.message,
          closed: reader.prepare('SELECT outcome FROM work_item WHERE key=?').get('s/item')?.outcome });
      } finally { reader.close(); }
    } });
    try {
      ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
      const item = ledger.addItem({ shift: 's', name: 'item', title: 'Item', payload: null }).key;
      const appended = ledger.appendEvent({ shift: 's', item, kind: 'test', level: 'INFO', message: 'secret-value', data: { text: 'secret-value' } });
      ledger.closeItem(item, 'ready', 'secret-value');
      ledger.closeItem(item, 'ready', 'already closed');
      expect(snapshots).toHaveLength(2);
      expect(snapshots[0]).toEqual({ event: appended, stored: '[redacted]', closed: null });
      expect(snapshots[0]?.event.data).toEqual({ text: '[redacted]' });
      expect(snapshots[1]).toMatchObject({ event: { kind: 'closed', message: '[redacted]' }, stored: '[redacted]', closed: 'ready' });
      expect(() => ledger.appendEvent({ shift: 'missing', kind: 'invalid', level: 'INFO', message: 'rollback' })).toThrow();
      expect(snapshots).toHaveLength(2);
      expect(ledger.events()).toHaveLength(2);
    } finally { ledger.close(); }
  });
  it.each([new Error('secret-value'), undefined, 'secret-value'])('isolates listener failures %# without notifying for warnings', async failure => {
    let calls = 0;
    const ledger = new Ledger(join(await folder(), 'events.db'), { outcomes: ['ready'], onEvent: () => {
      calls += 1;
      if (failure instanceof Error) throw failure;
      throw new Error('Listener failed', { cause: failure });
    } });
    try {
      ledger.startShift({ id: 's', mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-01' });
      const item = ledger.addItem({ shift: 's', name: 'item', title: 'Item', payload: null }).key;
      expect(() => ledger.appendEvent({ shift: 's', item, kind: 'test', level: 'INFO', message: 'event' })).not.toThrow();
      expect(() => { ledger.closeItem(item, 'ready', 'done'); }).not.toThrow();
      expect(calls).toBe(2);
      expect(ledger.requireItem(item).outcome).toBe('ready');
      const events = ledger.events();
      expect(events.map(event => event.level)).toEqual(['INFO', 'WARN', 'INFO', 'WARN']);
      expect(events[1]).toMatchObject({ shift: 's', item, data: { sequence: events[0]?.sequence } });
      expect(events[3]).toMatchObject({ shift: 's', item, data: { sequence: events[2]?.sequence } });
      expect(JSON.stringify(events)).not.toContain('secret-value');
    } finally { ledger.close(); }
  });
});

describe('ledger', () => {
  it('keeps the shift base and deadline pinned across resumes', async () => {
    const { core } = await setup();
    const before = core.ledger.requireShift('s');
    expect(core.ledger.resumeShift('s')).toEqual({ ...before, resumes: 1 });
    expect(() => core.ledger.database.prepare('UPDATE shift SET base_commit=? WHERE id=?').run('changed', 's')).toThrow('immutable');
    expect(() => core.ledger.database.prepare('UPDATE shift SET planned_end=? WHERE id=?').run('later', 's')).toThrow('immutable');
  });
  it('orders the queue, excludes held and postponed work, and never reopens an item', async () => {
    const { core, item } = await setup();
    const high = core.ledger.addItem({ shift: 's', name: 'high', title: 'High', payload: { n: 1 }, priority: 4 });
    const future = core.ledger.addItem({ shift: 's', name: 'later', title: 'Later', payload: null, priority: 9,
      notBefore: '2030-01-02T00:00:00Z' });
    expect(core.ledger.nextOpen()?.key).toBe(high.key);
    const release = core.ledger.holdItem(high.key);
    expect(core.ledger.nextOpen()?.key).toBe(item);
    release();
    core.ledger.closeItem(high.key, 'ready', 'done');
    expect(core.ledger.addItem({ shift: 's', name: 'high', title: 'Replacement', payload: null })).toEqual(core.ledger.requireItem(high.key));
    expect(core.ledger.requireItem(high.key).title).toBe('High');
    core.ledger.postpone(item, '2030-01-03T00:00:00Z', 'wait');
    expect(core.ledger.nextOpen()).toBeUndefined();
    expect(core.ledger.nextOpen('2030-01-02T00:00:00Z')?.key).toBe(future.key);
    expect(core.ledger.events().filter(event => event.kind === 'closed')).toHaveLength(1);
    core.ledger.closeItem(high.key, 'not_checked', 'cannot reopen');
    expect(core.ledger.requireItem(high.key).outcome).toBe('ready');
    expect(() => { core.ledger.closeItem(item, 'invented', 'no'); }).toThrow('Unknown outcome');
  });
  it('rolls back changes and keeps events append-only', async () => {
    const { core, item } = await setup();
    expect(() => core.ledger.transaction(() => {
      core.ledger.postpone(item, '2030-01-03', 'temporary');
      throw new Error('rollback');
    })).toThrow('rollback');
    expect(core.ledger.requireItem(item).notBefore).toBeNull();
    core.ledger.appendEvent({ shift: 's', item, kind: 'test', level: 'INFO', message: 'secret-value', data: { secret: 'secret-value' } });
    expect(core.ledger.events()[0]?.message).toBe('[redacted]');
    expect(() => core.ledger.database.prepare('UPDATE event SET message=?').run('forged')).toThrow('append-only');
    expect(() => core.ledger.database.prepare('DELETE FROM event').run()).toThrow('append-only');
    expect(() => core.ledger.transaction(() => core.journal.list())).toThrow('inside ledger transactions');
  });
  it('counts reservations, enforces caps atomically, and settles only once', async () => {
    const { core, item } = await setup();
    core.ledger.reserve({ id: 'run-1', item, source: 'tirion', capMicros: 80, budgetMicros: 100 });
    expect(core.ledger.spentMicros('s')).toBe(80);
    expect(() => { core.ledger.reserve({ id: 'run-2', item, source: 'omega', capMicros: 21, budgetMicros: 100 }); }).toThrow('Other work has reserved the rest of the budget');
    core.ledger.settle('run-1', 25);
    core.ledger.reserve({ id: 'run-2', item, source: 'omega', capMicros: 75, budgetMicros: 100 });
    expect(core.ledger.spentMicros('s')).toBe(100);
    expect(() => { core.ledger.settle('run-1', 0); }).toThrow('already settled');
    expect(() => { core.ledger.settle('run-2', 0.5); }).toThrow('Invalid');
  });
  it('refuses a schema written by newer code', async () => {
    const file = join(await folder(), 'new.db');
    const database = new DatabaseSync(file);
    database.exec('PRAGMA user_version=100');
    database.close();
    expect(() => new Ledger(file, { outcomes: [] })).toThrow('schema');
  });
  it('releases an exclusive lock without file cleanup', async () => {
    const file = join(await folder(), 'lock.db');
    const lock = acquireInstanceLock(file);
    expect(() => acquireInstanceLock(file)).toThrow(AlreadyRunningError);
    lock.release();
    const next = acquireInstanceLock(file);
    next.release();
    expect(() => { lock.assertHeld(); }).toThrow('released');
  });
});
