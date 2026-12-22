import { meaningful, origin, type BlameLine } from './git-data.js';
import { declarationKey, declaredTests, testSpans, unreadableTestCalls, type Declaration } from './test-blocks.js';
import { editHunks } from './test-permissions.js';
import { omittedTestRows, restoredLaterRows, type PreservationOrigins } from './test-preservation.js';

interface Requirement { rows: BlameLine[]; minimum: number; exempt: number[] }
const textKey = (text: string): string => text.trim().replace(/,$/u, '').trimEnd();

export function commaLines(patch: string, data: PreservationOrigins): BlameLine[] {
  const replacements = new Map<number, BlameLine>();
  const changed = new Map(data.changed.map(row => [row.line, row]));
  const today = new Map(data.today.map(row => [row.line, row]));
  for (const hunk of editHunks(patch)) {
    for (const [index, text] of hunk.before.entries()) {
      const previous = changed.get(hunk.old + index);
      const matches = hunk.after.flatMap((row, i) => textKey(row) === textKey(text) ? [i] : []);
      const current = matches.length === 1 ? today.get(hunk.next + (matches[0] ?? 0)) : undefined;
      if (previous && current && data.own.has(origin(previous)) && current.text.trim() !== text.trim()
        && hunk.before.filter(row => textKey(row) === textKey(text)).length === 1) {
        replacements.set(current.line, { ...current, commit: previous.commit, original: previous.original });
      }
    }
  }
  return data.today.map(row => replacements.get(row.line) ?? row);
}

function counts(rows: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const row of rows) {
    const key = textKey(row);
    result.set(key, (result.get(key) ?? 0) + 1);
  }
  return result;
}

function declarations(text: string): { keys: Set<string>; names: Set<string> } {
  const tests = declaredTests(text).filter(test => !test.suite);
  return { keys: new Set(tests.map(declarationKey)), names: new Set(tests.map(test => test.name)) };
}

function present(test: Declaration, inventory: ReturnType<typeof declarations>): boolean {
  return inventory.keys.has(declarationKey(test)) || inventory.names.has(test.name);
}

type Span = ReturnType<typeof testSpans>[number];

function inside(line: number, tests: Span[]): boolean {
  return tests.some(test => line >= test.line && line <= test.endLine);
}

function laterRemoved(tests: Span[], changed: ReturnType<typeof declarations>, today: ReturnType<typeof declarations>): Span[] {
  return tests.filter(test => present(test, changed) && !present(test, today));
}

function requirements(patch: string, data: PreservationOrigins): Requirement[] {
  const live = new Set(data.today.map(origin));
  const retained = new Set(data.changed.map(origin));
  const parent = new Map(data.parent.map(row => [row.line, row]));
  const changed = new Map(data.changed.map(row => [row.line, row]));
  const tests = testSpans(data.parent.map(row => row.text).join('\n'));
  const today = declarations(data.today.map(row => row.text).join('\n'));
  const afterChange = declarations(data.changed.map(row => row.text).join('\n'));
  const survives = (line: number): boolean => {
    const row = changed.get(line);
    return !!row && live.has(origin(row));
  };
  const excused = laterRemoved(tests, afterChange, today);
  const deleted = tests.filter(test => !present(test, afterChange));
  return editHunks(patch).flatMap(hunk => {
    const rows = hunk.before.flatMap((text, index) => {
      const row = parent.get(hunk.old + index);
      return meaningful(text) && row && !retained.has(origin(row)) ? [row] : [];
    });
    const exempt = rows.filter(row => inside(row.line, excused)).map(row => row.line);
    const needed = rows.filter(row => !inside(row.line, excused));
    if (!hunk.after.length) return [{ rows: needed, minimum: needed.length, exempt }];
    const hasTest = declaredTests(hunk.after.join('\n')).some(test => !test.suite);
    const mandatory = hasTest ? [] : needed.filter(row => inside(row.line, deleted));
    const quota = needed.filter(row => !mandatory.includes(row));
    const remaining = hunk.after.filter((_, index) => survives(hunk.next + index)).length;
    const minimum = Math.ceil(quota.length * remaining / hunk.after.length);
    return [{ rows: mandatory, minimum: mandatory.length, exempt: [] },
      { rows: quota, minimum, exempt: [...exempt, ...(minimum ? [] : quota.map(row => row.line))] }];
  });
}

