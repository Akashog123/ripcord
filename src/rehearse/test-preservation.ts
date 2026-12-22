import { meaningful, origin, type BlameLine } from './git-data.js';
import { declarationKey, declaredTests, testSpans } from './test-blocks.js';
import { fileRows, rowMatches, type FileRow } from './test-rows.js';

export interface PreservationOrigins { parent: BlameLine[]; changed: BlameLine[]; today: BlameLine[]; own: ReadonlySet<string> }
interface Row extends FileRow { parentText: string | undefined; parent: number | undefined; optional: boolean }
interface MatchData { today: Row[]; candidate: FileRow[]; removed: Map<string, FileRow[]>; limits: [number, number][] }
type Failure = { candidate: FileRow } | { missing: Row };

function limits(rows: { parent: number | undefined }[]): [number, number][] {
  const result: [number, number][] = [];
  let upper = Infinity;
  for (let index = rows.length; index >= 0; index--) {
    upper = rows[index]?.parent ?? upper;
    result[index] = [0, upper];
  }
  let lower = 0;
  for (let index = 0; index <= rows.length; index++) {
    const bound = result[index];
    if (bound) bound[0] = lower;
    lower = rows[index]?.parent ?? lower;
  }
  return result;
}

export function omittedTestRows(candidate: string, data: PreservationOrigins): Set<number> {
  const parent = new Set(declaredTests(data.parent.map(row => row.text).join('\n')).map(declarationKey));
  const next = new Set(declaredTests(candidate).map(declarationKey));
  const origins = new Set(data.parent.map(origin));
  const changed = new Map(data.changed.map(row => [row.line, row]));
  const introduced = new Set(testSpans(data.changed.map(row => row.text).join('\n')).filter(test => {
    if (parent.has(declarationKey(test))) return false;
    for (let line = test.line; line <= test.endLine; line++) {
      const row = changed.get(line);
      if (row && meaningful(row.text) && origins.has(origin(row))) return false;
    }
    return true;
  }).map(declarationKey));
  return new Set(testSpans(data.today.map(row => row.text).join('\n'))
    .filter(test => introduced.has(declarationKey(test)) && !next.has(declarationKey(test)))
    .flatMap(test => Array.from({ length: test.endLine - test.line + 1 }, (_, index) => test.line + index)));
}

export function restoredLaterRows(data: PreservationOrigins, removed: BlameLine[], omitted: ReadonlySet<number>): Map<number, number> {
  const parent = new Map(data.parent.map(row => [origin(row), row.line]));
  const original = new Set([...parent.keys(), ...data.changed.map(origin)]);
  const today = data.today.filter(row => row.text.trim() && !omitted.has(row.line));
  const bounds = limits(today.map(row => ({ parent: parent.get(origin(row)) })));
  const restored = new Map<number, number>();
  for (const [index, row] of today.entries()) {
    if (original.has(origin(row))) continue;
    const [lower, upper] = bounds[index] ?? [0, Infinity];
    const previous = removed.find(old => old.line > lower && old.line < upper && !restored.has(old.line)
      && old.text.trim().replace(/,$/u, '').trimEnd() === row.text.trim().replace(/,$/u, '').trimEnd());
    if (previous) restored.set(previous.line, row.line);
  }
  return restored;
}

