import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { lessonFacts, outageFacts, restartFacts, workingMinutes } from '../src/report/collect-history.js';
import type { DurableEvent } from '../src/durable/ledger.js';
import { Lessons } from '../src/durable/lessons.js';
import { makeCard } from './fixtures/report-night.js';
import { withDirectory } from './fixtures/repo.js';

function event(minute: number, kind: string, data: DurableEvent['data'] = null, item = 'night/c-aaaaaaaaa1'): DurableEvent {
  return { sequence: minute, time: new Date(Date.UTC(2030, 0, 1, 0, minute)).toISOString(), shift: 'night',
    level: 'INFO', kind, message: kind, ...(item ? { item } : {}), data };
}
it('uses the last heartbeat before a resume and only the recorded open item and step', () => {
  expect(restartFacts([event(0, 'heartbeat'), event(5, 'resumed', { items: [{ item: 'night/c-aaaaaaaaa1', step: 'rewrite' }] })]))
    .toEqual([{ at: event(5, '').time, downMinutes: 5, item: 'night/c-aaaaaaaaa1', step: 'rewrite' }]);
  expect(restartFacts([event(10, 'resumed')])).toEqual([{ at: event(10, '').time, downMinutes: null, item: 'night/c-aaaaaaaaa1', step: null }]);
  expect(restartFacts([event(0, 'heartbeat'), event(2, 'resumed', { items: [{ item: 'a' }, { item: 'b' }] }, '')])[0])
    .toMatchObject({ downMinutes: 2, item: null, step: null });
});
it('counts each outage from its first failure, uses structured service names and unions overlaps', () => {
  const row = { epoch: 'prove-1', step: 'sonar', service: 'SonarQube' };
  expect(outageFacts([event(0, 'unavailable', row), event(2, 'unavailable', row),
    event(1, 'unavailable', row, 'night/other'), event(6, 'finished', row), event(8, 'adopted', row, 'night/other')]))
    .toEqual([{ service: 'SonarQube', minutes: 8, from: event(0, '').time, to: event(8, '').time }]);
  expect(outageFacts([event(1, 'unavailable', row), event(8, 'finished', row)], event(6, '').time))
    .toEqual([{ service: 'SonarQube', minutes: null, from: event(1, '').time }]);
  const raw = event(1, 'unavailable', { epoch: 'write-1', step: 'rewrite' });
  raw.message = 'rewrite unavailable: GitHub is unreachable';
  expect(outageFacts([raw])).toEqual([{ service: 'GitHub', minutes: null, from: raw.time }]);
  expect(outageFacts([event(1, 'unavailable', row), event(8, 'finished', { ...row, step: 'publish' })]))
    .toEqual([{ service: 'SonarQube', minutes: null, from: event(1, '').time }]);
});
it('keeps gaps and open outages separate even for the same service', () => {
  const row = { epoch: 'prove-1', step: 'sonar', service: 'SonarQube' };
  expect(outageFacts([event(0, 'unavailable', row), event(2, 'finished', row),
    event(4, 'unavailable', row), event(6, 'adopted', row), event(8, 'unavailable', row)]))
    .toEqual([
      { service: 'SonarQube', minutes: 2, from: event(0, '').time, to: event(2, '').time },
      { service: 'SonarQube', minutes: 2, from: event(4, '').time, to: event(6, '').time },
      { service: 'SonarQube', minutes: null, from: event(8, '').time },
    ]);
  expect(outageFacts([{ ...event(0, 'unavailable', row), time: 'invalid' }, event(2, 'finished', row)]))
    .toEqual([{ service: 'SonarQube', minutes: null }]);
  for (const time of ['invalid', event(0, '').time]) {
    expect(outageFacts([event(1, 'unavailable', row), { ...event(2, 'finished', row), time }]))
      .toEqual([{ service: 'SonarQube', minutes: null, from: event(1, '').time }]);
  }
});
it('unions measured work intervals and never invents zero for missing or unfinished work', () => {
  const row = { epoch: 'write-1', step: 'rewrite' };
  expect(workingMinutes([event(0, 'started', row), event(2, 'started', row, 'night/other'),
    event(6, 'finished', row), event(8, 'unavailable', row, 'night/other')])).toBe(8);
  expect(workingMinutes([])).toBeNull();
  expect(workingMinutes([event(0, 'started', row)])).toBeNull();
  expect(workingMinutes([event(0, 'started', row), event(0, 'finished', row)])).toBeNull();
  expect(workingMinutes([event(0, 'started', row), event(0, 'unavailable', row)])).toBeNull();
  expect(workingMinutes([event(0, 'started', row), event(0, 'finished', row),
    event(1, 'started', row), event(3, 'finished', row)])).toBe(2);
});
it('cuts all interrupted work off at the last event before each restart', () => {
  const row = { epoch: 'write-1', step: 'rewrite' };
  expect(workingMinutes([event(0, 'started', row), event(2, 'started', row, 'night/other'),
    event(10, 'heartbeat'), event(60, 'resumed'), event(61, 'adopted', row),
    event(62, 'started', row), event(64, 'finished', row), event(65, 'adopted', row, 'night/other')])).toBe(12);
  expect(workingMinutes([event(0, 'started', row), event(10, 'heartbeat'), event(60, 'resumed'),
    event(61, 'heartbeat'), event(120, 'resumed')])).toBe(10);
  expect(workingMinutes([event(0, 'started', row), event(60, 'resumed')])).toBeNull();
});
it('sums disjoint work in milliseconds before converting to minutes', () => {
  const row = { epoch: 'write-1', step: 'rewrite' };
  const tick = (milliseconds: number, kind: string): DurableEvent => ({ ...event(0, kind, row),
    time: new Date(Date.UTC(2030, 0, 1) + milliseconds).toISOString() });
  const minutes = workingMinutes([tick(0, 'started'), tick(1000, 'finished'), tick(2000, 'started'),
    tick(5000, 'finished'), tick(6000, 'started'), tick(13000, 'finished')]);
  expect((minutes ?? Number.NaN) * 60_000).toBe(11_000);
});
it('reads only lessons saved in this shift without creating or changing a store', async () => {
  await withDirectory(async root => {
    const file = join(root, 'lessons.sqlite');
    expect(lessonFacts(file, 'night', [], 'owner/repo')).toEqual([]);
    expect(existsSync(file)).toBe(false);
    const lessons = await Lessons.open(file, 'owner/repo');
    const learned = await lessons.remember({ key: 'night/c-aaaaaaaaa1', text: 'Keep the prefix', files: ['src/a.ts'] });
    await lessons.remember({ key: 'other/c-aaaaaaaaa1', text: 'Other shift', files: ['src/a.ts'] });
    await lessons.close();
    const foreign = await Lessons.open(file, 'other/repo');
    await foreign.remember({ key: 'night/c-aaaaaaaaa1', text: 'Other repo', files: ['src/a.ts'] });
    await foreign.close();
    const database = new DatabaseSync(file, { readOnly: true });
    try {
      const before = database.prepare('SELECT * FROM omega_memory ORDER BY id').all();
      const card = makeCard(2, 'ready', { lessonsUsed: [learned.id] });
      expect(lessonFacts(file, 'night', [card], 'owner/repo')).toEqual([
        { text: 'Keep the prefix', from: 'night/c-aaaaaaaaa1', usedBy: [`night/${card.name}`] },
      ]);
      expect(database.prepare('SELECT * FROM omega_memory ORDER BY id').all()).toEqual(before);
    } finally { database.close(); }
  });
});