function unfulfilled(required: Requirement[], available: Map<string, number>): Requirement[] {
  const open = required.filter(hunk => hunk.minimum > 0)
    .sort((a, b) => Number(b.minimum === b.rows.length) - Number(a.minimum === a.rows.length));
  const users = new Map<string, number>();
  for (const hunk of open) for (const text of new Set(hunk.rows.map(row => textKey(row.text)))) users.set(text, (users.get(text) ?? 0) + 1);
  return open.filter(hunk => {
    const rows = hunk.rows.map(row => textKey(row.text));
    for (const text of new Set(rows)) users.set(text, (users.get(text) ?? 0) - 1);
    rows.sort((a, b) => (users.get(a) ?? 0) - (users.get(b) ?? 0));
    let needed = hunk.minimum;
    for (const text of rows) {
      if (!needed || !(available.get(text) ?? 0)) continue;
      available.set(text, (available.get(text) ?? 0) - 1);
      needed--;
    }
    return needed > 0;
  });
}

function creditRestorations(required: Requirement[], restored: ReadonlyMap<number, number>, available: Map<string, number>): Requirement[] {
  return required.map(hunk => {
    const rows = hunk.rows.filter(row => {
      const text = textKey(row.text);
      if (!restored.has(row.line) || !(available.get(text) ?? 0)) return true;
      available.set(text, (available.get(text) ?? 0) - 1);
      return false;
    });
    return { ...hunk, rows, minimum: Math.max(0, hunk.minimum - (hunk.rows.length - rows.length)) };
  });
}

function completeness(file: string, candidate: string, data: PreservationOrigins, required: Requirement[]): string[] {
  const omitted = omittedTestRows(candidate, data);
  const restored = restoredLaterRows(data, required.flatMap(hunk => hunk.rows), omitted);
  const credited = new Set(restored.values());
  const candidateRows = candidate.split('\n');
  const remaining = (data.remaining ?? []).map(row => ({ ...row, text: candidateRows[row.line - 1] ?? row.text }));
  const ownRestored = restoredLaterRows({ ...data, today: remaining },
    required.flatMap(hunk => hunk.rows).filter(row => !restored.has(row.line)), new Set(), true);
  const ownCredited = new Set(ownRestored.values());
  const foreign = counts([
    ...data.today.filter(row => !data.own.has(origin(row)) && !credited.has(row.line) && !omitted.has(row.line)),
    ...remaining.filter(row => data.own.has(origin(row)) && !ownCredited.has(row.line)),
  ].map(row => row.text));
  const actual = counts(candidateRows);
  const available = new Map([...actual].map(([text, count]) => [text, Math.max(0, count - (foreign.get(text) ?? 0))]));
  return unfulfilled(creditRestorations(required, new Map([...restored, ...ownRestored]), available), available).map(hunk => {
    const missing = hunk.rows.find(row => !available.get(textKey(row.text))) ?? hunk.rows[0];
    return `${file}: "${textKey(missing?.text ?? '')}" stood here before this change and was not put back.`;
  });
}

export function completenessProblems(file: string, patch: string, candidate: string, data: PreservationOrigins): string[] {
  return completeness(file, candidate, data, requirements(patch, data));
}

export function fileRuleProblems(file: string, patch: string, candidate: string, data: PreservationOrigins): string[] {
  const required = requirements(patch, data);
  const today = declarations(data.today.map(row => row.text).join('\n'));
  const changed = declarations(data.changed.map(row => row.text).join('\n'));
  const next = declarations(candidate);
  const exempt = new Set(required.flatMap(hunk => hunk.exempt));
  const tests = testSpans(data.parent.map(row => row.text).join('\n'));
  const excused = laterRemoved(tests, changed, today);
  const missing = tests
    .filter(test => !exempt.has(test.line) && !inside(test.line, excused) && !present(test, next))
    .map(test => `${file}: test "${test.name}" existed before this change and may not disappear.`);
  return [...completeness(file, candidate, data, required), ...missing];
}

export function removableNewFile(parent: string | null, changed: string, today: string, candidate: string,
  data: PreservationOrigins): boolean {
  if (parent !== null || candidate.trim()) return false;
  const own = new Set(declaredTests(changed).map(declarationKey));
  const lines = new Map(data.today.map(row => [row.line, row]));
  return declaredTests(today).every(test => own.has(declarationKey(test)))
    && unreadableTestCalls(today).every(line => {
      const row = lines.get(line);
      return !!row && data.own.has(origin(row));
    });
}
