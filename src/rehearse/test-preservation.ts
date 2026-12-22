import { meaningful, origin, type BlameLine } from './git-data.js';
import { guardParts, type TestBlock } from './test-blocks.js';

export function preserveMixedBlocks(file: string, blocks: TestBlock[], next: ReadonlyMap<string, TestBlock>,
  parent: string, lines: BlameLine[], own: ReadonlySet<string>): string[] {
  const old = new Map(guardParts(parent).blocks.map(block => [block.key, block]));
  return blocks.flatMap(block => {
    const previous = old.get(block.key);
    const mixed = lines.some(line => block.protectedLines?.includes(line.line) && own.has(origin(line)));
    return previous && mixed ? preserveMixed(file, block, next.get(block.key), previous, lines, own) : [];
  });
}

const key = (text: string): string => text.trim();
const withoutComma = (text: string): string => key(text).replace(/,$/u, '');

function commaNeighbours(block: TestBlock, lines: BlameLine[], own: ReadonlySet<string>, next: string): Set<string> {
  const available = counts(next);
  const result = new Set<string>();
  const rows = lines.filter(row => block.protectedLines?.includes(row.line) && meaningful(row.text));
  for (const [index, row] of rows.entries()) {
    if (!own.has(origin(row)) || available.has(key(row.text))) continue;
    const previous = rows[index - 1];
    if (previous) result.add(withoutComma(previous.text));
  }
  return result;
}

function counts(text: string, commas: ReadonlySet<string> = new Set()): Map<string, number> {
  const result = new Map<string, number>();
  for (const row of text.split('\n').filter(meaningful)) {
    const text = commas.has(withoutComma(row)) ? withoutComma(row) : key(row);
    result.set(text, (result.get(text) ?? 0) + 1);
  }
  return result;
}

function missingForeign(block: TestBlock, lines: BlameLine[], own: ReadonlySet<string>, next: Map<string, number>, commas: ReadonlySet<string>): boolean {
  const protectedLines = new Set(block.protectedLines);
  for (const row of lines.filter(row => protectedLines.has(row.line) && !own.has(origin(row)) && meaningful(row.text))) {
    const text = commas.has(withoutComma(row.text)) ? withoutComma(row.text) : key(row.text);
    const count = next.get(text) ?? 0;
    if (!count) return true;
    next.set(text, count - 1);
  }
  return false;
}

function preserveMixed(file: string, block: TestBlock, replacement: TestBlock | undefined,
  parent: TestBlock, lines: BlameLine[], own: ReadonlySet<string>): string[] {
  if (!replacement) return [];
  const commas = commaNeighbours(block, lines, own, replacement.text);
  const next = counts(replacement.text, commas);
  const today = counts(block.text, commas);
  const old = counts(parent.text, commas);
  const invented = [...next].some(([text, count]) => count > Math.max(today.get(text) ?? 0, old.get(text) ?? 0));
  if (!invented && !missingForeign(block, lines, own, next, commas)) return [];
  return [`${file}:${String(replacement.line)}: test "${block.name}" was edited outside the lines of this change.`];
}
