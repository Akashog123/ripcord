import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Change } from '../../src/changes/history.js';
import { Verdict } from '../../src/durable/errors.js';
import { readVersion } from '../../src/rehearse/git-data.js';
import { checkTests, planTests } from '../../src/rehearse/own-tests.js';
import { gitUndo } from '../../src/rehearse/revert.js';
import { undoTests } from '../../src/rehearse/undo-tests.js';
import { oldTest, ownTest, source, target, withFolder, withRepo, type Repo } from './repo.js';

const reason = 'this change renamed a test file that later work changed';
const problem = `test/b.mjs: ${reason}.`;
const laterTest = "test('later', () => { assert.equal(2, 2); });\n";
const original = oldTest.replace('assert.equal(1, 1)', 'assert.ok(1)')
  + Array.from({ length: 4 }, (_, index) => `test('stable ${String(index)}', () => { assert.ok(true); });\n`).join('');
export type RenameCase = 'added' | 'strengthened' | 'edited' | 'other file' | 'renamed again' | 'old name';

function refusal(error: unknown): boolean {
  assert.ok(error instanceof Verdict);
  assert.deepEqual(error.evidence, { reason, file: 'test/b.mjs' });
  return true;
}

async function gitControl(repo: Repo, change: Change, base: string): Promise<string> {
  return withFolder(repo, base, async folder => {
    const result = await gitUndo({ hub: repo.hub, base, change, folder, target });
    assert.equal(result.state, 'clean');
    const snapshot = await repo.hub.snapshot(folder, { parent: base, message: 'Git undo control',
      author: { name: 'Tester', email: 'test@localhost' } });
    return snapshot.commit;
  });
}

async function laterCommit(repo: Repo, kind: RenameCase, renamed: string): Promise<string> {
  if (kind === 'added') return repo.commit('later test in renamed file', { 'test/b.mjs': renamed + laterTest });
  if (kind === 'strengthened') return repo.commit('strengthen older assertion', {
    'test/b.mjs': renamed.replace('assert.ok(1)', 'assert.equal(1, 1)'),
  });
  if (kind === 'other file') return repo.commit('unrelated later work', { 'docs/later.md': 'Later work.\n' });
  if (kind === 'renamed again') return repo.commit('rename again', { 'test/b.mjs': null, 'test/c.mjs': renamed });
  if (kind === 'old name') return repo.commit('reuse old test name', { 'test/a.mjs': laterTest });
  return repo.head;
}

export async function renamedTestFile(kind: RenameCase): Promise<void> {
  await withRepo(async repo => {
    await repo.commit('older assertions and stable tests', { 'test/a.mjs': original });
    const renamed = kind === 'edited' ? original + ownTest : original;
    const commit = await repo.commit('rename test file', {
      'src/a.mjs': source(2), 'test/a.mjs': null, 'test/b.mjs': renamed,
    });
    const change = await repo.change(commit);
    const pairs = (await repo.git.run(['--literal-pathspecs', 'diff', '-M', '--name-status', '--diff-filter=R', '-z',
      change.parent, change.commit, '--', 'test/a.mjs', 'test/b.mjs'])).split('\0');
    assert.match(pairs[0] ?? '', /^R\d+$/u);
    assert.deepEqual(pairs.slice(1, 3), ['test/a.mjs', 'test/b.mjs']);
    const base = await laterCommit(repo, kind, renamed);
    const options = { hub: repo.hub, base, change };
    const blocked = kind !== 'edited' && kind !== 'other file';
    if (blocked) {
      await assert.rejects(planTests(options), refusal);
      await assert.rejects(undoTests({ ...options, root: join(repo.root, 'undo'), target }), refusal);
      if (kind !== 'renamed again' && kind !== 'old name') {
        const control = await gitControl(repo, change, base);
        const today = await readVersion(repo.hub, base, 'test/b.mjs');
        assert.equal(await readVersion(repo.hub, control, 'test/a.mjs'), today);
        assert.equal(await readVersion(repo.hub, control, 'test/b.mjs'), null);
        assert.deepEqual((await checkTests({ ...options, after: control })).problems, [problem]);
      }
      const destructive = await repo.commit('discard later test work', {
        'test/a.mjs': original, 'test/b.mjs': null, 'test/c.mjs': null,
      });
      assert.deepEqual((await checkTests({ ...options, after: destructive })).problems, [problem]);
      return;
    }
    const plans = await planTests(options);
    assert.ok(plans.every(plan => plan.action === 'restore'));
    const undo = await undoTests({ ...options, root: join(repo.root, 'undo'), target });
    assert.deepEqual(undo.conflicts, []);
    assert.equal(await readVersion(repo.hub, undo.commit, 'test/a.mjs'), original);
    assert.equal(await readVersion(repo.hub, undo.commit, 'test/b.mjs'), null);
    assert.deepEqual((await checkTests({ ...options, after: undo.commit })).problems, []);
    const control = await gitControl(repo, change, base);
    assert.equal(await readVersion(repo.hub, control, 'test/a.mjs'), original);
    assert.deepEqual((await checkTests({ ...options, after: control })).problems, []);
  });
}
