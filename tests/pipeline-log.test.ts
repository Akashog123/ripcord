import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { ShiftLog, type DurableEvent } from '../src/durable/index.js';
import { logWord, shiftName } from '../src/pipeline/log.js';
import { stepLine } from '../src/pipeline/texts.js';
import { createRedactor } from '../src/redact.js';
import { nightWorld } from './fixtures/night-world.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { readableNight } from './fixtures/readable-night.js';
import { temporary } from './helpers.js';

vi.mock('node:os', async importOriginal => ({ ...await importOriginal<typeof import('node:os')>(), freemem: () => 1024 ** 3 }));
afterEach(() => { vi.unstubAllEnvs(); });

it('stores one complete scripted night with a fixed local clock and timezone', async () => {
  vi.stubEnv('TZ', 'Asia/Kolkata');
  const text = await readableNight(await temporary());
  await expect(text).toMatchFileSnapshot('./fixtures/pipeline-night.txt');
  const lines = text.trimEnd().split('\n');
  expect(lines.every(line => /^2030-01-01T\d{2}:\d{2}:\d{2}\+05:30 \S+(?: \S+)?\s+/u.test(line))).toBe(true);
  for (const word of ['START', 'SURVEY', 'BASE', 'CANARY', 'TAKE', 'PROBE', 'RANK', 'BRIEF', 'TIRION', 'TESTS', 'TRACE', 'SUITE', 'INSPECT', 'PR', 'SONAR', 'FAILED', 'READY', 'TANGLED', 'FLAW', 'NO TEST', 'GAVE UP', 'SKIPPED', 'ALIVE', 'IDLE', 'END']) {
    expect(lines.some(line => line.slice(26).startsWith(word.padEnd(8) + ' '))).toBe(true);
  }
  for (const line of lines) {
    expect(line.slice(26, 34).trim().length).toBeLessThanOrEqual(8);
    expect(line[34]).toBe(' ');
    expect(line[35]).not.toBe(' ');
  }
  expect(text.replace('1 skipped.', '')).not.toMatch(/ started| skipped| finished:|c-[a-f\d]{10}|[‘’]| GIT\s/u);
  expect(lines.filter(line => line.slice(26).startsWith('TESTS    ') && line.includes(' probe:'))).toEqual([
    "2030-01-01T05:30:25+05:30 TESTS    #106 probe: the tests checked Git's rollback in 1 s, the same tests as expected, 2 tests notice the undo, 2517 passed, 0 failed, 12 files.",
  ]);
});

it('uses local shift names with monotonically available collision suffixes', async () => {
  vi.stubEnv('TZ', 'Asia/Kolkata');
  const world = await nightWorld(await temporary());
  try {
    for (const id of ['2030-01-01-0530', '2030-01-01-0530-2', '2030-01-01-0530-3']) {
      expect(shiftName(world.tools)).toBe(id);
      world.durable.ledger.startShift({ id, mode: 'live', baseCommit: 'base', plannedEnd: '2030-01-02' });
    }
  } finally { await world.close(); }
});

it('keeps durable diagnostics in the ledger and warnings in place of the word', async () => {
  vi.stubEnv('TZ', 'Asia/Kolkata');
  const root = await temporary();
  const world = await nightWorld(root);
  const log = new ShiftLog(join(root, 'readable.log'), createRedactor(['secret-value']));
  try {
    await world.addItem();
    for (const kind of ['started', 'finished', 'skipped']) {
      const event = world.durable.ledger.appendEvent({ shift: 'night', kind, level: 'INFO', message: kind });
      expect(logWord(event)).toBeUndefined();
      log.append(event);
    }
    const event = world.durable.ledger.appendEvent({ shift: 'night', kind: 'ranking', level: 'WARN', message: 'secret-value\nforged' });
    expect(logWord(event)).toBe('WARN');
    log.append(event, 'RANK');
    expect(await readFile(log.file, 'utf8')).toBe('2030-01-01T05:30:00+05:30 WARN     [redacted]\\u000aforged\n');
    expect(world.durable.ledger.events().filter(event => ['started', 'finished', 'skipped'].includes(event.kind))).toHaveLength(3);
  } finally { await world.close(); }
});

