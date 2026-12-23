import type { Hub } from '../git/hub.js';
import type { TraceLine } from './trace.js';

export interface GitDiffLine extends TraceLine { side: 'git' | 'ours' }

function followChanges(text: string, names: Map<string, string | null>): void {
  const rows = text.split('\0');
  for (let index = 0; index < rows.length;) {
    const status = rows[index++]?.trim() ?? '';
    if (!status) continue;
    const before = rows[index++] ?? '';
    const after = status.startsWith('R') || status.startsWith('C') ? rows[index++] ?? '' : before;
    for (const [original, current] of names) {
      if (current === before && status.startsWith('R')) names.set(original, after);
      if (current === before && status === 'D') names.set(original, null);
    }
  }
}

async function existingFiles(hub: Hub, commit: string, files: readonly string[]): Promise<Set<string>> {
  if (!files.length) return new Set();
  const paths = await hub.git.run(['--literal-pathspecs', 'ls-tree', '-r', '--name-only', '-z', commit, '--', ...new Set(files)]);
  return new Set(paths.split('\0').filter(Boolean));
}

export async function followFiles(hub: Hub, from: string, to: string, files: readonly string[]): Promise<Map<string, string | null>> {
  const names = new Map(files.map(file => [file, file as string | null]));
  if (from === to) return names;
  const log = await hub.git.run(['log', '--reverse', '--ancestry-path', '--format=', '--name-status', '-z', '-M', `${from}..${to}`, '--']);
  followChanges(log, names);
  const before = await existingFiles(hub, from, [...names.keys()]);
  const after = await existingFiles(hub, to, [...names.values()].filter((file): file is string => file !== null));
  for (const [original, current] of names) {
    if (before.has(original) && (current === null || !after.has(current))) names.set(original, null);
  }
  return names;
}

export async function diffLines(hub: Hub, git: string, ours: string, files: readonly string[]): Promise<GitDiffLine[]> {
  const lines: GitDiffLine[] = [];
  for (const file of files) {
    const patch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=0', git, ours, '--', file]);
    let left = 0;
    let right = 0;
    let inHunk = false;
    for (const row of patch.split('\n')) {
      const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u.exec(row);
      if (header) { left = Number(header[1]); right = Number(header[2]); inHunk = true; }
      else if (row.startsWith('diff --git ')) inHunk = false;
      else if (!inHunk) continue;
      else if (row.startsWith('-')) lines.push({ file, line: left++, text: row.slice(1), side: 'git' });
      else if (row.startsWith('+')) lines.push({ file, line: right++, text: row.slice(1), side: 'ours' });
      else if (row.startsWith(' ')) { left++; right++; }
      if (lines.length === 20) return lines;
    }
  }
  return lines;
}
