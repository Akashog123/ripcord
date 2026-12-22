import { meaningful, origin, type BlameLine } from './git-data.js';
import { declarationKey, declaredTests } from './test-blocks.js';
import { editHunks } from './test-permissions.js';
import type { PreservationOrigins } from './test-preservation.js';

export const rowKey = (text: string): string => text.trim().replace(/,$/u, '').trimEnd();

export function commaLines(patch: string, data: PreservationOrigins): BlameLine[] {
  const replacements = new Map<number, BlameLine>();
  const changed = new Map(data.changed.map(row => [row.line, row]));
  const today = new Map(data.today.map(row => [row.line, row]));
  for (const hunk of editHunks(patch)) {
    for (const [index, text] of hunk.before.entries()) {
      const previous = changed.get(hunk.old + index);
      const matches = hunk.after.flatMap((row, i) => rowKey(row) === rowKey(text) ? [i] : []);
      const current = matches.length === 1 ? today.get(hunk.next + (matches[0] ?? 0)) : undefined;
      if (previous && current && data.own.has(origin(previous)) && rowKey(current.text) === rowKey(text)
        && hunk.before.filter(row => rowKey(row) === rowKey(text)).length === 1) {
        replacements.set(current.line, { ...current, commit: previous.commit, original: previous.original });
      }
    }
  }
  return data.today.map(row => replacements.get(row.line) ?? row);
}

function counts(rows: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const row of rows) result.set(rowKey(row), (result.get(rowKey(row)) ?? 0) + 1);
  return result;
}

function requiredRows(patch: string, data: PreservationOrigins): string[] {
  const present = new Set(data.today.map(origin));
  const retained = new Set(data.changed.map(origin));
  const parent = new Map(data.parent.map(row => [row.line, row]));
  const changed = new Map(data.changed.map(row => [row.line, row]));
  const survives = (row: BlameLine | undefined): boolean => !!row && present.has(origin(row));
  return editHunks(patch).flatMap(hunk => {
    const required = hunk.after.length ? hunk.after.every((_, i) => survives(changed.get(hunk.next + i)))
      : survives(parent.get(hunk.old - 1)) && survives(parent.get(hunk.old + hunk.before.length));
    return required ? hunk.before.filter((text, i) => {
      const row = parent.get(hunk.old + i);
      return meaningful(text) && !!row && !retained.has(origin(row));
    }) : [];
  });
}

export function completenessProblems(file: string, patch: string, candidate: string, data: PreservationOrigins): string[] {
  const required = requiredRows(patch, data);
  const foreign = data.today.filter(row => !data.own.has(origin(row))).map(row => row.text);
  const expected = counts([...foreign, ...required]);
  const actual = counts(candidate.split('\n'));
  return [...new Set(required.map(rowKey))].filter(text => (actual.get(text) ?? 0) < (expected.get(text) ?? 0))
    .map(text => `${file}: "${text}" stood here before this change and was not put back.`);
}

export function missingParentTests(file: string, parent: string, changed: string, candidate: string): string[] {
  const own = new Set(declaredTests(changed).map(declarationKey));
  const next = new Set(declaredTests(candidate).map(declarationKey));
  return declaredTests(parent).filter(test => !own.has(declarationKey(test)) && !next.has(declarationKey(test)))
    .map(test => `${file}: test "${test.name}" existed before this change and may not disappear.`);
}

export function removableNewFile(parent: string | null, changed: string, today: string, candidate: string): boolean {
  if (parent !== null || candidate.trim()) return false;
  const own = new Set(declaredTests(changed).map(declarationKey));
  return declaredTests(today).every(test => own.has(declarationKey(test)));
}
