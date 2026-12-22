import { join, relative, isAbsolute, win32 } from 'node:path';
import { SqliteOmegaDurableTaskJournalStore } from '@future-agi/omega-core';
import { createEvidence } from '../pipeline/tools.js';
import { collectFacts } from '../report/collect.js';
import { renderCard, writeReports, type Card, type ReportFacts } from '../report/index.js';
import { version } from '../version.js';
import { program } from './program.js';
import { openLedger, latestShift, liveShifts, storedGit, type Locations } from './stored.js';
import { localDate, localTime } from './presentation.js';
import { CommandError, terminalText, type Terminal } from './terminal.js';

async function programCommit(): Promise<string | null> {
  try { return (await program('git', ['rev-parse', 'HEAD'], import.meta.dirname, process.env)).trim(); }
  catch { return null; }
}
export async function readFacts(paths: Locations, id?: string): Promise<ReportFacts> {
  using ledger = openLedger(paths);
  const shift = latestShift(ledger, id);
  const git = storedGit(paths);
  const journal = await SqliteOmegaDurableTaskJournalStore.open(join(paths.state, 'state.db'));
  try {
    return await collectFacts({ ledger, shift, journal, git, evidence: createEvidence(join(paths.state, 'evidence')),
      lessonsFile: join(paths.state, 'lessons.sqlite'),
      program: { version, commit: await programCommit() } });
  } finally { journal.close(); }
}
export function matchCards(facts: ReportFacts, query: string): Card[] {
  const cards = [...facts.cards, ...(facts.pendingCards ?? [])];
  if (/^#?\d+$/u.test(query)) return cards.filter(card => card.pr === Number(query.replace('#', '')));
  if (/^c-[a-f\d]{10}$/iu.test(query)) return cards.filter(card => card.name.toLowerCase() === query.toLowerCase());
  if (/^[a-f\d]{7,64}$/iu.test(query)) return cards.filter(card => card.commit.toLowerCase().startsWith(query.toLowerCase()));
  throw new CommandError('Use a change name, a commit of at least 7 hexadecimal digits or a PR number, for example npx ripcord show #123.', 2);
}
export function oneCard(facts: ReportFacts, query: string, terminal: Terminal): Card {
  const matches = matchCards(facts, query);
  if (matches.length > 1) {
    for (const card of matches) terminal.write(`${card.name} ${terminalText(card.title)}`);
    throw new CommandError('More than one change matches; use npx ripcord show with a full change name.', 2);
  }
  const card = matches[0];
  if (!card) throw new CommandError('That change was not part of this night; use npx ripcord report to list the changes.', 2);
  return card;
}
export async function historicalCard(paths: Locations, query: string, terminal: Terminal): Promise<{ facts: ReportFacts; card: Card } | null> {
  let ids: string[];
  { using ledger = openLedger(paths); ids = liveShifts(ledger).map(shift => shift.id); }
  for (const [index, id] of ids.entries()) {
    const facts = await readFacts(paths, id);
    if (!matchCards(facts, query).length) continue;
    const card = oneCard(facts, query, terminal);
    if (index > 0) terminal.write(`From the night of ${localDate(facts.started)}.`);
    return { facts, card };
  }
  return null;
}
export async function storedCard(paths: Locations, query: string, terminal: Terminal): Promise<{ facts: ReportFacts; card: Card }> {
  const found = await historicalCard(paths, query, terminal);
  if (!found) throw new CommandError('That change was not part of a stored night; use npx ripcord report to list the latest changes.', 2);
  return found;
}
export function parseLocation(text: string, workspace: string): { file: string; line: number } {
  const match = /^(.*?):(\d+)(?::\d+)?$/u.exec(text);
  if (!match || !Number.isSafeInteger(Number(match[2])) || Number(match[2]) < 1) {
    throw new CommandError('Use file:line or file:line:column, for example npx ripcord find src/index.ts:12.', 2);
  }
  let file = (match[1] ?? '').replaceAll('\\', '/').replace(/^\.\//u, '');
  if (win32.isAbsolute(file) && win32.isAbsolute(workspace)) file = win32.relative(workspace, file).replaceAll('\\', '/');
  else if (isAbsolute(file)) file = relative(workspace, file).replaceAll('\\', '/');
  if (!file || file.startsWith('-') || file.split('/').some(part => part === '..' || part === '.git') || isAbsolute(file) || win32.isAbsolute(file)) {
    throw new CommandError('The file must be inside the target workspace; use npx ripcord find with a repository-relative path.', 2);
  }
  return { file, line: Number(match[2]) };
}
export async function findLine(paths: Locations, facts: ReportFacts, location: string, terminal: Terminal): Promise<void> {
  const { file, line } = parseLocation(location, join(paths.hub, '..'));
  const text = await storedGit(paths).run(['blame', '--line-porcelain', '-L', `${String(line)},${String(line)}`, facts.base, '--', file]);
  const rows = text.split('\n');
  const commit = rows[0]?.split(' ')[0] ?? '';
  const author = rows.find(row => row.startsWith('author '))?.slice(7) ?? 'unknown';
  const time = rows.find(row => row.startsWith('author-time '))?.slice(12);
  const changed = time ? new Date(Number(time) * 1000) : null;
  const date = changed ? `${localDate(changed)} ${localTime(changed)}` : 'not recorded';
  terminal.write(`${terminalText(file)}:${String(line)}: ${terminalText(rows.find(row => row.startsWith('\t'))?.slice(1) ?? '')}`);
  terminal.write(`${terminalText(author)} at ${date}, commit ${commit}`);
  const found = await historicalCard(paths, commit, terminal);
  terminal.write(found ? renderCard(found.card, found.facts) : 'This change was not part of a stored night.');
}
export async function reportStored(paths: Locations, terminal: Terminal, shift?: string): Promise<void> {
  const facts = await readFacts(paths, shift);
  const folder = facts.mode === 'drill' ? join(paths.state, 'drill', facts.shift) : join(paths.cwd, 'runs');
  const files = await writeReports(facts, folder);
  terminal.write(`Report: ${terminalText(files.markdown)}\nHTML: ${terminalText(files.html)}`);
}
