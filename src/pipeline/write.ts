import { join } from 'node:path';
import { currentFiles } from './paths.js';
import { z } from 'zod';
import type { Step, Results } from '../durable/index.js';
import type { Folder } from '../git/hub.js';
import type { AttemptContext, Plan, ProbeResult, RewriteResult, TestsResult } from './tools.js';
import { commitAuthor, keptName } from './names.js';
import { rewriteTask, testsTask, plainText } from './texts.js';
import { commands, evidence, evidenceName, inFolder, json, prior, putMarkers, reject, snapshot, validateEdits } from './step-support.js';
import { editWithTirion, saveReceipt, settleAbandoned } from './tirion-step.js';
import { planTests } from '../rehearse/own-tests.js';
import { sharedTestLines } from '../rehearse/test-permissions.js';
import { declarationKey, declaredTests } from '../rehearse/test-blocks.js';
import type { TraceLine } from '../rehearse/trace.js';

interface Planned extends Plan { conflicts: string[]; allowed: string[]; evidence: string; lessonsUsed: string[];
  remaining?: { lines: TraceLine[]; omitted: number } }

async function conflictData(context: AttemptContext, folder: Folder): Promise<{ text: string | null; files: string[]; later: { commit: string; title: string; diff: string }[] }> {
  const { tools, base, change } = context;
  const undo = await tools.gitUndo({ hub: tools.hub, base, change, folder, target: tools.target });
  const files = undo.conflicts.source;
  const texts: Record<string, string> = {};
  const later = new Map<string, string>();
  const newer = new Set((await tools.hub.git.run(['rev-list', base, `^${change.commit}`])).split('\n'));
  for (const file of [...files, ...undo.conflicts.tests]) {
    const text = await tools.files.readFile(join(folder.path, file), 'utf8');
    texts[file] = text;
    const regions = conflictingLines(text);
    for (const line of await tools.changes.blame(tools.hub, base, file)) {
      if (regions.has(line.line) && newer.has(line.commit)) later.set(line.commit, line.title);
    }
  }
  const commits = [];
  for (const [commit, title] of [...later].slice(0, 8)) commits.push({ commit, title,
    diff: await tools.hub.git.run(['show', '--format=', '--no-ext-diff', commit, '--']) });
  return { text: Object.keys(texts).length ? JSON.stringify(texts) : null, files, later: commits };
}

function conflictingLines(text: string): Set<number> {
  const lines = new Set<number>();
  let line = 0;
  let side = 'base';
  for (const row of text.split('\n')) {
    if (row.startsWith('<<<<<<<')) side = 'ours';
    else if (side === 'ours' && row.startsWith('=======')) side = 'theirs';
    else if (side === 'theirs' && row.startsWith('>>>>>>>')) side = 'base';
    else if (side !== 'theirs') { line++; if (side === 'ours') lines.add(line); }
  }
  return lines;
}

async function plan(context: AttemptContext): Promise<Planned> {
  const { tools, base, change } = context;
  return inFolder(context, base, 'plan', async folder => {
    const conflict = await conflictData(context, folder);
    const allowed = [...new Set([...(await currentFiles(context)).source, ...conflict.files])];
    const lessons = await tools.lessons.recall(allowed);
    const diff = await tools.hub.git.run(['diff', '--no-ext-diff', change.parent, change.commit, '--']);
    const brief = await tools.crew.planUndo({ change, base, allowedFiles: allowed, diff, conflict: conflict.text,
      laterCommits: conflict.later, feedback: context.feedback, lessons: lessons.map(lesson => lesson.text) },
    context.signal === undefined ? {} : { signal: context.signal });
    const files = brief.files.filter(file => allowed.includes(file));
    const selected = conflict.files.every(file => files.includes(file)) && files.length ? files : allowed;
    const path = await evidence(context, `plan-${String(context.attempt)}`, { conflict: conflict.text, diff });
    const traced = await tools.traceOf({ hub: tools.hub, base, candidate: base, change });
    return { ...brief, files, conflicts: conflict.files, allowed: selected, evidence: path, lessonsUsed: lessons.map(lesson => lesson.id),
      remaining: { lines: traced.left.slice(0, 300), omitted: Math.max(0, traced.left.length - 300) } };
  });
}

