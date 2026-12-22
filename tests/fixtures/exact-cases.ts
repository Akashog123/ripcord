import type { Change } from '../../src/changes/history.js';
import { gitUndo } from '../../src/rehearse/revert.js';
import { oldTest, ownTest, source, withFolder, withRepo, writeUpdates, type Repo } from './repo.js';

interface ExactCase { name: string; parent: string; changed: string | null; later?: string; codeParent?: string; codeChange?: string }
const common = oldTest.replace('{ test }', '{ test, describe, it }');
const suite = (child: string): string => common + `describe('suite', () => {\n  it('older child', () => assert.equal(1, 1));\n${child}});\n`;
const nested = (child: string): string => common + `test('outer', async t => {\n  assert.equal(1, 1);\n${child}});\n`;
const surrounding = Array.from({ length: 8 }, (_, index) => `test('unchanged tail ${String(index)}', () => {});\n`).join('');
const repeated = "export function first() {\n  try {\n    return 1;\n  } catch {\n    return;\n  }\n}\n";

export const exactCases: ExactCase[] = [
  { name: 'blank before a top-level test', parent: common, changed: common + '\n' + ownTest },
  { name: 'blank inside describe', parent: suite(''), changed: suite("\n  it('own', () => {});\n") },
  { name: 'blank inside a nested test', parent: nested(''), changed: nested("\n  t.test('own', () => {});\n") },
  { name: 'awaited subtest', parent: nested(''), changed: nested("\n  await t.test('own', () => {});\n") },
  { name: 'deleted test', parent: common + "test('removed', () => {});\n", changed: common },
  { name: 'deleted assertion', parent: common + "test('assertions', () => {\n  assert.equal(2, 2);\n});\n",
    changed: common + "test('assertions', () => {\n});\n" },
  { name: 'deleted import', parent: "import { inspect } from 'node:util';\n" + common, changed: common },
  { name: 'deleted file', parent: common, changed: null },
  { name: 'escaped title', parent: common + "test('can\\'t', () => {});\n", changed: common + "test('can\\'t', () => {});\n" + ownTest },
  { name: 'loop titles', parent: common + "for (const name of ['one', 'two']) test(name, () => {});\n",
    changed: common + "for (const name of ['one', 'two']) test(name, () => {});\n" + ownTest },
  { name: 'template title', parent: common + "const name = 'computed';\ntest(`${name} title`, () => {});\n",
    changed: common + "const name = 'computed';\ntest(`${name} title`, () => {});\n" + ownTest },
  { name: 'repeated source lines', parent: common, changed: common + ownTest,
    codeParent: repeated, codeChange: repeated + repeated.replace('first', 'second') },
  { name: 'later edits around tests', parent: common + surrounding, changed: common + '\n' + ownTest + surrounding,
    later: '// later header\n' + common + '\n' + ownTest + surrounding + "test('later', () => {});\n" },
  { name: 'CRLF', parent: common.replaceAll('\n', '\r\n'), changed: (common + '\n' + ownTest).replaceAll('\n', '\r\n') },
  { name: 'no final line break', parent: common.trimEnd(), changed: (common + '\n' + ownTest).trimEnd() },
];

export async function foreignExact(repo: Repo, final: string, expected: string): Promise<string> {
  return withFolder(repo, final, async folder => {
    await writeUpdates(folder.path, { 'test/a.mjs': expected.replace('assert.equal(1, 1)', 'assert.ok(true)') });
    return (await repo.hub.snapshot(folder, { parent: final, message: 'Foreign assertion edit', author: { name: 'Tester', email: 'test@localhost' } })).commit;
  });
}

export async function withExactCase(scenario: ExactCase, action: (options: {
  repo: Repo; change: Change; base: string; final: string; expected: string;
}) => Promise<void>): Promise<void> {
  await withRepo(async repo => {
    await repo.commit('older coverage', { 'src/a.mjs': scenario.codeParent ?? source(1), 'test/a.mjs': scenario.parent, 'test/control.mjs': oldTest });
    const commit = await repo.commit('regression fix', { 'src/a.mjs': scenario.codeChange ?? source(2), 'test/a.mjs': scenario.changed });
    const change = await repo.change(commit);
    const base = scenario.later === undefined ? commit : await repo.commit('surrounding later coverage', { 'test/a.mjs': scenario.later });
    await withFolder(repo, base, async folder => {
      const undo = await gitUndo({ hub: repo.hub, base, change, folder });
      if (undo.state !== 'clean') throw new Error(`Expected a clean undo for ${scenario.name}`);
      const final = (await repo.hub.snapshot(folder, { parent: base, message: 'Git exact undo', author: { name: 'Tester', email: 'test@localhost' } })).commit;
      const expected = await repo.hub.git.run(['show', `${final}:test/a.mjs`]);
      await action({ repo, change, base, final, expected });
    });
  });
}
