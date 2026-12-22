import { dirname, join } from 'node:path';
import { readTestFile, testPath } from './test-path.js';
import type { Change } from '../changes/history.js';
import type { Hub } from '../git/hub.js';
import { requireCommit } from '../git/git.js';
import { blame, introduced, origin, readVersion, versionObject, type BlameLine } from './git-data.js';
import { gitUndo } from './revert.js';
import { declarationKey, declaredTests, guardParts, type TestBlock } from './test-blocks.js';
import type { TraceLine } from './trace.js';
import type { Baseline } from './baseline.js';
import { followFiles } from './trace-files.js';
import { foreignEdits, partLines, strictParts } from './test-matching.js';
import { editHunks, recountEdits, sharedTestLines, type Recounted } from './test-permissions.js';
import { preservesFile, preserveMixedBlocks, restoredNames, type PreservationOrigins } from './test-preservation.js';
export type { Recounted } from './test-permissions.js';
import { commaLines, completenessProblems, missingParentTests, removableNewFile } from './test-file-rules.js';

export interface TestPlan { file: string; original: string; object: string | null; action: 'restore' | 'merged' | 'edit'; from: string; delete: boolean; content: string | null }

interface PlanOptions { hub: Hub; base: string; change: Change }

export async function planTests({ hub, base, change }: PlanOptions): Promise<TestPlan[]> {
  requireCommit(base);
  requireCommit(change.commit);
  const folder = await hub.folder(base, { root: join(dirname(hub.path), 'test-plans'), label: 'tests' });
  try {
    for (const file of change.files.tests) await testPath(folder.path, file);
    const undo = await gitUndo({ hub, base, change, folder });
    const result: TestPlan[] = [];
    const names = await followFiles(hub, change.commit, base, change.files.tests);
    for (const [original, current] of names) {
      const file = current ?? original;
      const later = await hub.git.run(['--literal-pathspecs', 'log', '--format=%H', base, `^${change.commit}`, '--', original, file]);
      const merged = undo.conflicts.tests.includes(file) ? 'edit' : 'merged';
      const content = later.trim() ? await readTestFile(folder.path, file) : await readVersion(hub, change.parent, original);
      const index = await folder.git.run(['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', file]);
      const staged = /^(\d+) ([a-f\d]+) 0\t/u.exec(index);
      const mergedObject = staged ? `${staged[1] ?? ''} ${staged[2] ?? ''}` : null;
      const object = later.trim() ? mergedObject : await versionObject(hub, change.parent, original);
      result.push({ file, original, object, action: later.trim() ? merged : 'restore',
        from: change.parent, delete: content === null, content });
    }
    return result;
  } finally { await hub.close(folder); }
}

function owned(block: TestBlock, lines: BlameLine[], own: ReadonlySet<string>): boolean {
  if (!block.text.trim()) return false;
  const end = block.line + block.text.trimEnd().split('\n').length - 1;
  return lines.some(line => own.has(origin(line)) && (block.protectedLines
    ? block.protectedLines.includes(line.line) : line.line >= block.line && line.line <= end));
}

function inventoryProblems(file: string, today: string, after: string, parent: string, changed: string): string[] {
  const keys = (text: string): Set<string> => new Set(declaredTests(text).map(declarationKey));
  const old = keys(parent);
  const own = keys(changed);
  const next = keys(after);
  const before = keys(today);
  const problems: string[] = [];
  for (const test of declaredTests(today)) {
    const key = declarationKey(test);
    if (!next.has(key) && old.has(key)) problems.push(`${file}: test "${test.name}" existed before this change and may not disappear.`);
  }
  for (const test of declaredTests(after)) {
    const key = declarationKey(test);
    if (!before.has(key) && !(old.has(key) && !own.has(key))) problems.push(`${file}: test "${test.name}" is new, not restored.`);
  }
  return problems;
}

function withoutBlank(text: string): string {
  return text.split(/\r?\n/u).filter(line => line.trim()).map(line => line.replace(/,(\s*)$/u, '$1')).join('\n');
}

