import type { Hub } from '../git/hub.js';
import { requireCommit } from '../git/git.js';

export interface BlameLine { commit: string; original: number; line: number; text: string; title: string; time: number }

export function parseBlame(text: string): BlameLine[] {
  const result: BlameLine[] = [];
  let current: BlameLine | undefined;
  for (const row of text.split('\n')) {
    const header = /^([a-f\d]{40,64}) (\d+) (\d+)(?: \d+)?$/u.exec(row);
    if (header) {
      current = { commit: header[1] ?? '', original: Number(header[2]), line: Number(header[3]), text: '', title: '', time: 0 };
    } else if (current) {
      if (row.startsWith('summary ')) current.title = row.slice(8);
      else if (row.startsWith('committer-time ')) current.time = Number(row.slice(15));
      else if (row.startsWith('\t')) { current.text = row.slice(1); result.push(current); current = undefined; }
    }
  }
  return result;
}

export async function readVersion(hub: Hub, commit: string, file: string): Promise<string | null> {
  requireCommit(commit);
  const exists = await hub.git.run(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', file]);
  return exists ? hub.git.run(['show', `${commit}:${file}`]) : null;
}

export async function blame(hub: Hub, commit: string, file: string): Promise<BlameLine[]> {
  requireCommit(commit);
  if (!await hub.git.run(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', file])) return [];
  return parseBlame(await hub.git.run(['blame', '-w', '--line-porcelain', commit, '--', file]));
}

export function origin(line: BlameLine): string { return `${line.commit}:${String(line.original)}`; }

export function introduced(before: BlameLine[], after: BlameLine[]): Set<string> {
  const existing = new Set(before.map(origin));
  return new Set(after.filter(line => !existing.has(origin(line))).map(origin));
}

export function normalized(line: string): string { return line.trim().replace(/\s+/gu, ' '); }

export async function versionObject(hub: Hub, commit: string, file: string): Promise<string | null> {
  const entry = await hub.git.run(['--literal-pathspecs', 'ls-tree', '-z', commit, '--', file]);
  const match = /^(\d+) blob ([a-f\d]+)\t/u.exec(entry);
  return match ? `${match[1] ?? ''} ${match[2] ?? ''}` : null;
}
export function meaningful(line: string): boolean { return /[\p{L}\p{N}_]/u.test(line); }
