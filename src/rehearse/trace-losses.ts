import type { Hub } from '../git/hub.js';
import { meaningful, normalized, origin, type BlameLine } from './git-data.js';
import type { TraceLine } from './trace.js';

function tally(lines: BlameLine[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const line of lines) {
    const key = normalized(line.text);
    result.set(key, (result.get(key) ?? 0) + 1);
  }
  return result;
}

function take(counts: Map<string, number>, line: BlameLine): boolean {
  const key = normalized(line.text);
  const count = counts.get(key) ?? 0;
  if (!count) return false;
  counts.set(key, count - 1);
  return true;
}

export function missingLines(before: BlameLine[], after: BlameLine[]): BlameLine[] {
  const key = (line: BlameLine): string => `${origin(line)}:${normalized(line.text)}`;
  const counts = (lines: BlameLine[]): Map<string, number> => {
    const result = new Map<string, number>();
    for (const line of lines) result.set(key(line), (result.get(key(line)) ?? 0) + 1);
    return result;
  };
  const consume = (available: Map<string, number>, line: BlameLine): boolean => {
    const count = available.get(key(line)) ?? 0;
    if (!count) return false;
    available.set(key(line), count - 1);
    return true;
  };
  const previous = counts(before);
  const current = counts(after);
  const missing = before.filter(line => !consume(current, line));
  const moved = tally(after.filter(line => !consume(previous, line)));
  return missing.filter(line => !take(moved, line));
}

export async function laterRemovals(hub: Hub, change: string, base: string, file: string): Promise<BlameLine[]> {
  const patch = await hub.git.run(['--literal-pathspecs', 'log', '--format=', '--no-ext-diff', '--no-textconv',
    '--unified=0', '-p', base, `^${change}`, '--', file]);
  const removed: BlameLine[] = [];
  let inHunk = false;
  let old = 0;
  for (const row of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+\d+/u.exec(row);
    if (header) { inHunk = true; old = Number(header[1]); }
    else if (row.startsWith('diff --git ')) inHunk = false;
    else if (!inHunk) continue;
    else if (row.startsWith('-')) removed.push({ text: row.slice(1), commit: '', original: old, line: old++, title: '', time: 0 });
    else if (row.startsWith(' ')) old++;
  }
  return removed;
}

export function losses(options: {
  file: string; parent: BlameLine[]; changed: BlameLine[]; before: BlameLine[]; after: BlameLine[];
  control: BlameLine[] | null; later: BlameLine[]; newer: Set<string>; own: Set<string>;
  restoredParent?: Set<number> | undefined; restoredBefore?: Set<number> | undefined;
}): { notRestored: TraceLine[]; olderLost: TraceLine[] } {
  const { file, parent, changed, before, after, control, later, newer, own } = options;
  const removedByChange = tally(missingLines(parent, changed));
  const intentional = tally(later);
  const restoredParent = parent.filter(line => !options.restoredParent?.has(line.line));
  const notRestored = missingLines(restoredParent, after).filter(line => !take(intentional, line) && take(removedByChange, line));
  const explained = tally(control ? missingLines(before, control) : []);
  const restoredBefore = before.filter(line => !options.restoredBefore?.has(line.line));
  const olderLost = missingLines(restoredBefore, after).filter(line => !newer.has(line.commit) && !own.has(origin(line))
    && !take(explained, line));
  const locations = (lines: BlameLine[]): TraceLine[] => lines.filter(line => meaningful(line.text))
    .slice(0, 20).map(line => ({ file, line: line.line, text: line.text }));
  return { notRestored: locations(notRestored), olderLost: locations(olderLost) };
}