function introducedBlock(block: TestBlock, old: ReadonlySet<string>, changed: ReadonlyMap<string, string>, renamed: boolean): boolean {
  return !old.has(block.key) && changed.has(block.key) && (!renamed || changed.get(block.key) === block.text);
}

function matchRestored(file: string, next: ReadonlyMap<string, TestBlock>,
  renamed: ReadonlyMap<string, TestBlock>, problems: string[]): Map<string, TestBlock> {
  const result = new Map(next);
  for (const [key, previous] of renamed) {
    if (next.has(key)) continue;
    const replacement = next.get(previous.key);
    if (replacement) result.set(key, replacement);
    else problems.push(`${file}: test "${previous.name}" existed before this change and may not disappear.`);
  }
  return result;
}

function protectBlocks(file: string, today: string, after: string, parent: string, changed: string,
  data: PreservationOrigins, strict: ReadonlySet<string>, renamed: boolean): string[] {
  const { today: lines, own } = data;
  const before = guardParts(today);
  const next = guardParts(after);
  const parentParts = guardParts(parent);
  const parents = new Map([parentParts.prefix, ...parentParts.blocks].map(block => [block.key, block]));
  const old = new Set(parentParts.blocks.map(block => block.key));
  const renames = restoredNames(before.blocks, parent, changed, data);
  const changeTests = new Map(guardParts(changed).blocks.map(block => [block.key, block.text]));
  const nextMap = new Map(next.blocks.map(block => [block.key, block]));
  const beforeMap = new Map(before.blocks.map(block => [block.key, block]));
  const problems = inventoryProblems(file, today, after, parent, changed);
  const allNext = matchRestored(file, nextMap, renames, problems);
  allNext.set(next.prefix.key, next.prefix);
  problems.push(...preserveMixedBlocks(file, [before.prefix, ...before.blocks], allNext, data, parents, renames));
  if (!strict.has('outside') && withoutBlank(before.prefix.text) !== withoutBlank(next.prefix.text) && !owned(before.prefix, lines, own)) {
    problems.push(`${file}:1: the text before the first test was changed but has no lines from this change.`);
  }
  for (const block of before.blocks.filter(block => !strict.has(block.key))) {
    const replacement = allNext.get(block.key);
    const introduced = introducedBlock(block, old, changeTests, renamed);
    if (!replacement && !introduced) {
      problems.push(`${file}:${String(block.line)}: test "${block.name}" was removed or renamed but was not added by this change.`);
    } else if (replacement && withoutBlank(block.text) !== withoutBlank(replacement.text) && !introduced && !owned(block, lines, own)) {
      problems.push(`${file}:${String(replacement.line)}: test "${block.name}" was edited but has no lines from this change.`);
    }
  }
  for (const block of next.blocks) {
    if (!beforeMap.has(block.key) && !(old.has(block.key) && !changeTests.has(block.key))) {
      problems.push(`${file}: new test "${block.name}" was not removed by this change.`);
    }
  }
  return problems;
}

function additions(file: string, patch: string): TraceLine[] {
  const added: TraceLine[] = [];
  let line = 0;
  let inHunk = false;
  for (const row of patch.split('\n')) {
    const header = /^@@ -\d+(?:,\d+)? \+(\d+)/u.exec(row);
    if (header) { line = Number(header[1]); inHunk = true; }
    else if (row.startsWith('diff --git ')) inHunk = false;
    else if (!inHunk) continue;
    else if (row.startsWith('+')) added.push({ file, line: line++, text: row.slice(1) });
    else if (row.startsWith(' ')) line++;
  }
  return added;
}

function numericRecounts(file: string, patch: string): Recounted[] {
  const lines = editHunks(patch).flatMap(hunk => hunk.before.map((text, index) => ({
    file, line: hunk.old + index, text, inserted: [],
  })));
  return recountEdits(file, patch, lines);
}

