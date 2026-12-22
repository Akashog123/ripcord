import assert from 'node:assert/strict';
import { join } from 'node:path';
import { baselineOf, compare } from '../../src/rehearse/baseline.js';
import { testKey } from '../../src/rehearse/events.js';
import { blame } from '../../src/rehearse/git-data.js';
import { checkTests } from '../../src/rehearse/own-tests.js';
import { undoTests } from '../../src/rehearse/undo-tests.js';
import { removedTests, unwrappedBaseline } from '../../src/rehearse/witness.js';
import { oldTest, ownTest, source, target, withChange, withRepo } from './repo.js';
import { file, record } from './results.js';

export async function editedDeclarationRemoval(): Promise<void> {
  await withChange(async (repo, change) => {
    const base = await repo.commit('make introduced callback async', {
      'test/a.mjs': oldTest + ownTest.replace('() =>', 'async () =>') });
    const final = await repo.commit('remove introduced test', { 'test/a.mjs': oldTest });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: final, change })).problems, []);
    const own = record('own', 'pass', { line: 4 });
    const suite = { files: [file([record('old'), own])] };
    const baseline = baselineOf(suite, suite);
    const removed = await removedTests({ hub: repo.hub, base, final, change, baseline });
    assert.deepEqual(removed, [`test/a.mjs:${testKey(own)}`]);
    assert.deepEqual(compare({ files: [file([record('old')])] }, baseline, removed).differences, []);
    const retained = await repo.commit('retain introduced test', { 'test/a.mjs': oldTest + ownTest.replace('() =>', 'async () =>') });
    assert.deepEqual(await removedTests({ hub: repo.hub, base, final: retained, change, baseline }), []);
  });
}

export async function unwrappedOlderTest(): Promise<void> {
  await withRepo(async repo => {
    const wrapped = oldTest.replace("test('old'", "describe('suite', () => {\n  test('old'") + '});\n';
    const commit = await repo.commit('wrap older test', { 'src/a.mjs': source(2), 'test/a.mjs': wrapped });
    const change = await repo.change(commit);
    const rows = await blame(repo.hub, commit, 'test/a.mjs');
    assert.equal(rows.find(row => row.line === 3)?.commit, commit);
    assert.equal(rows.find(row => row.line === 4)?.commit, repo.initial);
    const base = commit;
    const undo = await undoTests({ hub: repo.hub, base, change, root: join(repo.root, 'undo'), target });
    assert.deepEqual(undo.conflicts, []);
    const final = undo.commit;
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: final, change })).problems, []);
    const older = record('old', 'pass', { parents: ['suite'], path: 'suite > old', line: 4 });
    const suite = { files: [file([older])] };
    const baseline = baselineOf(suite, suite);
    const removed = await removedTests({ hub: repo.hub, base, final, change, baseline });
    assert.deepEqual(removed, []);
    const unwrapped = { files: [file([record('old')])] };
    const compared = await unwrappedBaseline({ hub: repo.hub, base, final, change, baseline, suite: unwrapped });
    assert.deepEqual(compare(unwrapped, compared, removed).differences, []);
    const skipped = { files: [file([record('old', 'skip')])] };
    const skippedBaseline = await unwrappedBaseline({ hub: repo.hub, base, final, change, baseline, suite: skipped });
    assert.deepEqual(compare(skipped, skippedBaseline, removed).differences.map(entry => entry.kind), ['skip']);
    const missing = await repo.commit('drop inner older test', { 'test/a.mjs': oldTest.split('\n').slice(0, 2).join('\n') + '\n' });
    assert.ok((await checkTests({ hub: repo.hub, base, after: missing, change })).problems.length > 0);
    assert.deepEqual(await removedTests({ hub: repo.hub, base, final: missing, change, baseline }), []);
  });
}

export async function misplacedOwnCopy(): Promise<void> {
  await withRepo(async repo => {
    const block = (name: string, body: string): string => `test('${name}', t => {\n${body}});\n`;
    const assertion = '  t.assert.ok(x);\n';
    const parent = block('older', assertion + '  keep();\n');
    const own = block('new', assertion);
    const changed = block('older', '  t.assert.ok(y);\n  keep();\n') + own;
    await repo.commit('older assertion', { 'test/a.mjs': oldTest + parent });
    const commit = await repo.commit('rewrite assertion and add copy', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + changed });
    const change = await repo.change(commit);
    const base = commit;
    const bad = await repo.commit('keep copy in wrong test', { 'test/a.mjs': oldTest + changed + '\n' });
    const result = await checkTests({ hub: repo.hub, base, after: bad, change });
    assert.ok(result.problems.includes('test/a.mjs: "t.assert.ok(x);" stood here before this change and was not put back.'));
    const right = await repo.commit('restore older assertion and retain new test', { 'test/a.mjs': oldTest + parent + own });
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: right, change })).problems, []);
    const exact = await undoTests({ hub: repo.hub, base, change, root: join(repo.root, 'undo'), target });
    assert.deepEqual(exact.conflicts, []);
    assert.deepEqual((await checkTests({ hub: repo.hub, base, after: exact.commit, change })).problems, []);
  });
}