async function restoreTests(context: AttemptContext, folder: Folder, files: readonly string[]): Promise<void> {
  if (!files.length) return;
  const existing = new Set((await folder.git.run(['--literal-pathspecs', 'ls-tree', '-r', '--name-only', '-z', context.base, '--', ...files])).split('\0').filter(Boolean));
  const restore = files.filter(file => existing.has(file));
  const remove = files.filter(file => !existing.has(file));
  if (restore.length) await folder.git.run(['--literal-pathspecs', 'restore', `--source=${context.base}`, '--staged', '--worktree', '--', ...restore]);
  if (remove.length) await folder.git.run(['--literal-pathspecs', 'rm', '-f', '--ignore-unmatch', '--', ...remove]);
}

async function rewrite(context: AttemptContext, planned: Planned, signal?: AbortSignal): Promise<RewriteResult> {
  const { tools, base, change } = context;
  return inFolder(context, base, 'rewrite', async folder => {
    const undo = await tools.gitUndo({ hub: tools.hub, base, change, folder, target: tools.target });
    await restoreTests(context, folder, undo.files.tests);
    if (!planned.conflicts.length && undo.files.source.length) {
      await folder.git.run(['--literal-pathspecs', 'restore', `--source=${base}`, '--staged', '--worktree', '--', ...undo.files.source]);
    }
    const prepared = await snapshot(context, folder, base, 'rewrite-prepared');
    const saved = await tools.evidence.read(planned.evidence);
    const conflict = saved !== null && typeof saved === 'object' && !Array.isArray(saved) ? saved.conflict : null;
    const task = rewriteTask({ change, brief: { mustGo: planned.mustGo, mustStay: planned.mustStay, trap: planned.trap },
      files: planned.allowed, documents: undo.documents, conflict: typeof conflict === 'string' ? conflict : null,
      feedback: context.feedback, commands: await commands(context), markerId: tools.randomId(),
      ...(planned.remaining ? { remaining: planned.remaining } : {}) });
    const edited = await editWithTirion(context, folder, task, planned.allowed, 'rewrite', prepared.commit, signal);
    const paths = [...new Set([...planned.allowed, ...undo.documents])];
    const candidate = await tools.hub.compose({ base, take: [{ from: edited.commit, paths }],
      message: 'Ripcord candidate', author: commitAuthor });
    await validateEdits(context, candidate.commit, candidate.changed, paths, 'rewrite');
    const result = { ...edited, commit: candidate.commit };
    await saveReceipt(context, 'candidate', result.commit, result, signal);
    return result;
  });
}

async function testPermissions(context: AttemptContext) {
  const { tools, base, change } = context;
  const tests: { file: string; name: string }[] = [];
  const shared = [];
  for (const plan of await planTests({ hub: tools.hub, base, change })) {
    const old = declaredTests(await tools.changes.readVersion(tools.hub, change.parent, plan.original) ?? '');
    const changed = declaredTests(await tools.changes.readVersion(tools.hub, change.commit, plan.original) ?? '');
    tests.push(...changed.filter(test => !old.some(entry => declarationKey(entry) === declarationKey(test)))
      .map(test => ({ file: plan.file, name: test.name })));
    shared.push(...await sharedTestLines(tools.hub, base, change, plan));
  }
  return { tests, shared, rule: 'On the listed shared lines inside Git conflict regions, change only numbers or remove only words inserted by this change; preserve all other later work.' };
}

async function undoTestEdits(context: AttemptContext, candidate: RewriteResult, signal?: AbortSignal): Promise<TestsResult> {
  const { tools, base, change } = context;
  const undone = await tools.undoTests({ hub: tools.hub, base, change, root: context.prepared.root, target: tools.target });
  const files = await currentFiles(context);
  const paths = await sourcePaths(context, candidate.commit);
  const combined = await tools.hub.compose({ base, take: [{ from: candidate.commit, paths },
    { from: undone.commit, paths: files.tests }], message: 'Ripcord test candidate', author: commitAuthor });
  let testCommit = combined.commit;
  let tirion: RewriteResult | null = null;
  if (undone.conflicts.length) {
    const permissions = await testPermissions(context);
    const stored = await reconcile(context, 'test-edit', combined.commit);
    tirion = stored === undefined ? await inFolder(context, combined.commit, 'tests', async folder => {
      await putMarkers(context, folder, undone.markers);
      const edited = await editWithTirion(context, folder, testsTask({ change, files: undone.conflicts, conflicts: undone.markers, permissions,
        feedback: context.feedback, commands: await commands(context), markerId: tools.randomId() }), undone.conflicts, 'tests', combined.commit, signal);
      await saveReceipt(context, 'test-edit', edited.commit, edited, signal);
      return edited;
    }) : rewriteSchema.parse(stored) as RewriteResult;
    testCommit = tirion.commit;
  }
  const checked = await tools.checkTests({ hub: tools.hub, base, after: testCommit, change });
  if (checked.problems.length) await reject(context, 'tests', 'Test edits are not allowed', checked);
  const final = await tools.hub.compose({ base, take: [{ from: candidate.commit, paths }, { from: testCommit, paths: files.tests }],
    message: finalMessage(context, candidate.sessionId), author: commitAuthor });
  await validateEdits(context, final.commit, final.changed, [...paths, ...files.tests], 'tests');
  const path = await evidence(context, `tests-${String(context.attempt)}`, { checked, tirion });
  const result = { commit: final.commit, evidence: path, tirion, recounted: checked.recounted ?? [] };
  await saveReceipt(context, 'final', final.commit, result, signal);
  return result;
}

