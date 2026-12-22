import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { runCli } from '../src/cli/commands.js';
import { matchCards, parseLocation } from '../src/cli/read.js';
import { terminalText } from '../src/cli/terminal.js';
import { fullNight } from './fixtures/report-night.js';
import { terminal, withStored } from './fixtures/cli-world.js';

it('lists implemented commands in two columns, in working order, with two examples', async () => {
  const io = terminal();
  expect(await runCli(['--help'], { terminal: io.output })).toBe(0);
  const help = io.lines.join('\n');
  const names = ['drill', 'doctor', 'start', 'status', 'report', 'show', 'find', 'undo'];
  expect(io.lines.filter(line => line.startsWith('  ') && !line.trim().startsWith('npx ')).map(line => line.trim().split(' ')[0])).toEqual(names);
  expect(io.lines.every(line => line.length < 90)).toBe(true);
  expect(io.lines.filter(line => line.trim().startsWith('npx ripcord '))).toHaveLength(2);
  expect(help).toContain('start [--hours N] [--limit N]');
  expect(help).toContain('undo <change> [--yes]');
  expect(help).not.toMatch(/\b(?:night|webhook|supervisor)\b/u);
  expect(await runCli(['show'], { terminal: io.output })).toBe(2);
  expect(await runCli(['status', '--yes'], { terminal: io.output })).toBe(2);
  expect(await runCli(['start', '--help'], { terminal: io.output })).toBe(0);
  expect(await runCli(['start', '--hours', '0'], { terminal: io.output })).toBe(2);
  expect(await runCli(['start', '--shift', 'stored'], { terminal: io.output })).toBe(2);
});
it('parses stack traces and Windows paths without treating the drive as a line number', () => {
  expect(parseLocation('C:\\repo\\src\\a.ts:12:4', 'C:\\repo')).toEqual({ file: 'src/a.ts', line: 12 });
  expect(parseLocation('./src/a.ts:12', '/repo')).toEqual({ file: 'src/a.ts', line: 12 });
  for (const file of ['../a:1', 'a:0', 'C:\\other\\a:1', '.git/config:1', 'a:999999999999999999']) expect(() => parseLocation(file, 'C:\\repo')).toThrow();
});
it('matches names, commit prefixes and original PR numbers', () => {
  const facts = fullNight();
  const card = facts.cards[0];
  if (!card) throw new Error('Missing fixture card');
  for (const query of [card.name, card.commit.slice(0, 7), String(card.pr), `#${String(card.pr)}`]) expect(matchCards(facts, query)).toContain(card);
  expect(() => matchCards(facts, 'abc')).toThrow();
  expect(terminalText('\u001b[31m\rtitle\u202e')).toBe('\\u001b[31m\\u000dtitle\\u202e');
});
it('matches a fixed all-digit commit only when no PR alias wins', () => {
  const facts = fullNight();
  const card = facts.cards[0];
  if (!card) throw new Error('Missing fixture card');
  card.commit = '1234567890123456789012345678901234567890';
  expect(matchCards(facts, '1234567')).toEqual([card]);
  expect(matchCards(facts, card.commit)).toEqual([card]);
  expect(matchCards(facts, '#1234567')).toEqual([]);
  expect(matchCards(facts, '123456')).toEqual([]);
  const alias = { ...card, name: 'c-abcdef1234', commit: 'abcdef1234'.repeat(4), pr: 1234567 };
  facts.cards.push(alias);
  expect(matchCards(facts, '1234567')).toEqual([alias]);
  expect(matchCards(facts, '#1234567')).toEqual([alias]);
});
it('reads status while the lock is held, then reads cards, blame and reports offline', async () => {
  await withStored(async ({ repo, env, name, durable }) => {
    const io = terminal();
    const options = { cwd: repo.root, env, terminal: io.output };
    expect(await runCli(['status'], options)).toBe(0);
    expect(io.lines.length).toBeLessThanOrEqual(25);
    expect(io.lines.every(line => line.length <= 100)).toBe(true);
    expect(io.lines.join('\n')).toContain(repo.head);
    expect(await runCli(['show', name], options)).toBe(0);
    expect(await runCli(['find', './src/a.mjs:1:4'], options)).toBe(0);
    expect(io.lines.join('\n')).toContain('export const value = 1;');
    expect(await runCli(['report', '--shift', 'stored'], options)).toBe(0);
    expect(await readFile(join(repo.root, 'runs', 'MORNING_REPORT.md'), 'utf8')).toContain('npx ripcord undo');
    expect(await readFile(join(repo.root, 'runs', 'morning-report.html'), 'utf8')).toContain('<html');
    expect(await runCli(['undo', name, '--yes'], options)).toBe(3);
    expect(io.lines.join('\n')).toContain('holds the lock');
    expect(durable.ledger.items('stored').filter(item => item.name.startsWith('c-'))).toHaveLength(1);
  });
}, 90_000);
