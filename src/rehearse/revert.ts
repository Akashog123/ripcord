import type { Change } from '../changes/history.js';
import { GitError, requireCommit } from '../git/git.js';
import type { Folder, Hub } from '../git/hub.js';
import { fileRoles, type FileRoles, type Target } from '../target/target.js';

export interface UndoResult {
  state: 'clean' | 'conflict' | 'gone'; files: FileRoles; conflicts: FileRoles; documents: string[]; kept: string[];
}
interface UndoOptions { hub: Hub; change: Change; base: string; folder: Folder; target?: Target }

export function changeRoles(files: readonly string[], change: Change, target?: Target): FileRoles {
  if (target) return fileRoles(files, target);
  const source = new Set(change.files.source);
  const tests = new Set(change.files.tests);
  return { source: files.filter(file => source.has(file)).sort((a, b) => a.localeCompare(b)), tests: files.filter(file => tests.has(file)).sort((a, b) => a.localeCompare(b)),
    other: files.filter(file => !source.has(file) && !tests.has(file)).sort((a, b) => a.localeCompare(b)) };
}

async function renamedChange(change: Change, base: string, folder: Folder): Promise<Change> {
  const names = (await folder.git.run(['diff', '--name-status', '--find-renames', '--diff-filter=R', '-z', change.commit, base, '--'])).split('\0');
  const source = new Set(change.files.source);
  const tests = new Set(change.files.tests);
  for (let index = 0; index + 2 < names.length; index += 3) {
    const before = names[index + 1] ?? '';
    const after = names[index + 2] ?? '';
    if (source.has(before)) source.add(after);
    if (tests.has(before)) tests.add(after);
  }
  return { ...change, files: { ...change.files, source: [...source], tests: [...tests] } };
}

export function isDocument(file: string): boolean {
  const name = file.split('/').at(-1) ?? '';
  return /\.(?:md|mdx|markdown|rst|adoc|txt)$/iu.test(name)
    && !/^(?:CHANGELOG|CHANGES|HISTORY|RELEASES|RELEASE_NOTES|NEWS|LICENSE|LICENCE|NOTICE)(?:\.|$)/iu.test(name);
}

async function restoreOther(folder: Folder, base: string, files: string[]): Promise<void> {
  if (!files.length) return;
  const existing = new Set((await folder.git.run(['--literal-pathspecs', 'ls-tree', '-r', '--name-only', '-z', base, '--', ...files])).split('\0').filter(Boolean));
  const restore = files.filter(file => existing.has(file));
  const remove = files.filter(file => !existing.has(file));
  if (restore.length) await folder.git.run(['--literal-pathspecs', 'restore', `--source=${base}`, '--staged', '--worktree', '--', ...restore]);
  if (remove.length) await folder.git.run(['--literal-pathspecs', 'rm', '-f', '--ignore-unmatch', '--', ...remove]);
}

export async function gitUndo({ change, base, folder, target }: UndoOptions): Promise<UndoResult> {
  requireCommit(base);
  requireCommit(change.commit);
  const current = target ? change : await renamedChange(change, base, folder);
  let failure: GitError | undefined;
  try { await folder.git.run(['revert', '--no-commit', ...(change.merge ? ['-m', '1'] : []), change.commit]); }
  catch (error) {
    if (!(error instanceof GitError)) throw error;
    failure = error;
  }
  const unmerged = (await folder.git.run(['ls-files', '-u', '-z'])).split('\0').filter(Boolean)
    .map(line => line.slice(line.indexOf('\t') + 1));
  const conflicts = changeRoles([...new Set(unmerged)], current, target);
  if (failure && !unmerged.length) throw failure;
  const touched = (await folder.git.run(['diff', '--name-only', '--no-renames', '-z', base, '--'])).split('\0').filter(Boolean);
  const roles = changeRoles(touched, current, target);
  const documents = roles.other.filter(file => isDocument(file) && !conflicts.other.includes(file));
  const kept = roles.other.filter(file => !documents.includes(file));
  await restoreOther(folder, base, kept);
  const remaining = (await folder.git.run(['diff', '--name-only', '--no-renames', '-z', base, '--'])).split('\0').filter(Boolean);
  const files = changeRoles(remaining, current, target);
  const relevantConflicts = [...conflicts.source, ...conflicts.tests];
  const cleanState = files.source.length || files.tests.length ? 'clean' : 'gone';
  return { state: relevantConflicts.length ? 'conflict' : cleanState, files,
    conflicts: { source: conflicts.source, tests: conflicts.tests, other: [] }, documents, kept };
}
