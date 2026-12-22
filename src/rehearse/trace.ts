import { dirname, join } from 'node:path';
import type { Change } from '../changes/history.js';
import type { Hub } from '../git/hub.js';
import { requireCommit } from '../git/git.js';
import { blame, introduced, meaningful, normalized, origin, versionObject, type BlameLine } from './git-data.js';
import { gitUndo, isDocument } from './revert.js';
import { diffLines, followFiles, type GitDiffLine } from './trace-files.js';
import { laterRemovals, losses } from './trace-losses.js';
import { movedSource } from './trace-moves.js';
import { versionRows } from './trace-rows.js';

export interface TraceLine { file: string; line: number; text: string }
export interface Trace {
  leftCount?: number;
  addedCount?: number;
  left: TraceLine[]; dropped: { commit: string; title: string; lines: number }[];
  added: TraceLine[]; sameAsGit: boolean | null; diff: string | null;
  gitDiff: GitDiffLine[]; untraceable: string[]; notRestored: TraceLine[]; olderLost: TraceLine[]; outside: string[];
}
interface TraceOptions { hub: Hub; base: string; candidate: string; change: Change; gitCommit?: string }

function counts(lines: BlameLine[], key: (line: BlameLine) => string): Map<string, number> {
  const result = new Map<string, number>();
  for (const line of lines) result.set(key(line), (result.get(key(line)) ?? 0) + 1);
  return result;
}

function consume(available: Map<string, number>, key: string): boolean {
  const remaining = available.get(key) ?? 0;
  if (!remaining) return false;
  available.set(key, remaining - 1);
  return true;
}

function lostLines(before: BlameLine[], after: BlameLine[]): BlameLine[] {
  const key = (line: BlameLine): string => `${origin(line)}:${normalized(line.text)}`;
  const previous = counts(before, key);
  const current = counts(after, key);
  const missing = before.filter(line => !consume(current, key(line)));
  const moved = counts(after.filter(line => !consume(previous, key(line))), line => normalized(line.text));
  return missing.filter(line => !consume(moved, normalized(line.text)));
}

function retainedChange(parent: BlameLine[], changed: BlameLine[], after: BlameLine[], later: BlameLine[], added: ReadonlySet<number>): Set<BlameLine> {
  const own = introduced(parent, changed);
  const text = (line: BlameLine): string => normalized(line.text);
  const remaining = counts(changed.filter(line => own.has(origin(line))), text);
  const inherited = counts(parent, text);
  const retained = new Set(after.filter(line => own.has(origin(line))));
  for (const line of retained) consume(remaining, text(line));
  for (const line of after) {
    if (!retained.has(line) && !consume(inherited, text(line)) && consume(remaining, text(line))) retained.add(line);
  }
  const surviving = counts(after.filter(line => added.has(line.line)), line => `${origin(line)}:${text(line)}`);
  const credit = counts(later.filter(line => consume(surviving, `${origin(line)}:${text(line)}`)), text);
  const excess = counts(after.filter(line => added.has(line.line)), text);
  for (const [key, count] of excess) excess.set(key, Math.max(0, count - (credit.get(key) ?? 0)));
  return new Set([...retained].filter(line => added.has(line.line) && consume(excess, text(line))));
}

async function retainedFor(options: {
  hub: Hub; git: string | null; candidate: string; file: string; parent: BlameLine[];
  changed: BlameLine[]; after: BlameLine[]; before: BlameLine[]; newer: Set<string>; added: Set<number>;
}): Promise<Set<BlameLine>> {
  const { hub, git, candidate, file, parent, changed, after, before, newer } = options;
  if (git && await versionObject(hub, git, file) === await versionObject(hub, candidate, file)) return new Set();
  return retainedChange(parent, changed, after, before.filter(line => newer.has(line.commit)), options.added);
}

async function control(options: TraceOptions): Promise<string | null> {
  const { hub, base, change } = options;
  if (options.gitCommit) {
    requireCommit(options.gitCommit);
    return options.gitCommit;
  }
  const folder = await hub.folder(base, { root: join(dirname(hub.path), 'trace'), label: 'control' });
  try {
    const undo = await gitUndo({ hub, base, change, folder });
    if (undo.state === 'conflict') return null;
    const snapshot = await hub.snapshot(folder, { parent: base, message: 'Ripcord control', author: { name: 'Ripcord', email: 'ripcord@localhost' } });
    return snapshot.commit;
  } finally { await hub.close(folder); }
}

