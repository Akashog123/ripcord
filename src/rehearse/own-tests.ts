import { dirname, join } from 'node:path';
import { readTestFile, testPath } from './test-path.js';
import type { Change } from '../changes/history.js';
import type { Hub } from '../git/hub.js';
import { requireCommit } from '../git/git.js';
import { Verdict } from '../durable/errors.js';
import { blame, introduced, origin, readVersion, versionObject, type BlameLine } from './git-data.js';
import { gitUndo } from './revert.js';
import type { TraceLine } from './trace.js';
import type { Baseline } from './baseline.js';
import { followFiles } from './trace-files.js';
import { editHunks, recountEdits, sharedTestLines, type Recounted } from './test-permissions.js';
import { preservationProblems } from './test-preservation.js';
export type { Recounted } from './test-permissions.js';
import { commaLines, fileRuleProblems, removableNewFile } from './test-file-rules.js';

export interface TestPlan { file: string; original: string; object: string | null; action: 'restore' | 'merged' | 'edit'; from: string; delete: boolean; content: string | null }
interface PlanOptions { hub: Hub; base: string; change: Change }
const renamedTestReason = 'this change renamed a test file that later work changed';

async function laterChangedRenames({ hub, base, change }: PlanOptions): Promise<string[]> {
  requireCommit(base);
  requireCommit(change.commit);
  const tests = new Set(change.files.tests);
  if (tests.size < 2 || base === change.commit) return [];
  requireCommit(change.parent);
  const rows = (await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--name-status', '-z', '-M',
    '--diff-filter=R', change.parent, change.commit, '--', ...tests])).split('\0');
  const changed: string[] = [];
  for (let index = 0; index + 2 < rows.length; index += 3) {
    const before = rows[index + 1] ?? '';
    const after = rows[index + 2] ?? '';
    if (!tests.has(before) || !tests.has(after)) continue;
    const later = await hub.git.run(['--literal-pathspecs', 'log', '--full-history', '--no-renames', '--max-count=1',
      '--format=%H', base, `^${change.commit}`, '--', before, after]);
    if (later.trim()) changed.push(after);
  }
  return changed;
}

export async function planTests({ hub, base, change }: PlanOptions): Promise<TestPlan[]> {
  requireCommit(base);
  requireCommit(change.commit);
  const renamed = await laterChangedRenames({ hub, base, change });
  if (renamed.length) throw new Verdict({ reason: renamedTestReason, file: renamed[0] });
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
  return numericRecounts(file, patch);
}

async function restoredRecounts(hub: Hub, change: Change, file: string, original: string,
  patch: string, lines: BlameLine[], own: ReadonlySet<string>): Promise<Recounted[]> {
  const undo = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', change.commit, change.parent, '--', original]);
  const expected = numericRecounts(file, undo);
  const owned = lines.filter(line => own.has(origin(line))).map(line => ({ file, line: line.line, text: line.text, inserted: [] }));
  return recountEdits(file, patch, owned).filter(line => expected.some(row => row.old === line.old && row.new === line.new));
}

function correctedOwners(remaining: BlameLine[], before: BlameLine[], corrected: BlameLine[]): BlameLine[] {
  const owners = new Map(before.map((row, index) => [origin(row), corrected[index] ?? row]));
  return remaining.map(row => {
    const owner = owners.get(origin(row));
    return owner ? { ...row, commit: owner.commit, original: owner.original } : row;
  });
}

export async function checkTests({ hub, base, after, change }: PlanOptions & { after: string; baseline?: Baseline }): Promise<{
  problems: string[]; added: TraceLine[]; recounted?: Recounted[];
}> {
  requireCommit(after);
  const renamed = await laterChangedRenames({ hub, base, change });
  if (renamed.length) return { problems: renamed.map(file => `${file}: ${renamedTestReason}.`), added: [] };
  const touched = (await hub.git.run(['diff', '--name-only', '--no-renames', '-z', base, after, '--'])).split('\0').filter(Boolean);
  const problems: string[] = [];
  const added: TraceLine[] = [];
  const recounted: Recounted[] = [];
  let reviewed = false;
  const plans = await planTests({ hub, base, change });
  for (const plan of plans.filter(plan => plan.action === 'edit' || touched.includes(plan.file))) {
    const { file, original } = plan;
    if (plan.action !== 'edit' && await versionObject(hub, after, file) === plan.object) {
      recounted.push(...await plannedRecounts(hub, base, after, file));
      continue;
    }
    const current = await readVersion(hub, base, file);
    const today = current ?? plan.content ?? '';
    const next = await readVersion(hub, after, file) ?? '';
    const parentVersion = await readVersion(hub, change.parent, original);
    const parent = parentVersion ?? '';
    const changed = await readVersion(hub, change.commit, original) ?? '';
    const parentLines = await blame(hub, change.parent, original);
    const changedLines = await blame(hub, change.commit, original);
    const own = introduced(parentLines, changedLines);
    const lines = current === null ? await blame(hub, change.parent, original) : await blame(hub, base, file);
    const data = { parent: parentLines, changed: changedLines, today: lines, own };
    const laterPatch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '-w', '--unified=0', change.commit, base, '--', original, file]);
    data.today = commaLines(laterPatch, data);
    const ownPatch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '-w', '--unified=0', change.parent, change.commit, '--', original]);
    const patch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--unified=0', base, after, '--', file]);
    const shared = await sharedTestLines(hub, base, change, plan);
    const counted = recountEdits(file, patch, shared);
    const normalized = next.split('\n');
    for (const line of counted) normalized[line.line - 1] = line.old;
    const candidate = normalized.join('\n');
    reviewed = true;
    if (!removableNewFile(parentVersion, changed, today, candidate, data)) {
      const remaining = correctedOwners(await blame(hub, after, file), lines, data.today);
      problems.push(...preservationProblems(file, parent, candidate, data), ...fileRuleProblems(file, ownPatch, candidate, { ...data, remaining }));
    }
    const restored = await restoredRecounts(hub, change, file, original, patch, lines, own);
    recounted.push(...counted, ...restored.filter(line => !counted.some(row => row.line === line.line)));
    added.push(...additions(file, patch));
  }
  return { problems, added, ...(reviewed || recounted.length ? { recounted } : {}) };
}
