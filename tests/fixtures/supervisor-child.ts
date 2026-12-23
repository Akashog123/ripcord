import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { acquireInstanceLock, openDurable } from '../../src/durable/index.js';
import { sendMessage, stopRequests } from '../../src/cli/night.js';

const root = process.cwd();
const state = join(root, '.ripcord');
await mkdir(state, { recursive: true });
const startsFile = join(root, 'starts.jsonl');
let previous = '';
try { previous = await readFile(startsFile, 'utf8'); }
catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error; }
const count = previous.trim().split('\n').filter(Boolean).length + 1;
const shiftIndex = process.argv.indexOf('--shift');
const pinned = shiftIndex >= 0 ? process.argv[shiftIndex + 1] : undefined;
await appendFile(startsFile, JSON.stringify({ pid: process.pid, shift: pinned ?? null, args: process.argv.slice(2) }) + '\n');
const mode = process.env.RIPCORD_FIXTURE_MODE;
if (mode === 'crash-six') process.exit(7);
const lock = acquireInstanceLock(join(state, 'instance.lock'));
const durable = await openDurable({ lock, file: join(state, 'state.db'), outcomes: ['not_checked'] });
const controller = new AbortController();
const release = stopRequests(controller);
const hold = setInterval(() => undefined, 1000);
try {
  const ledger = durable.ledger;
  const shift = pinned ? ledger.requireShift(pinned) : ledger.openShift('live') ?? ledger.startShift({ id: 'fixture-night', mode: 'live',
    baseCommit: 'a'.repeat(40), plannedEnd: new Date(Date.now() + 3_600_000) });
  if (pinned && shift.ended === null) ledger.resumeShift(pinned);
  await sendMessage({ type: 'shift', id: shift.id });
  await writeFile(join(root, 'current.json'), JSON.stringify({ pid: process.pid, count, shift: shift.id }));
  if ((mode === 'crash-once' || mode === 'closed-crash') && count === 1) {
    if (mode === 'closed-crash') ledger.endShift(shift.id);
    process.kill(process.pid, 'SIGKILL');
  }
  if (mode === 'wait') {
    await new Promise<void>(resolve => {
      if (controller.signal.aborted) resolve();
      else controller.signal.addEventListener('abort', () => { resolve(); }, { once: true });
    });
    ledger.appendEvent({ shift: shift.id, level: 'INFO', kind: 'stopped', message: 'Stopped once.' });
  } else if (shift.ended === null) ledger.endShift(shift.id);
  await writeFile(join(root, 'report.md'), `Shift ${shift.id}; stopped: ${String(controller.signal.aborted)}\n`);
} finally { clearInterval(hold); release(); await durable.close(); lock.release(); }
await sendMessage({ type: 'ended', code: controller.signal.aborted ? 130 : 0 });
process.exitCode = controller.signal.aborted ? 130 : 0;
process.disconnect();
