import { origin, type BlameLine } from './git-data.js';
import { guardParts, type TestBlock } from './test-blocks.js';

export interface PreservationOrigins { parent: BlameLine[]; changed: BlameLine[]; today: BlameLine[]; own: ReadonlySet<string> }
const key = (text: string): string => text.trim().replace(/,$/u, '').trimEnd();

function bounds(rows: { parent: number | undefined }[], index: number): [number, number] {
  let lower = 0;
  let upper = Infinity;
  for (let i = index - 1; i >= 0; i--) {
    const line = rows[i]?.parent;
    if (line !== undefined) { lower = line; break; }
  }
  for (let i = index; i < rows.length; i++) {
    const line = rows[i]?.parent;
    if (line !== undefined) { upper = line; break; }
  }
  return [lower, upper];
}

export function restoredNames(blocks: TestBlock[], parent: string, changed: string, data: PreservationOrigins): Map<string, TestBlock> {
  const old = guardParts(parent).blocks;
  const currentKeys = new Set(blocks.map(block => block.key));
  const changedKeys = new Set(guardParts(changed).blocks.map(block => block.key));
  const origins = new Map(data.parent.map(row => [origin(row), row.line]));
  const present = new Set([...data.changed, ...data.today].map(origin));
  const rows = data.today.map(row => ({ parent: origins.get(origin(row)) }));
  const result = new Map<string, TestBlock>();
  let cursor = 0;
  for (const block of blocks) {
    const declaration = data.today.find(row => row.line === block.line);
    if (!declaration || !data.own.has(origin(declaration))) continue;
    const [lower, upper] = bounds(rows, block.line - 1);
    const previous = old.slice(cursor).filter(entry => !currentKeys.has(entry.key) && !changedKeys.has(entry.key))
      .filter(entry => entry.line > lower && entry.line < upper)
      .find(entry => data.parent.some(row => row.line === entry.line && !present.has(origin(row)))
        && data.today.some(row => block.protectedLines?.includes(row.line)
          && entry.protectedLines?.includes(origins.get(origin(row)) ?? -1)));
    if (previous) {
      cursor = old.indexOf(previous) + 1;
      result.set(block.key, previous);
    }
  }
  return result;
}

function removedParentRows(block: TestBlock | undefined, data: PreservationOrigins): BlameLine[] {
  const lines = new Set(block?.protectedLines ?? []);
  const changed = new Set(data.changed.map(origin));
  return data.parent.filter(row => lines.has(row.line) && !changed.has(origin(row)));
}

const indentation = (text: string): number => text.length - text.trimStart().length;

function extent(rows: string[], index: number): string[] {
  const result: string[] = [];
  const depth = indentation(rows[index] ?? '');
  for (const row of rows.slice(index + 1)) {
    if (indentation(row) <= depth) break;
    result.push(key(row));
  }
  return result;
}

function contained(rows: string[], parent: string[]): boolean {
  let cursor = 0;
  return rows.every(row => {
    const found = parent.indexOf(row, cursor);
    cursor = found + 1;
    return found >= 0;
  });
}

function safeControl(row: BlameLine, parent: BlameLine[], candidate: string[], today: ReadonlySet<string>): boolean {
  if (!/^(?:if|else|for|while|do|switch|try|catch)\b/u.test(key(row.text)) || today.has(key(row.text))) return true;
  const rows = parent.map(entry => entry.text);
  const interiors = rows.flatMap((text, index) => key(text) === key(row.text) ? [extent(rows, index)] : []);
  return candidate.every((text, index) => key(text) !== key(row.text)
    || interiors.some(inside => contained(extent(candidate, index), inside)));
}

function restorableRows(block: TestBlock | undefined, data: PreservationOrigins, candidate: string[], today: ReadonlySet<string>): Removed[] {
  const available = new Set(candidate.map(key));
  const lines = new Set(block?.protectedLines ?? []);
  const rows = data.parent.filter(row => lines.has(row.line) && row.text.trim());
  const removed = new Set(removedParentRows(block, data).map(row => row.line));
  const indent = (row: BlameLine): number => indentation(row.text);
  return rows.filter((row, index) => {
    if (!removed.has(row.line) || !available.has(key(row.text)) || !safeControl(row, rows, candidate, today)) return false;
    const opener = rows.slice(0, index).findLast(previous => indent(previous) < indent(row));
    const next = rows[index + 1];
    const present = (other: BlameLine): boolean => !removed.has(other.line) || available.has(key(other.text));
    return (!opener || present(opener)) && (!next || indent(next) <= indent(row) || present(next));
  }).map(row => ({ text: key(row.text), line: row.line }));
}

interface Row { text: string; parentText?: string; parent: number | undefined; optional: boolean }
interface Removed { text: string; line: number }

function remember(states: Map<number, number>, today: number, removed: number): void {
  if (removed < (states.get(today) ?? Infinity)) states.set(today, removed);
}

function firstRestored(rows: Removed[], start: number, lower: number): number {
  let end = rows.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if ((rows[middle]?.line ?? Infinity) <= lower) start = middle + 1;
    else end = middle;
  }
  return start;
}

