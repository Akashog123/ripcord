import type { ProcessInfo } from './process-list.js';

function creationTime(text: string): number {
  const numeric = Number(text);
  if (text.trim() && Number.isFinite(numeric)) return numeric;
  const windows = /^\/Date\((\d+)(?:[+-]\d+)?\)\/$/u.exec(text);
  return windows ? Number(windows[1]) : Date.parse(text);
}

export function hasParent(child: ProcessInfo, parent: ProcessInfo): boolean {
  const childTime = creationTime(child.created);
  const parentTime = creationTime(parent.created);
  return child.ppid === parent.pid && (Number.isNaN(childTime) || Number.isNaN(parentTime) || childTime >= parentTime);
}

export function ancestors(rows: readonly ProcessInfo[], pid: number): Set<number> {
  const byPid = new Map(rows.map(row => [row.pid, row]));
  const result = new Set<number>();
  let current = byPid.get(pid);
  while (current && !result.has(current.pid)) {
    result.add(current.pid);
    const parent = byPid.get(current.ppid);
    current = parent && hasParent(current, parent) ? parent : undefined;
  }
  return result;
}

export function descendantPids(pid: number, rows: readonly ProcessInfo[]): Set<number> {
  const result = new Set([pid]);
  const byPid = new Map(rows.map(row => [row.pid, row]));
  for (let previous = 0; previous !== result.size;) {
    previous = result.size;
    for (const row of rows) {
      const parent = byPid.get(row.ppid);
      if (parent && result.has(parent.pid) && hasParent(row, parent)) result.add(row.pid);
    }
  }
  return result;
}