it('derives step labels from the original journal fields without a stored word', () => {
  const event: DurableEvent = { sequence: 1, time: '2030-01-01T00:00:00Z', shift: 'night', kind: 'step-result',
    level: 'INFO', message: 'A step result.', data: null };
  for (const [step, word] of Object.entries({ revert: 'GIT', witness: 'TESTS', plan: 'BRIEF', rewrite: 'TIRION',
    tests: 'TESTS', trace: 'TRACE', suite: 'SUITE', inspect: 'INSPECT', publish: 'PR', sonar: 'SONAR', other: 'GIT' })) {
    const data = { step, attempt: 1, seconds: 2, ok: true };
    expect(logWord({ ...event, data })).toBe(word);
    expect(logWord({ ...event, data: { ...data, ok: false } })).toBe('FAILED');
    expect(logWord({ ...event, level: 'WARN', data })).toBe('WARN');
    expect(Object.keys(data).sort((a, b) => a.localeCompare(b))).toEqual(['attempt', 'ok', 'seconds', 'step']);
  }
  expect(logWord({ ...event, data: { word: 'BRIEF' } })).toBe('BRIEF');
  expect(logWord(event)).toBeUndefined();
  expect(logWord({ ...event, data: { step: 'plan', ok: 'unknown' } })).toBeUndefined();
});
it('uses measured time and available results without inventing missing values', () => {
  const change = readyFacts().change;
  expect(stepLine(change, 'rewrite', 1, false, { seconds: 209, result: { files: 2, toolCalls: 14, sessionId: 'sess_1a2b' } }))
    .toBe('#7381 attempt 1: wrote the rollback in 3 min 29 s, 2 files, 14 tool calls, session sess_1a2b.');
  expect(stepLine(change, 'rewrite', 1)).toBe('#7381 attempt 1: wrote the rollback.');
  expect(stepLine(change, 'trace', 2, false, { seconds: 3, error: 'A line of the change remains' }))
    .toBe('#7381 attempt 2: trace could not finish in 3 s: A line of the change remains.');
});

it.each([180, 3600])('labels the five-minute heartbeat and idle text without durable chatter with a %s-second poll cooldown', async cooldown => {
  vi.stubEnv('TZ', 'UTC');
  const root = await temporary();
  const world = await nightWorld(root, { scenarios: [], durationHours: 1 / 3 });
  world.tools.config = { ...world.tools.config, pollCooldownSeconds: cooldown };
  const polls: string[] = [];
  world.tools.hub.fetch = () => { polls.push(world.clock.now().toISOString()); return Promise.resolve(); };
  try {
    const { runShift } = await import('../src/pipeline/shift.js');
    await runShift({ ...world.tools, tools: world.tools, steps: world.steps });
    const text = await readFile(join(root, 'shift.log'), 'utf8');
    expect(text.match(/ ALIVE\s/gmu)).toHaveLength(4);
    const times = world.durable.ledger.events().filter(event => event.kind === 'heartbeat').map(event => event.time);
    expect(times).toEqual([5, 10, 15, 20].map(minutes => `2030-01-01T00:${String(minutes).padStart(2, '0')}:00.000Z`));
    const pollMinutes = cooldown === 180 ? [0, 0, 3, 6, 9, 12, 15, 18] : [0, 0];
    expect(polls).toEqual(pollMinutes.map(minutes => `2030-01-01T00:${String(minutes).padStart(2, '0')}:00.000Z`));
    expect(text).toContain(' IDLE     Nothing to do for 15 min.');
    expect(text).toContain('1.0 GB memory free.');
  } finally { await world.close(); }
});
