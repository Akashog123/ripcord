import type { Hub } from '../git/hub.js';
import type { TestRecord } from './events.js';
import { origin, type BlameLine } from './git-data.js';
import { originalRecounted, type Recounted } from './test-permissions.js';
import { declarationKey, declaredTests, guardParts, type Declaration, type TestBlock } from './test-blocks.js';

interface DeclarationIndex { byKey: Map<string, Declaration>; computedByLine: Map<number, Declaration> }

export function declarationIndex(text: string, entries = declaredTests(text)): DeclarationIndex {
  const byKey = new Map<string, Declaration>();
  const computedByLine = new Map<number, Declaration>();
  for (const entry of entries) {
    byKey.set(declarationKey(entry), entry);
    if (entry.computed) computedByLine.set(text.slice(0, entry.start).split('\n').length, entry);
  }
  return { byKey, computedByLine };
}

export function matchingDeclaration(source: string | DeclarationIndex, test: TestRecord): Declaration | undefined {
  const index = typeof source === 'string' ? declarationIndex(source) : source;
  return index.byKey.get(declarationKey(test)) ?? index.computedByLine.get(test.line ?? -1);
}

export function inventoryMatches(text: string, tests: readonly TestRecord[]): boolean {
  if (/\b(?:test|it)\s*\(\s*[^\s'"`]/u.test(text)) return false;
  const index = declarationIndex(text);
  return tests.every(test => matchingDeclaration(index, test) !== undefined);
}

export function strictParts(text: string, tests: readonly TestRecord[]): Set<string> {
  const entries = declaredTests(text);
  const index = declarationIndex(text, entries);
  const parents = new Map(entries.map(entry => [JSON.stringify([...entry.parents, entry.name]), entry]));
  const parts = guardParts(text);
  const strict = new Set<string>();
  for (const entry of entries) {
    if (entry.computed && entries.filter(other => other.name === entry.name
      && JSON.stringify(other.parents) === JSON.stringify(entry.parents)).length > 1) strict.add(declarationKey(entry));
    const prefix = text.slice(text.lastIndexOf('\n', entry.start - 1) + 1, entry.start);
    const parent = parents.get(JSON.stringify(entry.parents));
    const expectedDepth = parent ? parent.depth + 2 : 0;
    if (/\b(?:for|while)\b/u.test(prefix) || entry.depth !== expectedDepth) strict.add(declarationKey(entry));
  }
  for (const test of tests.filter(test => !matchingDeclaration(index, test))) {
    const line = test.line;
    const part = line === null ? undefined : parts.blocks.findLast(block => line >= block.line
      && line <= text.slice(0, block.end).split('\n').length);
    strict.add('outside');
    strict.add(part?.key ?? 'outside');
  }
  for (const part of [parts.prefix, ...parts.blocks]) {
    if (/\b(?:test|it)\s*\(\s*[^\s'"`]/u.test(part.text)) strict.add(part.key);
  }
  return strict;
}

export function partLines(block: TestBlock, text: string): number[] {
  const end = text.slice(0, block.end).split('\n').length;
  const lines = block.protectedLines ?? Array.from({ length: end - block.line + 1 }, (_, index) => block.line + index);
  return lines;
}

function foreignLine(row: string, line: number, owned: Set<number>): boolean {
  return Boolean(row.slice(1).trim()) && !owned.has(line);
}

export async function foreignEdits(hub: Hub, base: string, after: string, file: string,
  lines: BlameLine[], own: Set<string>, recounted: readonly Recounted[] = [],
  protectedOnly?: ReadonlySet<number>): Promise<string[]> {
  const owned = new Set(lines.filter(line => own.has(origin(line))).map(line => line.line));
  for (const line of lines.filter(line => protectedOnly && !protectedOnly.has(line.line))) owned.add(line.line);
  const patch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', base, after, '--', file]);
  const removed = originalRecounted(patch, recounted);
  return foreignPatch(file, patch, owned, removed, recounted);
}

function foreignAddition(row: string, old: number, next: number, owned: Set<number>, recounted: readonly Recounted[]): boolean {
  return !recounted.some(line => line.line === next && line.new === row.slice(1))
    && foreignLine(row, old, owned) && !owned.has(old - 1);
}

function foreignPatch(file: string, patch: string, owned: Set<number>, removed: Set<number>, recounted: readonly Recounted[]): string[] {
  const problems = new Set<string>();
  let old = 0;
  let next = 0;
  for (const row of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u.exec(row);
    if (header) { old = Number(header[1]); next = Number(header[2]); continue; }
    if (!old) continue;
    if (row.startsWith('-')) {
      if (!removed.has(old) && foreignLine(row, old, owned)) problems.add(`${file}:${String(old)}: text outside the lines of this change was edited.`);
      old++;
    } else if (row.startsWith('+')) {
      if (foreignAddition(row, old, next, owned, recounted)) problems.add(`${file}:${String(next)}: new text outside the lines of this change.`);
      next++;
    }
  }
  return [...problems];
}