function advance(text: string, today: Row[], states: Map<number, number>, byText: ReadonlyMap<string, Removed[]>,
  limits: [number, number][]): Map<number, number> {
  const next = new Map<number, number>();
  for (let index = 0; index <= today.length; index++) {
    const cursor = states.get(index);
    if (cursor === undefined) continue;
    const row = today[index];
    if (row?.optional) remember(states, index + 1, cursor);
    if (row?.text === text || row?.parentText === text) remember(next, index + 1, cursor);
    const [lower, upper] = limits[index] ?? [0, Infinity];
    const choices = byText.get(text) ?? [];
    const restored = choices[firstRestored(choices, 0, Math.max(lower, cursor))];
    // Smaller removed cursors dominate larger ones: every removed row is optional.
    if (restored && restored.line < upper) remember(next, index, restored.line);
  }
  return next;
}

function matches(candidate: string[], today: Row[], removed: Removed[]): boolean {
  const byText = new Map<string, Removed[]>();
  for (const row of removed) {
    const entries = byText.get(row.text) ?? [];
    entries.push(row);
    byText.set(row.text, entries);
  }
  const limits = Array.from({ length: today.length + 1 }, (_, index) => bounds(today, index));
  let states = new Map([[0, 0]]);
  for (const text of candidate) {
    states = advance(text, today, states, byText, limits);
    if (!states.size) return false;
  }
  return [...states.keys()].some(index => today.slice(index).every(row => row.optional));
}

function preserved(block: TestBlock, replacement: TestBlock, previous: TestBlock | undefined, data: PreservationOrigins): boolean {
  const candidate = replacement.text.split('\n').filter(row => row.trim()).map(key);
  const parent = new Map(data.parent.map(row => [origin(row), row.line]));
  const byLine = new Map(data.today.map(row => [row.line, row]));
  const today = (block.protectedRows ?? []).map(row => {
    const blame = byLine.get(row.line);
    return { text: key(row.text), parent: blame && parent.get(origin(blame)), optional: !!blame && data.own.has(origin(blame)) };
  });
  const removed = restorableRows(previous, data, replacement.text.split('\n').filter(row => row.trim()),
    new Set(today.map(row => row.text)));
  return matches(candidate, today, removed);
}

function replacementScope(parent: TestBlock, current: TestBlock[], next: ReadonlyMap<string, TestBlock>,
  data: PreservationOrigins): TestBlock | undefined {
  const origins = new Set(data.parent.filter(row => parent.protectedLines?.includes(row.line)).map(origin));
  const lines = new Set(data.today.filter(row => origins.has(origin(row))).map(row => row.line));
  const block = current.find(block => block.protectedLines?.some(line => lines.has(line)) && next.has(block.key));
  return block && next.get(block.key);
}

export function preservesFile(parent: string, candidate: string, data: PreservationOrigins): boolean {
  const origins = new Map(data.parent.map(row => [origin(row), row]));
  const today = data.today.filter(row => row.text.trim()).map(row => {
    const previous = origins.get(origin(row));
    return { text: key(row.text), ...(previous ? { parentText: key(previous.text) } : {}),
      parent: previous?.line, optional: data.own.has(origin(row)) };
  });
  const rows = candidate.split('\n').filter(row => row.trim());
  const parts = guardParts(parent);
  const current = guardParts(data.today.map(row => row.text).join('\n'));
  const next = guardParts(candidate);
  const replacements = new Map([next.prefix, ...next.blocks].map(block => [block.key, block]));
  const currentBlocks = new Map([current.prefix, ...current.blocks].map(block => [block.key, block]));
  const removed = [parts.prefix, ...parts.blocks].flatMap(block => {
    const scope = replacements.get(block.key) ?? replacementScope(block, current.blocks, replacements, data);
    const candidateRows = scope?.text.split('\n').filter(row => row.trim()) ?? [];
    const currentRows = currentBlocks.get(scope?.key ?? block.key)?.text.split('\n') ?? [];
    return restorableRows(block, data, candidateRows, new Set(currentRows.map(key)));
  }).sort((a, b) => a.line - b.line);
  return matches(rows.map(key), today, removed);
}

export function preserveMixedBlocks(file: string, blocks: TestBlock[], next: ReadonlyMap<string, TestBlock>,
  data: PreservationOrigins, parents: ReadonlyMap<string, TestBlock>, renamed: ReadonlyMap<string, TestBlock>): string[] {
  return blocks.flatMap(block => {
    const replacement = next.get(block.key);
    const previous = parents.get(block.key) ?? renamed.get(block.key);
    const rows = data.today.filter(row => block.protectedLines?.includes(row.line));
    const owned = rows.some(row => data.own.has(origin(row)));
    const mixed = block.key === 'outside' || rows.some(row => !data.own.has(origin(row)));
    if (!replacement || !owned || !mixed || preserved(block, replacement, previous, data)) return [];
    return [`${file}:${String(replacement.line)}: test "${block.name}" was edited outside the lines of this change.`];
  });
}
