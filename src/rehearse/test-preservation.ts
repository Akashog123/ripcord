import { meaningful, origin, type BlameLine } from './git-data.js';
import { declarationKey, declaredTests, testSpans } from './test-blocks.js';
import { fileRows, rowMatches, type FileRow } from './test-rows.js';

export interface PreservationOrigins { parent: BlameLine[]; changed: BlameLine[]; today: BlameLine[]; own: ReadonlySet<string>; remaining?: BlameLine[] }
interface Row extends FileRow { parentText: string | undefined; parent: number | undefined; optional: boolean; shift: number }
interface MatchData { today: Row[]; candidate: FileRow[]; removed: Map<string, FileRow[]>; limits: [number, number][]; shifts: number[] }
interface RestorationChoices { rows: FileRow[]; matches: Map<number, Map<number, number>> }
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

function depthShifts(rows: Row[]): number[] {
  const shifts: number[] = [];
  let nearest = 0;
  for (let index = rows.length; index >= 0; index--) {
    const row = rows[index];
    if (row?.parent !== undefined) nearest = row.shift;
    shifts[index] = nearest;
  }
  nearest = 0;
  for (let index = 0; index <= rows.length; index++) {
    shifts[index] = Math.max(shifts[index] ?? 0, nearest);
    const row = rows[index];
    if (row?.parent !== undefined) nearest = row.shift;
  }
  return shifts;
}

function introductionOrigins(data: PreservationOrigins, changed: ReadonlySet<string>): Set<string> {
  const origins = new Set(data.parent.filter(row => meaningful(row.text)).map(origin));
  const rows = new Map(data.parent.map(row => [row.line, row]));
  const removed = testSpans(data.parent.map(row => row.text).join('\n')).filter(test => !changed.has(declarationKey(test)));
  for (const test of removed) {
    for (let line = test.line; line <= test.endLine; line++) {
      const row = rows.get(line);
      if (row) origins.add(origin(row));
    }
  }
  return origins;
}

export function omittedTestRows(candidate: string, data: PreservationOrigins): Set<number> {
  const parent = new Set(declaredTests(data.parent.map(row => row.text).join('\n')).map(declarationKey));
  const next = new Set(declaredTests(candidate).map(declarationKey));
  const tests = testSpans(data.changed.map(row => row.text).join('\n'));
  const origins = introductionOrigins(data, new Set(tests.map(declarationKey)));
  const changed = new Map(data.changed.map(row => [row.line, row]));
  const introduced = new Set(tests.filter(test => {
    if (parent.has(declarationKey(test))) return false;
    for (let line = test.line; line <= test.endLine; line++) {
      const row = changed.get(line);
      if (row && origins.has(origin(row))) return false;
    }
    return true;
  }).map(declarationKey));
  return new Set(testSpans(data.today.map(row => row.text).join('\n'))
    .filter(test => introduced.has(declarationKey(test)) && !next.has(declarationKey(test)))
    .flatMap(test => Array.from({ length: test.endLine - test.line + 1 }, (_, index) => test.line + index)));
}

const restoredText = (text: string): string => text.trim().replace(/,$/u, '').trimEnd();

function restorationIndex(removed: BlameLine[]): Map<string, BlameLine[]> {
  const index = new Map<string, BlameLine[]>();
  for (const row of removed) {
    const text = restoredText(row.text);
    const rows = index.get(text) ?? [];
    rows.push(row);
    index.set(text, rows);
  }
  return index;
}

function restoredCopy(old: BlameLine, row: BlameLine, depths?: { parent: FileRow[]; candidate: FileRow[] }): boolean {
  return !depths || (depths.candidate[row.line - 1]?.depth ?? 0) <= (depths.parent[old.line - 1]?.depth ?? 0);
}

