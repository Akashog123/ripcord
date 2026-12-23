import { join } from 'node:path';
import { expect, it } from 'vitest';
import { Ledger } from '../src/durable/ledger.js';
import { acquireInstanceLock } from '../src/durable/instance-lock.js';
import { outcomes } from '../src/cli/stored.js';
import { statusLines } from '../src/cli/status.js';
import { presentLog } from '../src/cli/night-log.js';
import { runCli } from '../src/cli/commands.js';
import { localDate, localTime } from '../src/cli/presentation.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

it('describes stored work, settled spend and reservations in local time without internal codes', async () => {
  await withDirectory(root => {
    let now = new Date('2026-12-22T21:00:00Z');
    using ledger = new Ledger(join(root, 'state.db'), { outcomes, clock: () => now });
    const shift = ledger.startShift({ id: 'abcdefab-1234-1234-1234-abcdef123456', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date(now.getTime() + 6 * 3_600_000) });
    ledger.appendEvent({ shift: shift.id, kind: 'shift-started', level: 'INFO', message: 'Settings recorded.', data: { repo: 'owner/repo' } });
    ledger.appendEvent({ shift: shift.id, kind: 'program-start', level: 'INFO', message: 'Crew started.', data: { budgetMicros: 40_000_000 } });
    const item = ledger.addItem({ shift: shift.id, name: 'c-0123456789', title: 'A title', payload: { change: { pr: 6845 } } });
    ledger.reserve({ id: 'paid', item: item.key, source: 'tirion', capMicros: 7_000_000, budgetMicros: 40_000_000 });
    ledger.settle('paid', 6_200_000);
    ledger.reserve({ id: 'open', item: item.key, source: 'tirion', capMicros: 5_000_000, budgetMicros: 40_000_000 });
    ledger.appendEvent({ shift: shift.id, item: item.key, kind: 'started', level: 'INFO', message: 'Started prove-1/suite', data: { epoch: 'prove-1', step: 'suite' } });
    now = new Date(now.getTime() + 40_000);
    const lines = statusLines(ledger, shift, now, true), text = lines.join('\n');
    expect(text).toContain(`Night ${localDate(shift.started)}-${localTime(shift.started).replace(':', '')} on owner/repo`);
    expect(text).toContain('running since');
    expect(text).toContain('$6.20 spent of $40.00, up to $5.00 more reserved');
    expect(text).toContain('#6845  the full suite runs, attempt 1, since 40 s');
    expect(text).not.toMatch(/abcdefab|prove-1|not_checked|survey\/baseline|T21:/u);
    expect(lines.length).toBeLessThanOrEqual(25);
    expect(lines.every(line => line.length <= 100)).toBe(true);
    const stopped = statusLines(ledger, shift, now, false).join('\n');
    expect(stopped).toContain('stopped without an end at');
    expect(stopped).toContain('1 change was open.');
    expect(stopped.split('\n')).toContain('npx ripcord start goes on with it.');
    expect(stopped.split('\n').every(line => line.length <= 100)).toBe(true);
    expect(stopped).not.toContain('#6845');
    ledger.endShift(shift.id);
    expect(statusLines(ledger, ledger.requireShift(shift.id), now, true).join('\n')).toContain('ended at');
    return Promise.resolve();
  });
});
it('uses only visible log events and omits an empty reservation', async () => {
  await withDirectory(root => {
    using ledger = new Ledger(join(root, 'state.db'), { outcomes });
    const shift = ledger.startShift({ id: 'night', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date(Date.now() + 60_000) });
    ledger.appendEvent({ shift: shift.id, kind: 'take', level: 'INFO', message: 'A visible change.' });
    ledger.appendEvent({ shift: shift.id, kind: 'finished', level: 'INFO', message: 'Hidden duplicate.' });
    ledger.appendEvent({ shift: shift.id, kind: 'folder-retained', level: 'WARN', message: 'Folder remains.' });
    const text = statusLines(ledger, shift).join('\n');
    expect(text).toContain('TAKE  A visible change.');
    expect(text).not.toContain('Hidden duplicate.');
    expect(text).toContain('WARN  Folder remains.');
    expect(text).not.toContain('WARN  WARN');
    expect(text).not.toContain('more reserved');
    return Promise.resolve();
  });
});
it('does not mistake an undo lock for a running crew after ten minutes without a shift event', async () => {
  await withDirectory(root => {
    let now = new Date('2026-12-22T21:00:00Z');
    using ledger = new Ledger(join(root, 'state.db'), { outcomes, clock: () => now });
    const shift = ledger.startShift({ id: 'stopped', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date(now.getTime() + 3_600_000) });
    const item = ledger.addItem({ shift: shift.id, name: 'c-0123456789', title: 'Fixture', payload: { change: { pr: 12 } } });
    ledger.appendEvent({ shift: shift.id, item: item.key, level: 'INFO', kind: 'started', message: 'Started', data: { epoch: 'prove-1', step: 'suite' } });
    now = new Date(now.getTime() + 599_999);
    expect(statusLines(ledger, shift, now, true).join('\n')).toContain('running since');
    now = new Date(now.getTime() + 1);
    const stale = statusLines(ledger, shift, now, true).join('\n');
    expect(stale).toContain('stopped without an end');
    expect(stale).toContain('npx ripcord start goes on with it.');
    expect(stale).not.toContain('#12');
    ledger.appendEvent({ shift: shift.id, level: 'INFO', kind: 'heartbeat', message: 'Still working', data: null });
    expect(statusLines(ledger, shift, now, true).join('\n')).toContain('running since');
    expect(statusLines(ledger, shift, now, false).join('\n')).toContain('stopped without an end');
    return Promise.resolve();
  });
});
it.each([
  ['ready', 'ready', 'ready'],
  ['unwitnessed', 'without a test that notices', 'without a test that notices'],
  ['tangled', 'needs other undos first', 'need other undos first'],
  ['brings_back', 'would bring back a known flaw', 'would bring back known flaws'],
  ['gave_up', 'given up', 'given up'],
  ['not_checked', 'not checked', 'not checked'],
])('uses the right meaning of %s in the screen log and singular and plural counts', async (outcome, singular, plural) => {
  expect(presentLog(`Result: ${outcome}.`)).toBe(`Result: ${singular}.`);
  await withDirectory(root => {
    using ledger = new Ledger(join(root, 'state.db'), { outcomes });
    const shift = ledger.startShift({ id: 'outcomes', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date(Date.now() + 3_600_000) });
    for (const [index, label] of [singular, plural].entries()) {
      const item = ledger.addItem({ shift: shift.id, name: `c-000000000${String(index)}`, title: 'Fixture change', payload: null });
      ledger.closeItem(item.key, outcome, 'Fixture complete.');
      const lines = statusLines(ledger, shift, new Date(), true);
      expect(lines.join(' ')).toContain(`${String(index + 1)} ${label}`);
      expect(lines.every(line => line.length <= 100)).toBe(true);
      expect(lines.length).toBeLessThanOrEqual(25);
    }
    return Promise.resolve();
  });
});
it.each(['missing', 'empty'])('shows preparation while the lock is held with a %s ledger', async state => {
  await withDirectory(async cwd => {
    using lock = acquireInstanceLock(join(cwd, '.ripcord', 'instance.lock'));
    lock.assertHeld();
    if (state !== 'missing') {
      using ledger = new Ledger(join(cwd, '.ripcord', 'state.db'), { outcomes });
      expect(ledger.openShift('live')).toBeUndefined();
    }
    const io = terminal();
    expect(await runCli(['status'], { cwd, env: {}, terminal: io.output })).toBe(0);
    expect(io.lines).toEqual(['Ripcord is running, but no night is open yet. See runs/night-shift.log.']);
  });
});
it('shows the last ended night while the crew still holds the lock', async () => {
  await withDirectory(async cwd => {
    using lock = acquireInstanceLock(join(cwd, '.ripcord', 'instance.lock'));
    lock.assertHeld();
    using ledger = new Ledger(join(cwd, '.ripcord', 'state.db'), { outcomes });
    ledger.startShift({ id: 'old', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: new Date() });
    ledger.endShift('old');
    const io = terminal();
    expect(await runCli(['status'], { cwd, env: {}, terminal: io.output })).toBe(0);
    expect(io.lines[0]).toBe('Ripcord is running, but no night is open right now. This is the last one:');
    expect(io.lines).toContain('Ripcord is still working in this folder.');
    expect(io.lines.join('\n')).toContain(`ended at ${localTime(ledger.requireShift('old').ended ?? '')}`);
    expect(io.lines.join('\n')).toContain('Base ' + 'a'.repeat(40));
    expect(io.lines.length).toBeLessThanOrEqual(25);
    expect(io.lines.every(line => line.length <= 100)).toBe(true);
  });
});
it('makes an empty folder useful without creating a night', async () => {
  await withDirectory(async cwd => {
    const io = terminal();
    expect(await runCli(['status'], { cwd, env: {}, terminal: io.output })).toBe(0);
    expect(io.lines).toEqual(['No night yet. Start one with npx ripcord start.']);
  });
});
