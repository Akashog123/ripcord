import { expect, test, vi } from 'vitest';
import { checkTests, planTests } from '../src/rehearse/own-tests.js';
import { origin, type BlameLine } from '../src/rehearse/git-data.js';
import { guardParts } from '../src/rehearse/test-blocks.js';
import { declarationIndex, matchingDeclaration, strictParts } from '../src/rehearse/test-matching.js';
import { preservesFile, restoredNames } from '../src/rehearse/test-preservation.js';
import { losses, missingLines } from '../src/rehearse/trace-losses.js';
import { record } from './fixtures/results.js';
import { oldTest, source, withRepo } from './fixtures/repo.js';

vi.setConfig({ testTimeout: 90_000 });
const block = (body: string, name = 'mixed'): string => `test('${name}', () => {\n${body}});\n`;
const keep = '  keep();\n';
const own = '  own();\n';
const later = '  later();\n';

async function review(parent: string, changed: string, today: string, candidate: string): Promise<string[]> {
  return withRepo(async repo => {
    await repo.commit('parent tests', { 'test/a.mjs': oldTest + parent });
    const commit = await repo.commit('change tests', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + changed });
    const change = await repo.change(commit);
    const base = await repo.commit('later tests', { 'test/a.mjs': oldTest + today });
    const after = await repo.commit('candidate tests', { 'test/a.mjs': oldTest + candidate });
    return (await checkTests({ hub: repo.hub, base, after, change })).problems;
  });
}

test('A return removed from a helper cannot be restored inside another test', async () => {
  const helper = 'function helper() {\n  return;\n}\n';
  const empty = 'function helper() {\n}\n';
  const problems = await review(helper + block(keep), empty + block(own + keep),
    empty + block(own + later + keep), empty + block('  return;\n' + later + keep));
  expect(problems.length).toBeGreaterThan(0);
});

test('An introduced test has no parent rows to borrow from a helper', async () => {
  const helper = 'function helper() {\n  return;\n}\n';
  const empty = 'function helper() {\n}\n';
  expect((await review(helper, empty + block(own), empty + block(own + later),
    empty + block('  return;\n' + later))).length).toBeGreaterThan(0);
});

test.each(['    return;\n', '  if (off)\n'])('A partial restoration cannot strand a control row: %j', async partial => {
  const control = partial.includes('return')
    ? '  if (off) {\n    return;\n  }\n' : '  if (off)\n    return;\n';
  expect((await review(block(control + keep), block(own + keep), block(own + later + keep),
    block(partial + later + keep))).length).toBeGreaterThan(0);
});

test('A restored condition cannot enclose a later assertion', async () => {
  const control = '  if (off) {\n  }\n';
  expect((await review(block(control + keep), block(own + keep), block(own + later + keep),
    block('  if (off) {\n    later();\n  }\n' + keep))).length).toBeGreaterThan(0);
});

test('A restored condition can enclose its parent rows with later assertions outside', async () => {
  const control = '  if (off) {\n    return;\n  }\n';
  expect(await review(block(control + keep), block(own + keep), block(own + later + keep),
    block(control + later + keep))).toEqual([]);
});

test('Trailing commas do not depend on removing an owned neighbour', async () => {
  const list = (comma: string): string => block(`  const values = [\n    'older'${comma}\n  ];\n` + keep);
  expect(await review(list(','), list(',') + block(own, 'own'), list(',') + block(own + later, 'own'),
    list('') + block(own + later, 'own'))).toEqual([]);
});

test('A deletion-only edit can be restored ahead of later work without losing it', async () => {
  const parent = block('  old();\n' + keep);
  const today = block(later + keep);
  expect(await review(parent, block(keep), today, block('  old();\n' + later + keep))).toEqual([]);
  expect((await review(parent, block(keep), today, parent)).length).toBeGreaterThan(0);
  expect((await review(parent, block(keep), today, block(keep + later))).length).toBeGreaterThan(0);
});