async function plannedRecounts(hub: Hub, base: string, after: string, file: string): Promise<Recounted[]> {
  const patch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', base, after, '--', file]);
  // The exact planned tree already validates these edits, including changes outside conflicts.
  return numericRecounts(file, patch);
}

async function restoredRecounts(hub: Hub, change: Change, file: string, original: string,
  patch: string, lines: BlameLine[], own: ReadonlySet<string>): Promise<Recounted[]> {
  const undo = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', change.commit, change.parent, '--', original]);
  const expected = numericRecounts(file, undo);
  const owned = lines.filter(line => own.has(origin(line))).map(line => ({ file, line: line.line, text: line.text, inserted: [] }));
  return recountEdits(file, patch, owned).filter(line => expected.some(row => row.old === line.old && row.new === line.new));
}

export async function checkTests({ hub, base, after, change, baseline }: PlanOptions & { after: string; baseline?: Baseline }): Promise<{
  problems: string[]; added: TraceLine[]; recounted?: Recounted[];
}> {
  requireCommit(after);
  const touched = (await hub.git.run(['diff', '--name-only', '--no-renames', '-z', base, after, '--'])).split('\0').filter(Boolean);
  const problems: string[] = [];
  const added: TraceLine[] = [];
  const recounted: Recounted[] = [];
  let reviewed = false;
  const plans = await planTests({ hub, base, change });
  for (const plan of plans.filter(plan => touched.includes(plan.file))) {
    const { file, original } = plan;
    reviewed = true;
    const current = await readVersion(hub, base, file);
    const today = current ?? plan.content ?? '';
    const next = await readVersion(hub, after, file) ?? '';
    const parentVersion = await readVersion(hub, change.parent, original);
    const parent = parentVersion ?? '';
    const changed = await readVersion(hub, change.commit, original) ?? '';
    const parentLines = await blame(hub, change.parent, original);
    const changedLines = await blame(hub, change.commit, original);
    const own = introduced(parentLines, changedLines);
    const rawLines = current === null ? await blame(hub, change.parent, original) : await blame(hub, base, file);
    const ownPatch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', change.parent, change.commit, '--', original]);
    const laterPatch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', change.commit, base, '--', original, file]);
    const lines = commaLines(laterPatch, { parent: parentLines, changed: changedLines, today: rawLines, own });
    const data = { parent: parentLines, changed: changedLines, today: lines, own };
    const records = baseline?.files.find(entry => entry.file === file)?.tests ?? [];
    const patch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', base, after, '--', file]);
    const shared = await sharedTestLines(hub, base, change, plan);
    const counted = recountEdits(file, patch, shared);
    const normalized = next.split('\n');
    for (const line of counted) normalized[line.line - 1] = line.old;
    const candidate = normalized.join('\n');
    problems.push(...completenessProblems(file, ownPatch, candidate, data),
      ...missingParentTests(file, parent, changed, candidate));
    const planned = plan.action !== 'edit' && await versionObject(hub, after, file) === plan.object;
    const ordered = preservesFile(parent, candidate, data);
    if (!planned && !ordered && !removableNewFile(parentVersion, changed, today, candidate)) {
      const strict = strictParts(today, records);
      problems.push(...protectBlocks(file, today, candidate, parent, changed, data, strict, file !== original));
      const parts = guardParts(today);
      const protectedOnly = new Set([parts.prefix, ...parts.blocks].filter(block => strict.has(block.key))
        .flatMap(block => partLines(block, today)));
      problems.push(...await foreignEdits(hub, base, after, file, lines, own, counted, protectedOnly));
    }
    if (planned) recounted.push(...await plannedRecounts(hub, base, after, file));
    const restored = await restoredRecounts(hub, change, file, original, patch, lines, own);
    recounted.push(...counted, ...restored.filter(line => !counted.some(row => row.line === line.line)));
    added.push(...additions(file, patch));
  }
  return { problems, added, ...(reviewed || recounted.length ? { recounted } : {}) };
}
