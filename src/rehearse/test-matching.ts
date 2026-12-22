import type { Hub } from '../git/hub.js';
import type { TestRecord } from './events.js';
import { origin, type BlameLine } from './git-data.js';
import { originalRecounted, type Recounted } from './test-permissions.js';
import { declarationKey, declaredTests, guardParts, type Declaration, type TestBlock } from './test-blocks.js';

export function matchingDeclaration(text: string, test: TestRecord): Declaration | undefined {
  const declarations = declaredTests(text);
  return declarations.find(entry => declarationKey(entry) === declarationKey(test))
    ?? declarations.findLast(entry => entry.computed && text.slice(0, entry.start).split('\n').length === test.line);
}

export function inventoryMatches(text: string, tests: readonly TestRecord[]): boolean {
  if (/\b(?:test|it)\s*\(\s*[^\s'"`]/u.test(text)) return false;
  return tests.every(test => matchingDeclaration(text, test) !== undefined);
}

export function strictParts(text: string, tests: readonly TestRecord[]): Set<string> {
  const entries = declaredTests(text);
  const parts = guardParts(text);
  const strict = new Set<string>();
  for (const entry of entries) {
    if (entry.computed && entries.filter(other => other.name === entry.name
      && JSON.stringify(other.parents) === JSON.stringify(entry.parents)).length > 1) strict.add(declarationKey(entry));
    const prefix = text.slice(text.lastIndexOf('\n', entry.start - 1) + 1, entry.start);
    const parent = entries.findLast(parent => JSON.stringify([...parent.parents, parent.name]) === JSON.stringify(entry.parents));
    const expectedDepth = parent ? parent.depth + 2 : 0;
    if (/\b(?:for|while)\b/u.test(prefix) || entry.depth !== expectedDepth) strict.add(declarationKey(entry));
  }
  for (const test of tests.filter(test => !matchingDeclaration(text, test))) {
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
