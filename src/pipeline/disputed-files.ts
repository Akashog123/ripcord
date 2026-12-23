import { followFiles } from '../rehearse/trace-files.js';
import type { UndoResult } from '../rehearse/revert.js';
import type { PipelineContext } from './tools.js';

export async function disputedFiles(context: PipelineContext, undo: UndoResult): Promise<string[]> {
  const paths = [...new Set([
    ...undo.files.source, ...undo.files.tests, ...undo.files.other,
    ...undo.conflicts.source, ...undo.conflicts.tests, ...undo.conflicts.other,
    ...undo.kept, ...undo.documents,
  ])];
  if (!paths.length) return [];
  const files = context.change.files;
  const names = await followFiles(context.tools.hub, context.change.commit, context.base, [...files.source, ...files.tests, ...files.other]);
  const relevant = new Set([...files.source, ...files.tests]);
  const changed = [...relevant].some(before => names.get(before) !== before);
  const documents = new Set(undo.documents);
  const tests = new Set([...undo.files.tests, ...undo.conflicts.tests]);
  const misplaced = new Set(context.change.files.tests.flatMap(before => {
    const after = names.get(before);
    return after !== undefined && after !== null && after !== before && !tests.has(after) ? [after] : [];
  }));
  const disputed = paths.filter(path => {
    const after = names.get(path);
    return (relevant.has(path) && after !== undefined && after !== null && after !== path) || misplaced.has(path);
  });
  const explained = new Set([...names.keys(), ...names.values()]);
  const undecided = paths.filter(path => !explained.has(path) && (changed || !documents.has(path)));
  if (undecided.length) {
    const existing = await context.tools.hub.git.run(['--literal-pathspecs', 'ls-tree', '-r', '--name-only', '-z', context.base, '--', ...undecided]);
    disputed.push(...existing.split('\0').filter(Boolean));
  }
  return disputed.sort((left, right) => left.localeCompare(right));
}
