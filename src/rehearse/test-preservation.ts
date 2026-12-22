import { meaningful, origin, type BlameLine } from './git-data.js';
import { guardParts, type TestBlock } from './test-blocks.js';

export function preserveMixedBlocks(file: string, blocks: TestBlock[], next: ReadonlyMap<string, TestBlock>,
  parent: string, changed: string, lines: BlameLine[], own: ReadonlySet<string>): string[] {
  const parts = (text: string): TestBlock[] => { const parts = guardParts(text); return [parts.prefix, ...parts.blocks]; };
  const old = new Map(parts(parent).map(block => [block.key, block]));
  const change = new Map(parts(changed).map(block => [block.key, block]));
  return blocks.flatMap(block => {
    const previous = old.get(block.key);
    const mixed = lines.some(line => block.protectedLines?.includes(line.line) && own.has(origin(line)));
    return previous && mixed ? preserveMixed(file, block, next.get(block.key), previous, change.get(block.key), lines, own) : [];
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
  for (const row of text.split('\n').filter(row => row.trim())) {
    const text = commas.has(withoutComma(row)) ? withoutComma(row) : key(row);
    result.set(text, (result.get(text) ?? 0) + 1);
  }
  return result;
}

function missingForeign(block: TestBlock, lines: BlameLine[], own: ReadonlySet<string>, next: string, commas: ReadonlySet<string>): boolean {
  const foreign = new Set(lines.filter(row => !own.has(origin(row))).map(row => row.line));
  const normalize = (text: string): string => commas.has(withoutComma(text)) ? withoutComma(text) : key(text);
  const available = next.split('\n').filter(row => row.trim()).map(normalize);
  let index = 0;
  for (const row of block.protectedRows?.filter(row => foreign.has(row.line)) ?? []) {
    const found = available.indexOf(normalize(row.text), index);
    if (found < 0) return true;
    index = found + 1;
  }
  return false;
}

function preserveMixed(file: string, block: TestBlock, replacement: TestBlock | undefined,
  parent: TestBlock, changed: TestBlock | undefined, lines: BlameLine[], own: ReadonlySet<string>): string[] {
  if (!replacement) return [];
  const commas = commaNeighbours(block, lines, own, replacement.text);
  const next = counts(replacement.text, commas);
  const today = counts(block.text, commas);
  const old = counts(parent.text, commas);
  const change = counts(changed?.text ?? '', commas);
  const invented = [...next].some(([text, count]) => count > (today.get(text) ?? 0)
    + Math.max(0, (old.get(text) ?? 0) - (change.get(text) ?? 0)));
  if (!invented && !missingForeign(block, lines, own, replacement.text, commas)) return [];
  return [`${file}:${String(replacement.line)}: test "${block.name}" was edited outside the lines of this change.`];
}
