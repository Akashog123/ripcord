import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

await import(new URL('./durable-loader.ts', import.meta.url).href);
const { startSupervisor } = await import('../../src/cli/supervisor.js');
const { unreportedShift } = await import('../../src/cli/report-repair.js');
const { locations } = await import('../../src/cli/paths.js');
const { runCli } = await import('../../src/cli/commands.js');
const { mainsSleepSeconds } = await import('../../src/cli/doctor.js');
const { Ledger } = await import('../../src/durable/ledger.js');
const { acquireInstanceLock } = await import('../../src/durable/instance-lock.js');
const { outcomes } = await import('../../src/cli/stored.js');
const { undoCard } = await import('../../src/cli/undo.js');
const { makeCard } = await import('./report-night.js');
function io() {
  const lines: string[] = [];
  return { lines, output: { interactive: false, write(text: string) { lines.push(text); }, question: () => Promise.resolve('') } };
}
function crew(code: number, before: () => void = () => undefined): ChildProcess {
  const events = new EventEmitter();
  queueMicrotask(() => { before(); events.emit('message', { type: 'ended', code }); events.emit('exit', code, null); events.emit('disconnect'); });
  return Object.assign(events, { connected: true, kill: () => true, send: () => true }) as unknown as ChildProcess;
}
async function withRoot(check: (cwd: string) => Promise<void>): Promise<void> {
  const cwd = await mkdtemp(join(tmpdir(), 'ripcord-state-'));
  try { await check(cwd); } finally { await rm(cwd, { recursive: true, force: true }); }
}
await withRoot(async cwd => {
  const paths = locations(cwd, {}), output = io();
  using lock = acquireInstanceLock(join(paths.state, 'instance.lock'));
  lock.assertHeld();
  assert.equal(await runCli(['status'], { cwd, env: {}, terminal: output.output }), 0);
  assert.deepEqual(output.lines, ['Ripcord is running, but no night is open yet. See runs/night-shift.log.']);
});
console.log('PASS status during preparation');
await withRoot(async cwd => {
  const paths = locations(cwd, {}), output = io(), calls: string[][] = [];
  using ledger = new Ledger(join(paths.state, 'state.db'), { outcomes });
  ledger.startShift({ id: 'old', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date() });
  ledger.endShift('old');
  assert.equal(unreportedShift(paths), 'old');
  assert.equal(await startSupervisor({ paths, env: {}, terminal: output.output, hours: '1' }, {
    spawn: args => { calls.push(args); return crew(0); }, preflight: () => Promise.resolve(true),
  }), 0);
  assert.deepEqual(calls, [['--shift', 'old'], ['--hours', '1']]);
  ledger.appendEvent({ shift: 'old', kind: 'final-report', level: 'INFO', message: 'Reports done.' });
  assert.equal(unreportedShift(paths), null);
});
console.log('PASS closed-night report repair before a new night and final-report detection');
await withRoot(async cwd => {
  const output = io();
  let now = Date.now();
  const end = now + 1000;
  assert.equal(await startSupervisor({ paths: locations(cwd, {}), env: {}, terminal: output.output }, {
    now: () => now, readShift: () => ({ id: 'busy', end: new Date(end).toISOString() }),
    spawn: () => crew(3, () => { now = end; }),
  }), 3);
  assert.equal(output.lines.at(-1), 'Another process still holds this night; see npx ripcord status.');
});
console.log('PASS busy night at planned end');
await withRoot(async cwd => {
  const output = io();
  assert.equal(await startSupervisor({ paths: locations(cwd, {}), env: {}, terminal: output.output }, {
    spawn: () => crew(0, () => { process.emit('SIGINT'); }), preflight: () => Promise.resolve(true),
  }), 0);
  assert.equal(output.lines.at(-1), 'The night has ended. Report: runs/MORNING_REPORT.md');
});
console.log('PASS clean close racing Ctrl+C');
const base = 'a'.repeat(40), final = 'b'.repeat(40);
const card = makeCard(1, 'ready', { base, final, pull: { number: 1, url: 'https://github.com/test/repo/pull/1', draft: false } });
await assert.rejects(undoCard(card, base, 'main', true, {
  advisoryHistory: () => ({ ids: [], unchecked: [], started: '2030-01-01T00:00:00Z' }),
  publishedAdvisories: () => Promise.resolve([]),
  pull: () => Promise.resolve({ state: 'MERGED', headRefOid: final, baseRefName: 'main' }),
  gate: () => Promise.resolve('OK'), main: () => Promise.resolve(base), checkMerge: () => Promise.resolve(), ready: () => Promise.resolve(),
  merge: () => Promise.reject(new Error('Must not merge')), mergeCommit: () => Promise.resolve(final), firstParent: () => Promise.resolve(final),
  testedMain: () => Promise.resolve(base), recordMerge: () => Promise.resolve(),
}, io().output, 'unknown', { cards: [], pendingCards: [], repo: 'unknown' }), { exitCode: 3, message: `Merged, but main had moved to ${final}. This combination was not tested: run the suite on main now.` });
assert.equal(mainsSleepSeconds('Min 0x00000000 Max 0xffffffff Increment 0x00000001 AC 0x00000708 DC 0x00000384'), 1800);
console.log('PASS already-merged parent check and real powercfg value order');
