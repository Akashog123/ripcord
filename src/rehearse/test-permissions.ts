import type { Hub } from '../git/hub.js';
import type { Change } from '../changes/history.js';
import { readVersion } from './git-data.js';

export interface Recounted { file: string; line: number; old: string; new: string }
export interface SharedLine { file: string; line: number; text: string; inserted: string[] }
interface Hunk { old: number; before: string[]; next: number; after: string[] }

export function editHunks(patch: string): Hunk[] {
  const hunks: Hunk[] = [];
  let current: Hunk | undefined;
  for (const row of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u.exec(row);
    if (header) {
      current = { old: Number(header[1]), next: Number(header[2]), before: [], after: [] };
      hunks.push(current);
    } else if (row.startsWith('diff --git ')) current = undefined;
    else if (current && row.startsWith('-')) current.before.push(row.slice(1));
    else if (current && row.startsWith('+')) current.after.push(row.slice(1));
  }
  return hunks;
}

const tokens = (text: string): string[] => text.match(/[\p{L}\p{N}_$]+|[^\s]/gu) ?? [];
function insertedWords(before: string, after: string): string[] {
  const old = tokens(before);
  const added: string[] = [];
  for (const token of tokens(after)) {
    const index = old.indexOf(token);
    if (index < 0) added.push(token);
    else old.splice(index, 1);
  }
  return added;
}

function pairedLine(text: string, before: string[], after: string[]): number | undefined {
  const anchor = (line: string): string => tokens(line).filter(token => !/^\d+$/u.test(token)).slice(0, 3).join(' ');
  const key = anchor(text);
  if (!/[\p{L}_$]/u.test(key) || before.filter(row => anchor(row) === key).length !== 1) return undefined;
  const matches = after.flatMap((row, index) => anchor(row) === key ? [index] : []);
  return matches.length === 1 ? matches[0] : undefined;
}

function mappedLine(line: number, hunks: Hunk[]): number | undefined {
  let offset = 0;
  for (const hunk of hunks) {
    if (line < hunk.old || (hunk.before.length === 0 && line === hunk.old)) break;
    if (line < hunk.old + hunk.before.length) {
      const index = pairedLine(hunk.before[line - hunk.old] ?? '', hunk.before, hunk.after);
      return index === undefined ? undefined : hunk.next + index;
    }
    offset += hunk.after.length - hunk.before.length;
  }
  return line + offset;
}

function conflictLines(content: string, today: string): Set<number> {
  const lines = today.split('\n');
  const permitted = new Set<number>();
  const pattern = /^<<<<<<<[^\n]*\n([\s\S]*?)^=======[^\n]*\n[\s\S]*?^>>>>>>>[^\n]*(?:\n|$)/gmu;
  for (const match of content.matchAll(pattern)) {
    const ours = (match[1] ?? '').split(/^\|{7}[^\n]*\n/mu)[0]?.replace(/\n$/u, '').split('\n') ?? [];
    const starts = lines.flatMap((_, index) => ours.every((row, delta) => row === lines[index + delta]) ? [index] : []);
    if (starts.length === 1) for (let index = 0; index < ours.length; index++) permitted.add((starts[0] ?? 0) + index + 1);
  }
  return permitted;
}

export async function sharedTestLines(hub: Hub, base: string, change: Change,
  plan: { file: string; original: string; content: string | null; action: string }): Promise<SharedLine[]> {
  if (plan.action !== 'edit' || plan.content === null) return [];
  const { file, original } = plan;
  const diff = async (before: string, after: string, paths: string[]): Promise<Hunk[]> => editHunks(await hub.git.run([
    '--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', before, after, '--', ...paths]));
  const own = await diff(change.parent, change.commit, [original]);
  const later = await diff(change.commit, base, [original, file]);
  const today = await readVersion(hub, base, file) ?? '';
  const conflicts = conflictLines(plan.content, today);
  const shared: SharedLine[] = [];
  for (const hunk of own) {
    for (const old of hunk.before) {
      const index = pairedLine(old, hunk.before, hunk.after);
      if (index === undefined) continue;
      const text = hunk.after[index] ?? '';
      const line = mappedLine(hunk.next + index, later);
      const current = line === undefined ? undefined : today.split('\n')[line - 1];
      if (line !== undefined && current !== undefined && current !== text && conflicts.has(line)) shared.push({ file, line, text: current,
        inserted: insertedWords(old, text) });
    }
  }
  return shared;
}

export function allowedRecount(line: SharedLine, next: string): boolean {
  if (line.text === next || !next.trim()) return false;
  const numbers = /\b\d+(?:\.\d+)?\b/gu;
  if (line.text.replace(numbers, '#') === next.replace(numbers, '#')) return true;
  const remaining = [...line.inserted];
  const after = tokens(next);
  const removed: string[] = [];
  let index = 0;
  for (const token of tokens(line.text)) {
    if (token === after[index]) { index++; continue; }
    const allowed = remaining.indexOf(token);
    if (allowed < 0) return false;
    remaining.splice(allowed, 1); removed.push(token);
  }
  return index === after.length && removed.some(token => /[\p{L}_$]/u.test(token));
}

export function originalRecounted(patch: string, counted: readonly Recounted[]): Set<number> {
  return new Set(editHunks(patch).flatMap(hunk => counted.flatMap(line => {
    const index = hunk.before.indexOf(line.old);
    return index >= 0 && hunk.after[line.line - hunk.next] === line.new ? [hunk.old + index] : [];
  })));
}

export function recountEdits(file: string, patch: string, shared: SharedLine[]): Recounted[] {
  return editHunks(patch).flatMap(hunk => {
    return hunk.before.flatMap((old, index) => {
      const line = shared.find(line => line.line === hunk.old + index && line.text === old);
      const paired = pairedLine(old, hunk.before, hunk.after);
      if (paired === undefined) return [];
      const next = hunk.after[paired] ?? '';
      return line && allowedRecount(line, next) ? [{ file, line: hunk.next + paired, old, new: next }] : [];
    });
  });
}
