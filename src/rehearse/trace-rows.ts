import type { Hub } from '../git/hub.js';
import { versionObject } from './git-data.js';

interface Row { line: number; text: string }
export interface TraceRows { added: Set<number>; restored: Set<number> }

function pairRows(removed: Row[], added: Row[], result: TraceRows): void {
  const available = new Map<string, number[]>();
  for (const row of removed) {
    const key = row.text.trim();
    const lines = available.get(key) ?? [];
    lines.push(row.line);
    available.set(key, lines);
  }
  for (const row of added) {
    const text = row.text.trim();
    const counterpart = text.endsWith(',') ? text.slice(0, -1) : `${text},`;
    const old = available.get(counterpart)?.shift();
    if (old === undefined) result.added.add(row.line);
    else result.restored.add(old);
  }
}

export function addedRows(patch: string): TraceRows {
  const result: TraceRows = { added: new Set(), restored: new Set() };
  let removed: Row[] = [];
  let added: Row[] = [];
  let oldLine = 0;
  let nextLine = 0;
  let inHunk = false;
  for (const row of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u.exec(row);
    if (header) {
      pairRows(removed, added, result);
      removed = [];
      added = [];
      oldLine = Number(header[1]);
      nextLine = Number(header[2]);
      inHunk = true;
    } else if (row.startsWith('diff --git ')) inHunk = false;
    else if (!inHunk) continue;
    else if (row.startsWith('-')) removed.push({ line: oldLine++, text: row.slice(1) });
    else if (row.startsWith('+')) added.push({ line: nextLine++, text: row.slice(1) });
    else if (row.startsWith(' ')) { oldLine++; nextLine++; }
  }
  pairRows(removed, added, result);
  return result;
}

export async function versionRows(hub: Hub, before: string, original: string, candidate: string, file: string): Promise<TraceRows | null> {
  const oldBlob = (await versionObject(hub, before, original))?.split(' ')[1];
  const nextBlob = (await versionObject(hub, candidate, file))?.split(' ')[1];
  if (!oldBlob || !nextBlob) return null;
  return addedRows(await hub.git.run(['diff', '--no-ext-diff', '-w', '--unified=0', oldBlob, nextBlob, '--']));
}