function prepare(parent: string, candidate: string, data: PreservationOrigins): MatchData {
  const parentRows = fileRows(parent);
  const todayRows = fileRows(data.today.map(row => row.text).join('\n'));
  const origins = new Map(data.parent.map(row => [origin(row), row]));
  const omitted = omittedTestRows(candidate, data);
  const today = data.today.filter(row => row.text.trim()).map(row => {
    const previous = origins.get(origin(row));
    const shape = todayRows[row.line - 1];
    const old = previous && parentRows[previous.line - 1];
    return { ...shape, text: row.text.trim(), line: row.line, depth: Math.max(shape?.depth ?? 0, old?.depth ?? 0),
      code: shape?.code ?? false, closing: false, parentText: old?.text,
      parent: omitted.has(row.line) ? undefined : previous?.line, optional: omitted.has(row.line) || data.own.has(origin(row)) };
  });
  const retained = new Set(data.changed.map(origin));
  const removed = new Map<string, FileRow[]>();
  for (const row of data.parent.filter(row => row.text.trim() && !retained.has(origin(row)))) {
    const entry = parentRows[row.line - 1];
    if (!entry) continue;
    const key = entry.text.replace(/,$/u, '').trimEnd();
    const entries = removed.get(key) ?? [];
    entries.push(entry);
    removed.set(key, entries);
  }
  return { today, candidate: fileRows(candidate).filter(row => row.text), removed, limits: limits(today) };
}

function remember(states: Map<number, number>, today: number, removed: number): void {
  if (removed < (states.get(today) ?? Infinity)) states.set(today, removed);
}

function firstRestored(rows: FileRow[], lower: number): number {
  let start = 0;
  let end = rows.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if ((rows[middle]?.line ?? Infinity) <= lower) start = middle + 1;
    else end = middle;
  }
  return start;
}

function restore(next: Map<number, number>, index: number, cursor: number, candidate: FileRow, data: MatchData): void {
  const [lower, upper] = data.limits[index] ?? [0, Infinity];
  const choices = data.removed.get(candidate.text.replace(/,$/u, '').trimEnd()) ?? [];
  for (let at = firstRestored(choices, Math.max(lower, cursor)); at < choices.length; at++) {
    const row = choices[at];
    if (!row || row.line >= upper) break;
    if (rowMatches(row.text, candidate)) { remember(next, index, row.line); break; }
  }
}

function comparable(row: Row, candidate: FileRow, depth: boolean): boolean {
  const text = rowMatches(row.text, candidate) || (row.parentText !== undefined && rowMatches(row.parentText, candidate));
  return text && (!depth || (candidate.depth <= row.depth && (!row.code || candidate.code)));
}

function advance(candidate: FileRow, states: Map<number, number>, data: MatchData, depth: boolean): Map<number, number> {
  const next = new Map<number, number>();
  for (let index = 0; index <= data.today.length; index++) {
    const cursor = states.get(index);
    if (cursor === undefined) continue;
    const row = data.today[index];
    if (row?.optional) remember(states, index + 1, cursor);
    if (row && comparable(row, candidate, depth)) remember(next, index + 1, cursor);
    // A smaller removed cursor dominates larger ones because every removed row is optional here.
    restore(next, index, cursor, candidate, data);
  }
  return next;
}

function match(data: MatchData, depth: boolean): Failure | undefined {
  let states = new Map([[0, 0]]);
  for (const candidate of data.candidate) {
    states = advance(candidate, states, data, depth);
    if (!states.size) return { candidate };
  }
  let furthest = 0;
  for (const index of states.keys()) {
    let end = index;
    while (data.today[end]?.optional) end++;
    if (end === data.today.length) return;
    furthest = Math.max(furthest, end);
  }
  const missing = data.today[furthest];
  return missing ? { missing } : undefined;
}

export function preservationProblems(file: string, parent: string, candidate: string, data: PreservationOrigins): string[] {
  const prepared = prepare(parent, candidate, data);
  const failure = match(prepared, true);
  if (!failure) return [];
  if ('missing' in failure) return [`${file}: "${failure.missing.text}" is not from the change and is missing.`];
  const { line, text } = failure.candidate;
  return [!match(prepared, false)
    ? `${file}:${String(line)}: "${text}" now stands inside a block or comment that did not contain it.`
    : `${file}:${String(line)}: "${text}" is neither in today's file at this place nor a row that the change removed here.`];
}

export function preservesFile(parent: string, candidate: string, data: PreservationOrigins): boolean {
  return !match(prepare(parent, candidate, data), true);
}
