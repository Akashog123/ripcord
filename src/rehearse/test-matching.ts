import type { TestRecord } from './events.js';
import { declarationKey, declaredTests, type Declaration } from './test-blocks.js';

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