test('Resolving a conflict in x keeps the deletion-only row Git restored in y', async () => {
  await withRepo(async repo => {
    const y = block('  old();\n' + keep, 'y');
    const changedY = block(keep, 'y');
    const padding = Array.from({ length: 8 }, (_, i) => `  anchor${String(i)}();\n`).join('');
    const x = (row: string): string => block(row + padding, 'x');
    await repo.commit('parent x and y', { 'test/a.mjs': oldTest + x('  oldX();\n') + y });
    const commit = await repo.commit('rewrite x and delete from y', { 'src/a.mjs': source(2),
      'test/a.mjs': oldTest + x('  changedX();\n') + changedY });
    const change = await repo.change(commit);
    const base = await repo.commit('later edits x', {
      'test/a.mjs': oldTest + x('  laterX();\n') + changedY });
    const plan = (await planTests({ hub: repo.hub, base, change }))[0];
    expect(plan?.action).toBe('edit');
    expect(plan?.content).toContain('<<<<<<<');
    expect(plan?.content).toContain(y);
    const content = plan?.content ?? '';
    const resolved = content.replace(/^<<<<<<<[^\n]*\n[\s\S]*?^>>>>>>>[^\n]*\n/gmu, '  laterX();\n');
    expect(resolved).toBe(oldTest + x('  laterX();\n') + y);
    const after = await repo.commit('resolve only x markers', { 'test/a.mjs': resolved });
    expect((await checkTests({ hub: repo.hub, base, after, change })).problems).toEqual([]);
  });
});

const blameRow = (text: string, original: number, commit = 'parent', line = original): BlameLine =>
  ({ text, original, commit, line, title: '', time: 0 });

test('Neighbouring renamed tests use each parent declaration once, in order', () => {
  const parent = block(keep, 'a') + block(keep, 'b');
  const today = block(keep, 'c') + block(keep, 'd');
  const rows = today.trimEnd().split('\n').map((text, i) => blameRow(text, i + 1, i % 3 === 0 ? 'change' : 'parent'));
  const data = { parent: parent.trimEnd().split('\n').map((text, i) => blameRow(text, i + 1)),
    changed: rows, today: rows, own: new Set(rows.filter(row => row.commit === 'change').map(origin)) };
  expect([...restoredNames(guardParts(today).blocks, parent, today, data).values()].map(test => test.name)).toEqual(['a', 'b']);
});

test('A wholly owned renamed one-line test cannot be restored as skipped', async () => {
  const parent = "test('a', () => check());\n";
  const changed = "test('b', () => check());\n";
  const extra = block(later, 'later');
  expect((await review(parent, changed, changed + extra,
    "test.skip('a', () => check());\n" + extra)).length).toBeGreaterThan(0);
  expect(await review(parent, changed, changed + extra, parent + extra)).toEqual([]);
});

test('The surviving older guard is reserved before matching a change row by text', () => {
  const older = blameRow('guard();', 1);
  const changed = blameRow('guard();', 1, 'change');
  expect(missingLines([changed, older], [older])).toEqual([changed]);
  const result = losses({ file: 'src/a.mjs', parent: [older], changed: [changed, older],
    before: [changed, older], after: [older], control: null, later: [], newer: new Set(),
    own: new Set([origin(changed)]) });
  expect(result.olderLost).toEqual([]);
  expect(missingLines([older], [blameRow('guard();', 7, 'moved')])).toEqual([]);
  expect(missingLines([changed, older], [blameRow('guard();', 7, 'moved')])).toEqual([older]);
});

test('A declaration index keeps exact titles and the last computed declaration on a line', () => {
  const text = "test(`${first}`, () => {}); test(`${last}`, () => {});\ntest('literal', () => {});\n";
  const index = declarationIndex(text);
  expect(matchingDeclaration(index, record('generated', 'pass', { line: 1 }))).toMatchObject({ name: '${last}' });
  expect(matchingDeclaration(index, record('literal', 'pass', { line: 1 }))).toMatchObject({ name: 'literal' });
  expect(matchingDeclaration(index, record('unknown', 'pass', { line: 2 }))).toBeUndefined();
});

test('Two thousand baseline tests are matched without parsing once per record', () => {
  const tests = Array.from({ length: 2000 }, (_, index) => record(`case ${String(index)}`, 'pass', { line: index + 1 }));
  const text = tests.map(test => `test('${test.name}', () => check());\n`).join('');
  expect(strictParts(text, tests)).toEqual(new Set());
}, 20_000);

test('Whole-file matching handles five thousand repetitive rows with half owned', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => blameRow(i === 0 ? 'first();' : '})',
    Math.floor(i / 2) + 1, i % 2 ? 'change' : 'parent', i + 1));
  const parent = rows.filter(row => row.commit === 'parent').map(row => ({ ...row, line: row.original }));
  const data = { parent, changed: rows, today: rows,
    own: new Set(rows.filter(row => row.commit === 'change').map(origin)) };
  const text = parent.map(row => row.text).join('\n');
  expect(preservesFile(text, text, data)).toBe(true);
  expect(preservesFile(text, text.replace('first();\n', ''), data)).toBe(false);
}, 20_000);
