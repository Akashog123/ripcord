import { readFile } from 'node:fs/promises';
import { putTestFile, testPath } from './test-path.js';
import { Verdict } from '../durable/errors.js';
import type { Change } from '../changes/history.js';
import type { Folder, Hub } from '../git/hub.js';
import type { Target } from '../target/target.js';
import { planTests } from './own-tests.js';
import { gitUndo } from './revert.js';

async function restoreFile(folder: Folder, revision: string, file: string): Promise<void> {
  await testPath(folder.path, file);
  const entry = await folder.git.run(['--literal-pathspecs', 'ls-tree', '-z', revision, '--', file]);
  if (entry.startsWith('120000 ')) throw new Verdict({ reason: 'this test file is a link', file });
  if (entry) await folder.git.run(['--literal-pathspecs', 'restore', `--source=${revision}`, '--staged', '--worktree', '--', file]);
  else await putTestFile(folder.path, file, null);
}

async function conflictText(folder: Folder, file: string, change: Change): Promise<string> {
  const path = await testPath(folder.path, file);
  const stat = await folder.git.run(['--literal-pathspecs', 'diff', '--numstat', change.parent, change.commit, '--', file]);
  if (stat.startsWith('-\t-\t')) throw new Verdict({ reason: 'Binary test file has a conflict', file });
  const bytes = await readFile(path);
  if (bytes.includes(0)) throw new Verdict({ reason: 'Binary test file has a conflict', file });
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new Verdict({ reason: 'Binary test file has a conflict', file });
  }
}

export async function undoTests(options: {
  hub: Hub; base: string; change: Change; root: string; target: Target;
}): Promise<{ commit: string; conflicts: string[]; markers: Record<string, string> }> {
  const { hub, base, change, root, target } = options;
  const plans = await planTests({ hub, base, change });
  const folder = await hub.folder(base, { root, label: 'undo-tests' });
  const conflicts: string[] = [];
  const markers: Record<string, string> = {};
  try {
    const undo = await gitUndo({ hub, base, change, folder, target });
    const planned = new Set(plans.map(plan => plan.file));
    const reset = [...undo.files.source, ...undo.files.tests.filter(file => !planned.has(file))];
    for (const file of reset) await restoreFile(folder, base, file);
    for (const plan of plans) {
      await testPath(folder.path, plan.file);
      if (plan.action === 'restore') await restoreFile(folder, plan.from, plan.file);
      if (plan.action === 'edit') {
        conflicts.push(plan.file);
        markers[plan.file] = await conflictText(folder, plan.file, change);
        await restoreFile(folder, base, plan.file);
      }
    }
    const snapshot = await hub.snapshot(folder, { parent: base, message: 'Ripcord test undo',
      author: { name: 'Ripcord', email: 'ripcord@localhost' } });
    return { commit: snapshot.commit, conflicts: conflicts.toSorted((a, b) => a.localeCompare(b)), markers };
  } finally { await hub.close(folder); }
}