export function restoredLaterRows(data: PreservationOrigins, removed: BlameLine[], omitted: ReadonlySet<number>, onlyOwn = false): Map<number, number> {
  const restored = new Map<number, number>();
  if (!removed.length || !data.today.length) return restored;
  const choices = restorationIndex(removed);
  let depths: { parent: FileRow[]; candidate: FileRow[] } | undefined;
  const parent = new Map(data.parent.map(row => [origin(row), row.line]));
  const original = new Set([...parent.keys(), ...data.changed.map(origin)]);
  const today = data.today.filter(row => row.text.trim() && !omitted.has(row.line));
  const bounds = limits(today.map(row => ({ parent: parent.get(origin(row)) })));
  for (const [index, row] of today.entries()) {
    if (onlyOwn ? !data.own.has(origin(row)) : original.has(origin(row))) continue;
    const matches = choices.get(restoredText(row.text));
    if (!matches) continue;
    if (onlyOwn && !depths) depths = { parent: fileRows(data.parent.map(row => row.text).join('\n')),
      candidate: fileRows(data.today.map(row => row.text).join('\n')) };
    const [lower, upper] = bounds[index] ?? [0, Infinity];
    const previous = matches.find(old => old.line > lower && old.line < upper && !restored.has(old.line)
      && restoredCopy(old, row, depths));
    if (previous) restored.set(previous.line, row.line);
  }
  return restored;
}

function prepare(parent: string, candidate: string, data: PreservationOrigins): MatchData {
  const parentRows = fileRows(parent);
  const todayRows = fileRows(data.today.map(row => row.text).join('\n'));
  const changedRows = fileRows(data.changed.map(row => row.text).join('\n'));
  const changedDepths = new Map(data.changed.map(row => [origin(row), changedRows[row.line - 1]?.depth]));
  const origins = new Map(data.parent.map(row => [origin(row), row]));
  const omitted = omittedTestRows(candidate, data);
  const today = data.today.filter(row => row.text.trim()).map(row => {
    const previous = origins.get(origin(row));
    const shape = todayRows[row.line - 1];
    const old = previous && parentRows[previous.line - 1];
    return { ...shape, text: row.text.trim(), line: row.line, depth: Math.max(shape?.depth ?? 0, old?.depth ?? 0),
      code: shape?.code ?? false, closing: false, parentText: old?.text,
      shift: Math.max(0, (shape?.depth ?? 0) - (changedDepths.get(origin(row)) ?? old?.depth ?? 0)),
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
  return { today, candidate: fileRows(candidate).filter(row => row.text), removed, limits: limits(today), shifts: depthShifts(today) };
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

function withinDepth(row: FileRow, candidate: FileRow, shift = 0): boolean {
  return candidate.depth <= row.depth + shift && (!row.code || candidate.code);
}

function nextRestored(candidate: FileRow, choices: RestorationChoices, lower: number, shift: number, depth: boolean): FileRow | undefined {
  let matches = choices.matches.get(shift);
  if (!matches) {
    matches = new Map<number, number>();
    choices.matches.set(shift, matches);
  }
  const known = matches.get(lower);
  if (known !== undefined) return choices.rows[known];
  for (let at = firstRestored(choices.rows, lower); at < choices.rows.length; at++) {
    const row = choices.rows[at];
    if (row && rowMatches(row.text, candidate) && (!depth || withinDepth(row, candidate, shift))) {
      matches.set(lower, at);
      return row;
    }
  }
  matches.set(lower, -1);
  return undefined;
}

function restore(next: Map<number, number>, index: number, cursor: number, candidate: FileRow, data: MatchData,
  depth: boolean, choices: RestorationChoices): void {
  if (!choices.rows.length) return;
  const [lower, upper] = data.limits[index] ?? [0, Infinity];
  const row = nextRestored(candidate, choices, Math.max(lower, cursor), data.shifts[index] ?? 0, depth);
  if (row && row.line < upper) remember(next, index, row.line);
}

function comparable(row: Row, candidate: FileRow, depth: boolean): boolean {
  const text = rowMatches(row.text, candidate) || (row.parentText !== undefined && rowMatches(row.parentText, candidate));
  return text && (!depth || withinDepth(row, candidate));
}

function advance(candidate: FileRow, states: Map<number, number>, data: MatchData, depth: boolean): Map<number, number> {
  const next = new Map<number, number>();
  const choices: RestorationChoices = { rows: data.removed.get(restoredText(candidate.text)) ?? [], matches: new Map() };
  for (let index = 0; index <= data.today.length; index++) {
    const cursor = states.get(index);
    if (cursor === undefined) continue;
    const row = data.today[index];
    if (row?.optional) remember(states, index + 1, cursor);
    if (row && comparable(row, candidate, depth)) remember(next, index + 1, cursor);
    // A smaller removed cursor dominates larger ones because every removed row is optional here.
    restore(next, index, cursor, candidate, data, depth, choices);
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