async function sourcePaths(context: AttemptContext, commit: string): Promise<string[]> {
  const touched = (await context.tools.hub.git.run(['diff', '--name-only', '--no-renames', '-z', context.base, commit, '--'])).split('\0').filter(Boolean);
  const files = await currentFiles(context);
  return [...new Set([...files.source, ...touched.filter(file => !files.tests.includes(file))])];
}

function finalMessage(context: AttemptContext, session: string): string {
  return `Undo ${plainText(context.change.title)}\n\nTake back this change while preserving independent later work.\n\nRipcord-Change: ${context.change.commit}\nRipcord-Base: ${context.base}\nRipcord-Attempt: ${String(context.attempt)}\nTirion-Session: ${plainText(session)}\n`;
}

const rewriteSchema = z.object({ commit: z.string(), words: z.string().max(600), sessionId: z.string().min(1),
  toolCalls: z.number().int().nonnegative(), refused: z.number().int().nonnegative(), minutes: z.number().nonnegative(),
  micros: z.number().int().nonnegative(), evidence: z.string(), files: z.number().int().nonnegative().optional(),
  kind: z.string().optional(), costKnown: z.boolean().optional() });
const testsSchema = z.object({ commit: z.string(), evidence: z.string(), tirion: rewriteSchema.nullable(),
  recounted: z.array(z.object({ file: z.string(), line: z.number().int(), old: z.string(), new: z.string() })).optional() });

async function reconcile(context: AttemptContext, kind: 'candidate' | 'final' | 'test-edit', expectedParent = context.base) {
  settleAbandoned(context, kind === 'candidate' ? 'rewrite' : 'tests');
  const name = keptName(context.shift.id, context.change.commit, kind, context.attempt);
  const commit = await context.tools.hub.kept(name);
  let receipt;
  try { receipt = await context.tools.evidence.read(evidenceName(context, `${kind}-${String(context.attempt)}`)); }
  catch (error) {
    if (commit === undefined && error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
  const result = kind === 'final' ? testsSchema.parse(receipt) : rewriteSchema.parse(receipt);
  if (commit === undefined) {
    const parent = (await context.tools.hub.git.run(['rev-parse', `${result.commit}^${kind === 'test-edit' ? '^{tree}' : ''}`])).trim();
    const expected = kind === 'test-edit' ? (await context.tools.hub.git.run(['rev-parse', `${expectedParent}^{tree}`])).trim() : expectedParent;
    if (parent !== expected) throw new Error('Receipt commit has the wrong parent');
    await context.tools.hub.keep(name, result.commit);
  } else if (result.commit !== commit) throw new Error('Kept commit does not match its evidence');
  return json(context, result);
}

export function write(context: AttemptContext, undo?: ProbeResult): Step[] {
  if (undo?.state === 'gone') throw new Error('There is no remaining change to write');
  return [
    { id: 'plan', run: async (_results, signal) => json(context, await plan({ ...context, ...(signal === undefined ? {} : { signal }) })) },
    { id: 'rewrite', run: async (results, signal) => json(context, await rewrite(context, prior<Planned>(results, 'plan'), signal ?? context.signal)),
      reconcile: () => reconcile(context, 'candidate') },
    { id: 'tests', run: async (results: Results, signal) => json(context, await undoTestEdits(context, prior<RewriteResult>(results, 'rewrite'), signal ?? context.signal)),
      reconcile: () => reconcile(context, 'final') },
  ];
}
