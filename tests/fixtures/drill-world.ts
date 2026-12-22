import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { Ledger } from '../../src/durable/ledger.js';
import { createGit } from '../../src/git/git.js';
import type { PullRequest } from '../../src/github/github.js';
import { baseEnv, runProcess } from '../../src/process/run-process.js';
import { createRedactor } from '../../src/redact.js';
import { readFixture } from '../../src/drill/fixture.js';

const entry = fileURLToPath(new URL('../../src/index.ts', import.meta.url));
const offline = new URL('./drill-offline.ts', import.meta.url).href;
export const outcomes = ['ready', 'ready', 'ready', 'brings_back', 'tangled', 'unwitnessed', 'brings_back', 'gave_up', 'not_checked', 'ready'];
export const knownOutcomes = [...new Set(outcomes)];
export function drill(cwd: string, args: string[] = []) {
  return runProcess({ command: process.execPath, args: ['--import', offline, '--import', 'tsx', entry, 'drill', ...args], cwd,
    env: baseEnv(process.env), timeoutMs: 420_000, redact: createRedactor([]) });
}
export async function active(cwd: string): Promise<string> {
  const base = join(cwd, '.ripcord', 'drill');
  const id = JSON.parse(await readFile(join(base, 'active.json'), 'utf8')) as string;
  return join(base, id);
}
export function finished(root: string): string[] {
  using ledger = new Ledger(join(root, 'state.db'), { outcomes: knownOutcomes });
  return ledger.events().filter(event => event.kind === 'finished').map(event => {
    const data = event.data;
    if (data === null || typeof data !== 'object' || Array.isArray(data)
      || typeof data.epoch !== 'string' || typeof data.step !== 'string') throw new Error('Missing step data');
    return `${event.item ?? ''}/${data.epoch}/${data.step}`;
  });
}
export async function assertComplete(cwd: string, output: string): Promise<void> {
  expect(output).toContain('10 of 10 outcomes as expected');
  expect(output).not.toMatch(/ExperimentalWarning|\n {1,12}at |server_is_overloaded/u);
  const table = output.split('\n').filter(line => /^DRILL #\d+ \|/u.test(line));
  const words = ['Tested rollback', 'Tested rollback', 'Tested rollback', 'Do not undo: a known flaw comes back',
    'Cannot be undone alone', 'Rollback, but no test shows a difference', 'Do not undo: a known flaw comes back',
    'We could not do it', 'Not checked', 'Tested rollback'];
  expect(table.map(line => line.split(' | ').slice(0, 2).join(' | '))).toEqual(words.map((word, index) => `DRILL #${String(101 + index)} | ${word}`));
  const root = await active(cwd);
  const fixture = await readFixture(root);
  using ledger = new Ledger(join(root, 'state.db'), { outcomes: knownOutcomes });
  const start = ledger.events().find(event => event.kind === 'shift-started');
  expect(start?.data).toMatchObject({ repo: 'drill/router' });
  const data = start?.data;
  expect(data !== null && typeof data === 'object' && !Array.isArray(data) ? data.utcOffsetMinutes : undefined).toBeTypeOf('number');
  const items = ledger.items('drill').filter(item => item.name.startsWith('c-'));
  expect(items).toHaveLength(10);
  expect(items.every(item => item.closed !== null)).toBe(true);
  const pulls = JSON.parse(await readFile(join(root, 'pulls.json'), 'utf8')) as PullRequest[];
  expect(new Set(pulls.map(pull => pull.headRefName)).size).toBe(pulls.length);
  expect(pulls.find(pull => pull.headRefName.includes('canary'))?.state).toBe('CLOSED');
  const steps = finished(root);
  expect(new Set(steps).size).toBe(steps.length);
  expect(steps.filter(step => step.includes('/advisories-survey/advisories/GHSA-'))).toHaveLength(1);
  expect(ledger.items('drill').find(item => item.name === 'advisories-survey')?.closed).not.toBeNull();
  const git = createGit({ gitDir: join(root, 'hub.git'), redact: createRedactor([]) });
  const messages = (await git.run(['log', '--all', '--format=%B%x00'])).split('\0');
  const finalCommits = messages.flatMap(message => {
    const change = /Ripcord-Change: ([a-f\d]{40})/u.exec(message)?.[1];
    const attempt = /Ripcord-Attempt: (\d+)/u.exec(message)?.[1];
    return change && attempt ? [`${change}/${attempt}`] : [];
  });
  expect(finalCommits.length).toBeGreaterThan(0);
  expect(new Set(finalCommits).size).toBe(finalCommits.length);
  const repaired = fixture.recordings.find(recording => recording.number === 103);
  if (!repaired) throw new Error('Missing repaired change');
  expect(ledger.events().some(event => event.item?.endsWith(repaired.commit.slice(0, 10)) && event.kind === 'started'
    && event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data) && event.data.epoch === 'write-2')).toBe(true);
  const log = await readFile(join(root, 'night-shift.log'), 'utf8');
  expect(log.trim().split('\n').every(line => /^\d{4}-\d\d-\d\d .* DRILL /u.test(line))).toBe(true);
  const logLines = log.split('\n');
  expect(logLines.some(line => line.includes('DRILL START') && line.includes(' starts '))).toBe(false);
  expect(logLines.some(line => line.includes('BRIEF ') && line.includes('wrote the brief'))).toBe(true);
  expect(logLines.some(line => line.includes('INSPECT ') && line.includes('checked for losses'))).toBe(true);
  expect(log).toMatch(/TIRION\s+#101 attempt 1: writes the rollback\./u);
  const rewrites = ledger.events().filter(event => event.kind === 'started' && event.data !== null
    && typeof event.data === 'object' && !Array.isArray(event.data) && event.data.step === 'rewrite');
  const announcements = ledger.events().filter(event => event.kind === 'tirion-start');
  expect(announcements.length).toBeGreaterThan(0);
  expect(announcements.length).toBeLessThanOrEqual(rewrites.length);
  expect(announcements.every(event => rewrites.some(rewrite => rewrite.item === event.item))).toBe(true);
  expect(output.trim().split('\n').at(-1)).toBe('DRILL Run npx ripcord doctor to prepare a real night.');
  for (const file of ['MORNING_REPORT.md', 'morning-report.html']) {
    const report = await readFile(join(root, file), 'utf8');
    expect(report).toContain('DRILL');
    expect(report).not.toContain('recorded offset missing');
  }
}