async function traceFiles(options: TraceOptions, git: string | null): Promise<{
  files: string[]; names: Map<string, string | null>; untraceable: string[]; outside: string[];
}> {
  const { hub, base, candidate, change } = options;
  const names = await followFiles(hub, change.commit, base, change.files.source);
  const testNames = new Set((await followFiles(hub, change.commit, base, change.files.tests)).values());
  const untraceable = [...names].filter(([, current]) => current === null).map(([original]) => original);
  const touched = (await hub.git.run(['diff', '--name-only', '--no-renames', '-z', base, candidate, '--'])).split('\0').filter(Boolean);
  const controlFiles = git ? (await hub.git.run(['diff', '--name-only', '--no-renames', '-z', base, git, '--'])).split('\0').filter(Boolean) : [];
  const documents = new Set(change.files.other.filter(isDocument));
  const paths = [...names.values(), ...touched, ...controlFiles].filter(file => file === null || !documents.has(file));
  const allowed = new Set([...change.files.source, ...change.files.tests, ...names.values(), ...testNames, ...documents]);
  const outside = [...new Set([...touched, ...controlFiles].filter(file => !allowed.has(file)))].sort((a, b) => a.localeCompare(b));
  const files = [...new Set(paths.filter((file): file is string => file !== null && !change.files.tests.includes(file) && !testNames.has(file)))]
    .sort((a, b) => a.localeCompare(b));
  return { files, names, untraceable, outside };
}

function collectDropped(before: BlameLine[], after: BlameLine[], newer: Set<string>,
  dropped: Map<string, Trace['dropped'][number]>): void {
  for (const line of lostLines(before, after).filter(line => meaningful(line.text) && newer.has(line.commit))) {
    const entry = dropped.get(line.commit) ?? { commit: line.commit, title: line.title, lines: 0 };
    entry.lines++;
    dropped.set(line.commit, entry);
  }
}

async function controlLines(hub: Hub, git: string | null, file: string): Promise<BlameLine[] | null> {
  return git ? blame(hub, git, file) : null;
}

export async function traceOf(options: TraceOptions): Promise<Trace> {
  const { hub, base, candidate, change } = options;
  requireCommit(base);
  requireCommit(candidate);
  requireCommit(change.parent);
  const newer = new Set((await hub.git.run(['rev-list', base, `^${change.commit}`])).split('\n'));
  const left: TraceLine[] = [];
  const added: TraceLine[] = [];
  const notRestored: TraceLine[] = [];
  const olderLost: TraceLine[] = [];
  const dropped = new Map<string, { commit: string; title: string; lines: number }>();
  const git = await control(options);
  const { files, names, untraceable, outside } = await traceFiles(options, git);
  if (!git) untraceable.push(...await movedSource(hub, base, change, names));
  for (const file of files) {
    const original = [...names].find(([, current]) => current === file)?.[0] ?? file;
    const before = await blame(hub, base, file);
    const after = await blame(hub, candidate, file);
    const parent = await blame(hub, change.parent, original);
    const changed = await blame(hub, change.commit, original);
    const parentRows = await versionRows(hub, change.parent, original, candidate, file);
    const beforeRows = await versionRows(hub, base, file, candidate, file);
    const lost = losses({ file, parent, changed, before, after, newer, own: introduced(parent, changed),
      restoredParent: parentRows?.restored, restoredBefore: beforeRows?.restored,
      control: await controlLines(hub, git, file),
      later: await laterRemovals(hub, change.commit, base, file) });
    notRestored.push(...lost.notRestored);
    olderLost.push(...lost.olderLost);
    const retained = await retainedFor({ hub, git, candidate, file, parent, changed, after, before, newer,
      added: parentRows?.added ?? new Set(after.map(line => line.line)) });
    const old = new Set([...before, ...parent].map(line => normalized(line.text)));
    for (const line of after.filter(line => meaningful(line.text))) {
      const location = { file, line: line.line, text: line.text };
      if (retained.has(line)) left.push(location);
      if (!old.has(normalized(line.text))) added.push(location);
    }
    collectDropped(before, after, newer, dropped);
  }
  const diff = git && files.length ? await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', git, candidate, '--', ...files]) : null;
  return { left, added, notRestored: notRestored.slice(0, 20), olderLost: olderLost.slice(0, 20), outside, dropped: [...dropped.values()].sort((a, b) => a.commit.localeCompare(b.commit)), untraceable,
    sameAsGit: git && !untraceable.length ? !diff : null, diff: diff || null,
    gitDiff: git ? await diffLines(hub, git, candidate, files) : [] };
}
