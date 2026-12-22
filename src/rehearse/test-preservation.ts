import { meaningful, origin, type BlameLine } from './git-data.js';
import { guardParts, type TestBlock } from './test-blocks.js';

export interface PreservationOrigins { parent: BlameLine[]; changed: BlameLine[]; today: BlameLine[]; own: ReadonlySet<string> }
const key = (text: string): string => text.trim();
const withoutComma = (text: string): string => key(text).replace(/,$/u, '');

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
  for (const block of blocks) {
    const declaration = data.today.find(row => row.line === block.line);
    if (!declaration || !data.own.has(origin(declaration))) continue;
    const [lower, upper] = bounds(rows, block.line - 1);
    const previous = old.filter(entry => !currentKeys.has(entry.key) && !changedKeys.has(entry.key))
      .filter(entry => entry.line > lower && entry.line < upper)
      .find(entry => data.parent.some(row => row.line === entry.line && !present.has(origin(row))));
    if (previous) result.set(block.key, previous);
  }
  return result;
}

function commaNeighbours(block: TestBlock, data: PreservationOrigins, next: string): Set<string> {
  const available = new Set(next.split('\n').map(key));
  const result = new Set<string>();
  const rows = data.today.filter(row => block.protectedLines?.includes(row.line) && meaningful(row.text));
  for (const [index, row] of rows.entries()) {
    if (!data.own.has(origin(row)) || available.has(key(row.text))) continue;
    const previous = rows[index - 1];
    if (previous) result.add(withoutComma(previous.text));
  }
  return result;
}

interface Row { text: string; parent: number | undefined; optional: boolean }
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
    if (row?.text === text) remember(next, index + 1, cursor);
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

function preserved(block: TestBlock, replacement: TestBlock, data: PreservationOrigins): boolean {
  const commas = commaNeighbours(block, data, replacement.text);
  const normalize = (text: string): string => commas.has(withoutComma(text)) ? withoutComma(text) : key(text);
  const candidate = replacement.text.split('\n').filter(row => row.trim()).map(normalize);
  const available = new Set(candidate);
  const parent = new Map(data.parent.map(row => [origin(row), row.line]));
  const changed = new Set(data.changed.map(origin));
  const byLine = new Map(data.today.map(row => [row.line, row]));
  const today = (block.protectedRows ?? []).map(row => {
    const blame = byLine.get(row.line);
    return { text: normalize(row.text), parent: blame && parent.get(origin(blame)), optional: !!blame && data.own.has(origin(blame)) };
  });
  const removed = data.parent.filter(row => !changed.has(origin(row)) && available.has(normalize(row.text)))
    .map(row => ({ text: normalize(row.text), line: row.line }));
  return matches(candidate, today, removed);
}

export function preserveMixedBlocks(file: string, blocks: TestBlock[], next: ReadonlyMap<string, TestBlock>,
  data: PreservationOrigins): string[] {
  return blocks.flatMap(block => {
    const replacement = next.get(block.key);
    const rows = data.today.filter(row => block.protectedLines?.includes(row.line));
    const owned = rows.some(row => data.own.has(origin(row)));
    const mixed = block.key === 'outside' || rows.some(row => !data.own.has(origin(row)));
    if (!replacement || !owned || !mixed || preserved(block, replacement, data)) return [];
    return [`${file}:${String(replacement.line)}: test "${block.name}" was edited outside the lines of this change.`];
  });
}
